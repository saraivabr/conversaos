import test from 'node:test';
import assert from 'node:assert/strict';
import { createProgressPanel, renderTrail, neutral } from '../src/index.js';

const key = { id: 'm1' };
function setup(options = {}) {
  const log = [];
  const panel = createProgressPanel({
    startDelayMs: 0, throttleMs: 0, retryDelayMs: 0, random: () => 0,
    send: async text => { log.push(['send', text]); return { key }; },
    edit: async (text, target) => { assert.equal(target, key); log.push(['edit', text]); },
    ...options,
  });
  return { panel, log };
}

test('uma tarefa usa um balão só e chega ao destino quando tudo terminou', async () => {
  const { panel, log } = setup();
  panel.stepStart('a', { label: 'ler' }); await panel.flush();
  panel.stepEnd('a'); await panel.flush();
  await panel.finish('done', { result: '3 documentos prontos' });
  assert.equal(log.filter(([kind]) => kind === 'send').length, 1);
  assert.match(log.at(-1)[1], /3 documentos prontos · 1 etapa · \d+ s$/);
  assert.ok(log.at(-1)[1].startsWith(renderTrail(neutral.trails[0], 1, true)));
});

test('o personagem anda sempre para a frente e não encosta no destino em andamento', () => {
  const trail = neutral.trails[0];
  for (let step = 0; step <= 100; step += 1) {
    assert.ok(!renderTrail(trail, step / 100).endsWith(trail.walker + trail.goal));
  }
  assert.ok(renderTrail(trail, 1, true).endsWith(trail.walker + trail.goal));
});

test('finish("done") com etapa aberta ou com erro não declara sucesso', async () => {
  for (const close of [panel => {}, panel => panel.stepEnd('a', { error: true })]) {
    const { panel, log } = setup();
    panel.stepStart('a', { label: 'enviar' }); await panel.flush();
    close(panel);
    await panel.finish('done', { result: 'tudo certo' });
    assert.ok(log.at(-1)[1].endsWith(neutral.copy.unfinished));
    assert.ok(!log.at(-1)[1].includes('tudo certo'));
  }
});

test('uma etapa que falhou pode ser refeita e concluída', async () => {
  const { panel, log } = setup();
  panel.stepStart('a', { label: 'enviar' }); panel.stepEnd('a', { error: true }); await panel.flush();
  assert.equal(panel.stepStart('a'), true); panel.stepEnd('a');
  await panel.finish('done');
  assert.match(log.at(-1)[1], /1 etapa/);
});

test('tarefa rápida não cria balão', async () => {
  const { panel, log } = setup({ startDelayMs: 60_000 });
  panel.stepStart('a', { label: 'responder' }); panel.stepEnd('a');
  await panel.finish('done');
  assert.deepEqual(log, []);
});

test('envio incerto nunca gera um segundo balão', async () => {
  let sends = 0;
  const { panel } = setup({ operationTimeoutMs: 10, send: () => { sends += 1; return new Promise(() => {}); } });
  panel.stepStart('a', { label: 'ler' }); await panel.flush();
  panel.stepEnd('a'); panel.stepStart('b', { label: 'criar' }); await panel.flush();
  const state = await panel.finish('done');
  assert.equal(sends, 1);
  assert.equal(state.stopped, 'create_uncertain');
});

test('edição repete uma vez em erro temporário e desiste em erro definitivo', async () => {
  for (const [error, expected, stopped] of [[{ statusCode: 503 }, 2, undefined], [{ statusCode: 403 }, 1, 'edit_failed']]) {
    let edits = 0;
    const { panel } = setup({ edit: async () => { edits += 1; if (edits === 1) throw Object.assign(new Error('x'), error); } });
    panel.stepStart('a', { label: 'ler' }); await panel.flush();
    panel.stepStart('b', { label: 'criar' });
    assert.equal((await panel.flush()).stopped, stopped);
    assert.equal(edits, expected);
  }
});

test('entrega o balão como resposta e informa quando não sabe se chegou', async () => {
  const ok = setup(); ok.panel.stepStart('a', { label: 'ler' }); await ok.panel.flush();
  assert.equal(await ok.panel.handoff('A resposta.'), 'delivered');
  assert.equal((await ok.panel.finish('done')).outcome, 'delivered');
  assert.equal(ok.log.at(-1)[1], 'A resposta.');

  const none = setup(); assert.equal(await none.panel.handoff('A resposta.'), 'skipped');

  for (const [edit, expected] of [[async () => ({ success: false }), 'failed'], [async () => { throw new Error('queda'); }, 'unknown']]) {
    const item = setup({ edit }); item.panel.stepStart('a', { label: 'ler' }); await item.panel.flush();
    assert.equal(await item.panel.handoff('A resposta.'), expected);
    assert.equal(item.panel.snapshot().stopped, 'handoff_failed');
  }
});

test('espera por aprovação aparece e some na próxima etapa', async () => {
  const { panel, log } = setup();
  panel.stepStart('a', { label: 'preparar' }); panel.waitFor('approval'); await panel.flush();
  assert.ok(log.at(-1)[1].endsWith(neutral.copy.waitingApproval));
  panel.stepEnd('a'); panel.stepStart('b', { label: 'publicar' }); await panel.flush();
  assert.ok(log.at(-1)[1].endsWith('publicar'));
});

test('assunto sério tira a trilha e a graça', async () => {
  const { panel, log } = setup({ serious: true });
  panel.stepStart('a', { label: 'verificando o prazo' }); await panel.flush();
  assert.equal(log[0][1], 'verificando o prazo');
  panel.stepEnd('a'); await panel.finish('done');
  assert.match(log.at(-1)[1], /^Pronto\. · 1 etapa/);
});

test('rótulo perde formatação e quebra de linha; métrica com erro não derruba nada', async () => {
  const { panel, log } = setup({ onEvent: () => { throw new Error('métrica fora'); } });
  panel.stepStart('a', { label: '*negrito*\n> citação falsa' }); await panel.flush();
  assert.equal(log[0][1].split('\n').length, 2);
  assert.ok(!log[0][1].includes('*'));
});

test('dispose cancela o envio em curso e nada mais sai', async () => {
  let aborted = false;
  const { panel, log } = setup({ send: (text, { signal }) => new Promise(() => signal.addEventListener('abort', () => { aborted = true; })) });
  panel.stepStart('a', { label: 'ler' }); const pending = panel.flush();
  await new Promise(resolve => setImmediate(resolve));
  panel.dispose(); await pending;
  assert.equal(aborted, true);
  assert.equal(panel.stepStart('b', { label: 'x' }), false);
  assert.deepEqual(log, []);
});

test('com etapas em paralelo, mostra a que ainda está andando', async () => {
  const { panel, log } = setup();
  panel.stepStart('a', { label: 'baixar' }); panel.stepStart('b', { label: 'conferir' });
  panel.stepEnd('b'); await panel.flush();
  assert.ok(log.at(-1)[1].endsWith('baixar'));
});
