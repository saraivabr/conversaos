import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { createKernel } from '../src/index.js';

const text = value => ({ text: value });
const call = (name, args = {}) => ({ text: '', calls: [{ name, args }] });
const lastOf = messages => messages.at(-1);
const until = async (check, ms = 1500) => { const end = Date.now() + ms; while (!check()) { if (Date.now() > end) assert.fail('esperou demais'); await wait(2); } };

function world(t, { script, tools, ...options }) {
  const root = mkdtempSync(join(tmpdir(), 'conversaos-nucleo-'));
  const sent = []; const menus = []; const seen = []; const events = []; const kernels = []; let n = 0; let step = 0;
  const model = async request => {
    seen.push(structuredClone({ messages: request.messages, system: request.system }));
    return typeof script === 'function' ? script(request, step++) : script[Math.min(step++, script.length - 1)];
  };
  const start = (extra = {}) => {
    const kernel = createKernel({
      databasePath: join(root, 'nucleo.sqlite'), model, tools, collectMs: 5, onEvent: event => events.push(event), panel: { startDelayMs: 60_000 },
      transport: chat => ({ send: async body => { sent.push({ chat, text: body }); return { id: `s${sent.length}` }; }, edit: async () => {}, sendMenu: async menu => { menus.push({ chat, ...menu }); return { id: 'm' }; } }),
      ...options, ...extra,
    });
    kernels.push(kernel);
    return kernel;
  };
  t.after(() => { for (const kernel of kernels) kernel.close(); rmSync(root, { recursive: true, force: true }); });
  const message = (body, more = {}) => ({ id: `e${n += 1}`, chat: 'c1', actor: 'ana', text: body, ...more });
  const tap = (menu, optionId, more = {}) => ({ ...message(undefined, more), selection: { menuId: menu.id, optionId } });
  return { kernel: start(), start, sent, menus, seen, events, message, tap, texts: () => sent.map(item => item.text) };
}
const effect = (name, execute, more = {}) => ({ name, description: name, label: () => name, approval: false, parameters: { type: 'object', properties: { valor: { type: 'number' } }, additionalProperties: false }, execute, ...more });
const ok = async () => ({ status: 'confirmed', receipt: { id: 'r1' } });

test('junta o texto picado em um pedido só e ignora mensagem repetida', async t => {
  const w = world(t, { script: [text('Oi, Ana.')] });
  const first = w.message('oi');
  assert.equal(w.kernel.receive(first), true);
  assert.equal(w.kernel.receive({ ...first }), false);
  w.kernel.receive(w.message('tudo bem?'));
  await w.kernel.idle();
  assert.equal(w.seen.length, 1);
  assert.deepEqual(w.seen[0].messages.map(item => item.text), ['oi', 'tudo bem?']);
  assert.deepEqual(w.texts(), ['Oi, Ana.']);
});

test('usa a ferramenta, devolve o comprovante ao modelo e responde', async t => {
  let runs = 0;
  const w = world(t, { tools: [effect('criar', async () => { runs += 1; return ok(); })], script: [call('criar', { valor: 2 }), text('Criei.')] });
  w.kernel.receive(w.message('cria')); await w.kernel.idle();
  assert.equal(runs, 1);
  const { result } = lastOf(w.seen[1].messages);
  assert.equal(result.status, 'confirmed'); assert.deepEqual(result.receipt, { id: 'r1' });
  assert.deepEqual(w.texts(), ['Criei.']);
});

test('mudança de ideia: pula o que não começou e o modelo vê a correção', async t => {
  const ran = []; let w;
  const slow = effect('primeira', async () => { ran.push('primeira'); w.kernel.receive(w.message('não, é para sexta')); return ok(); });
  w = world(t, { tools: [slow, effect('segunda', async () => { ran.push('segunda'); return ok(); })],
    script: [{ text: '', calls: [{ name: 'primeira', args: {} }, { name: 'segunda', args: {} }] }, text('Certo, sexta.')] });
  w.kernel.receive(w.message('faz para quinta')); await w.kernel.idle();
  assert.deepEqual(ran, ['primeira']);
  const { messages } = w.seen[1];
  assert.equal(lastOf(messages).text, 'não, é para sexta');
  assert.equal(messages.find(item => item.name === 'segunda').result.status, 'skipped');
});

test('resposta que ficou velha enquanto o modelo pensava não é enviada', async t => {
  let w;
  w = world(t, { script: async (_, step) => { if (step === 0) { w.kernel.receive(w.message('aliás, dois')); return text('Um pão.'); } return text('Dois pães.'); } });
  w.kernel.receive(w.message('um pão')); await w.kernel.idle();
  assert.deepEqual(w.texts(), ['Dois pães.']);
});

test('ação pede licença por padrão: nada acontece antes do toque, e o toque repetido não refaz', async t => {
  let runs = 0;
  const pay = effect('pagar', async ({ args }) => { runs += 1; return { status: 'confirmed', receipt: { valor: args.valor } }; }, { approval: undefined, label: args => `pagar R$ ${args.valor}` });
  const w = world(t, { tools: [pay], script: [call('pagar', { valor: 50 }), text('Pago.')] });
  w.kernel.receive(w.message('paga')); await w.kernel.idle();
  assert.equal(runs, 0); assert.match(w.menus[0].body, /pagar R\$ 50/); assert.match(w.menus[0].body, /valor: 50/);
  w.kernel.receive(w.tap(w.menus[0], 'sim')); w.kernel.receive(w.tap(w.menus[0], 'sim')); await w.kernel.idle();
  assert.equal(runs, 1); assert.deepEqual(w.texts(), ['Pago.']);
  assert.equal(lastOf(w.seen[1].messages).result.receipt.valor, 50);
});

test('outra pessoa não aprova, e "não" cancela', async t => {
  let runs = 0;
  const w = world(t, { tools: [effect('pagar', async () => { runs += 1; return ok(); }, { approval: true })], script: [call('pagar'), text('Tudo bem.')] });
  w.kernel.receive(w.message('paga')); await w.kernel.idle();
  w.kernel.receive(w.tap(w.menus[0], 'sim', { actor: 'beto' })); await w.kernel.idle();
  assert.equal(runs, 0);
  w.kernel.receive(w.message('não')); await w.kernel.idle();
  assert.equal(runs, 0); assert.equal(lastOf(w.seen[1].messages).result.status, 'refused');
});

test('sem botão, responder por texto também vale; e um "sim" solto depois não aprova', async t => {
  let runs = 0;
  const pay = effect('pagar', async () => { runs += 1; return ok(); }, { approval: true });
  const w = world(t, { tools: [pay], script: (_, step) => [call('pagar'), text('Feito.'), call('pagar'), text('Custa 10.'), text('Sim o quê?')][step] });
  w.kernel.receive(w.message('paga')); await w.kernel.idle();
  w.kernel.receive(w.message('Sim')); await w.kernel.idle();
  assert.equal(runs, 1);
  w.kernel.receive(w.message('paga outra')); await w.kernel.idle();
  w.kernel.receive(w.message('quanto custa?')); await w.kernel.idle();
  w.kernel.receive(w.message('sim')); await w.kernel.idle();
  assert.equal(runs, 1, 'o "sim" respondia a outra conversa');
});

test('perguntar mostra opções e aceita número, nome ou toque', async t => {
  for (const answer of ['2', 'chá', 'tap']) {
    const w = world(t, { script: [call('perguntar', { pergunta: 'Qual?', opcoes: ['Café', 'Chá'] }), text('Chá, então.')] });
    w.kernel.receive(w.message('quero beber')); await w.kernel.idle();
    w.kernel.receive(answer === 'tap' ? w.tap(w.menus[0], '2') : w.message(answer)); await w.kernel.idle();
    assert.equal(lastOf(w.seen[1].messages).result.escolha, 'Chá');
  }
});

test('"para" interrompe na hora, limpa a fila e conta o que já tinha começado', async t => {
  let release; const gate = new Promise(done => { release = done; });
  const w = world(t, { tools: [effect('enviar', async () => { await gate; return ok(); })], script: [{ text: '', calls: [{ name: 'enviar', args: {} }, { name: 'enviar', args: {} }] }, text('nunca')] });
  w.kernel.receive(w.message('envia')); await until(() => w.seen.length === 1); await wait(10);
  w.kernel.receive(w.message('Para!'));
  assert.match(w.texts()[0], /Parei.*enviar/);
  release(); await w.kernel.idle();
  assert.match(w.texts()[1], /terminou antes/);
  assert.equal(w.seen.length, 1);
});

test('"para" interrompe o modelo e aposenta a aprovação aberta', async t => {
  let runs = 0;
  const w = world(t, { tools: [effect('pagar', async () => { runs += 1; return ok(); }, { approval: true })], script: (_, step) => step === 0 ? call('pagar') : new Promise(() => {}) });
  w.kernel.receive(w.message('paga')); await w.kernel.idle();
  w.kernel.receive(w.message('para')); w.kernel.receive(w.tap(w.menus[0], 'sim')); await w.kernel.idle();
  assert.equal(runs, 0);
  w.kernel.receive(w.message('oi')); await until(() => w.seen.length === 2);
  w.kernel.receive(w.message('para')); await w.kernel.idle();
  assert.deepEqual(w.texts(), ['Parei.', 'Parei.']);
});

test('sem prova, o aviso sai mesmo que o modelo diga que deu certo', async t => {
  let runs = 0;
  const w = world(t, { tools: [effect('enviar', async () => { runs += 1; throw new Error('caiu'); })], script: [call('enviar'), text('Prontinho!')] });
  w.kernel.receive(w.message('envia')); await w.kernel.idle();
  assert.equal(runs, 1); assert.match(w.texts()[0], /Prontinho!\n⚠️ enviar: não consegui confirmar/);
});

test('procura a prova sozinho antes de duvidar', async t => {
  const w = world(t, { tools: [effect('enviar', async () => { throw new Error('caiu'); }, { reconcile: ok })], script: [call('enviar'), text('Enviei.')] });
  w.kernel.receive(w.message('envia')); await w.kernel.idle();
  assert.deepEqual(w.texts(), ['Enviei.']);
});

test('queda no meio da ação: volta, não repete e responde', async t => {
  let runs = 0;
  const tools = [effect('enviar', () => { runs += 1; return new Promise(() => {}); })];
  const w = world(t, { tools, script: (_, step) => step === 0 ? call('enviar') : text('Não sei se foi.') });
  w.kernel.receive(w.message('envia')); await until(() => runs === 1);
  w.kernel.close();
  const back = w.start(); back.recover(); await back.idle();
  assert.equal(runs, 1);
  assert.equal(lastOf(w.seen[1].messages).result.status, 'unknown');
  assert.deepEqual(w.texts(), ['Não sei se foi.']);
});

test('queda antes de ler, com aprovação aberta e depois de responder', async t => {
  let runs = 0;
  const w = world(t, { tools: [effect('pagar', async () => { runs += 1; return ok(); }, { approval: true })], script: (_, step) => [call('pagar'), text('Pago.')][step] ?? text('?') });
  w.kernel.receive(w.message('paga')); w.kernel.close();
  let back = w.start(); back.recover(); await back.idle(); assert.equal(w.menus.length, 1);
  back.close(); back = w.start(); back.recover();
  back.receive(w.tap(w.menus[0], 'sim')); await back.idle();
  assert.equal(runs, 1); assert.deepEqual(w.texts(), ['Pago.']);
  back.close(); back = w.start(); back.recover(); await back.idle();
  assert.deepEqual(w.texts(), ['Pago.']); assert.equal(w.seen.length, 2);
});

test('memória é de cada pessoa, e esquecer apaga', async t => {
  const w = world(t, { script: ({ messages }) => { const last = lastOf(messages); if (last.role === 'tool') return text('ok'); return last.text === 'lembra' ? call('lembrar', { fato: 'prefere café' }) : last.text === 'esquece' ? call('esquecer', { memoria: 1 }) : text('oi'); } });
  w.kernel.receive(w.message('lembra')); await w.kernel.idle();
  w.kernel.receive(w.message('oi')); await w.kernel.idle();
  assert.match(w.seen.at(-1).system, /prefere café/);
  w.kernel.receive(w.message('esquece', { chat: 'c2', actor: 'beto' })); await w.kernel.idle();
  assert.equal(lastOf(w.seen.at(-1).messages).result.status, 'failed');
  assert.doesNotMatch(w.seen.at(-1).system, /café/);
  w.kernel.receive(w.message('esquece')); await w.kernel.idle();
  assert.doesNotMatch(w.seen.at(-1).system, /café/);
});

test('lembrete dispara na hora, uma vez, mesmo depois de desligado', async t => {
  let now = Date.parse('2027-01-04T10:00:00Z');
  const w = world(t, { clock: () => now, script: ({ messages }) => { const last = lastOf(messages); if (last.role === 'tool') return text('Marcado.'); return last.text.includes('lembrete') ? text('Hora do café!') : call('agendar', { pedido: 'café', quando: '2027-01-04T11:00:00-00:00' }); } });
  w.kernel.recover(); w.kernel.receive(w.message('me lembra do café')); await w.kernel.idle();
  assert.deepEqual(w.texts(), ['Marcado.']); w.kernel.close();
  now += 2 * 3_600_000;
  for (let i = 0; i < 2; i += 1) { const back = w.start(); back.recover(); await back.idle(); back.close(); }
  assert.deepEqual(w.texts(), ['Marcado.', 'Hora do café!']);
});

test('áudio é ouvido; o que não dá para abrir é dito', async t => {
  const w = world(t, { ears: { audio: async ({ read }) => String(await read()) }, script: [text('ok')] });
  w.kernel.receive(w.message(undefined, { media: { kind: 'audio', read: async () => 'compra pão' } }));
  w.kernel.receive(w.message(undefined, { media: { kind: 'image', read: async () => '' } })); await w.kernel.idle();
  assert.match(w.seen[0].messages[0].text, /\[áudio\] compra pão/); assert.match(w.seen[0].messages[1].text, /ainda não sabe abrir/);
});

test('modelo com argumento errado, ferramenta inventada, vazio ou fora do ar', async t => {
  let runs = 0; const tools = [effect('pagar', async () => { runs += 1; return ok(); })];
  const w = world(t, { tools, script: [call('pagar', { valor: 'muito' }), call('pagar', { extra: 1 }), call('hackear'), call('pagar', null), text('Não consegui.')] });
  w.kernel.receive(w.message('x')); await w.kernel.idle();
  assert.equal(runs, 0); assert.deepEqual(w.texts(), ['Não consegui.']);
  const down = world(t, { script: async () => { throw new Error('fora'); } });
  down.kernel.receive(down.message('oi')); await down.kernel.idle();
  assert.equal(down.seen.length, 2); assert.match(down.texts()[0], /não terminei/);
  const loop = world(t, { tools, maxRounds: 3, script: () => call('pagar', {}) });
  loop.kernel.receive(loop.message('x')); await loop.kernel.idle();
  assert.match(loop.texts()[0], /continua/);
});

test('conversas diferentes andam juntas; em grupo só responde quando chamado', async t => {
  let release; const gate = new Promise(done => { release = done; });
  const w = world(t, { script: async ({ messages }) => { if (lastOf(messages).text === 'lento') await gate; return text(`eco ${lastOf(messages).text}`); } });
  w.kernel.receive(w.message('lento')); w.kernel.receive(w.message('rápido', { chat: 'c2', actor: 'beto' }));
  await until(() => w.sent.length === 1); assert.equal(w.sent[0].chat, 'c2');
  release(); await w.kernel.idle();
  assert.equal(w.kernel.receive(w.message('papo', { chat: 'g', group: true })), false);
  assert.equal(w.kernel.receive(w.message('ei', { chat: 'g', group: true, addressed: true })), true); await w.kernel.idle();
});

test('300 conversas aleatórias: nada roda duas vezes nem sem licença, mesmo com quedas', async t => {
  let seed = 7; const random = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
  const done = new Map(); let approvedCalls = 0;
  const key = action => action.id;
  const tools = ['livre', 'paga'].map(name => effect(name, async ({ action }) => {
    done.set(key(action), (done.get(key(action)) ?? 0) + 1); if (name === 'paga') approvedCalls += 1;
    await wait(random() * 2); if (random() < 0.15) throw new Error('caiu'); return ok();
  }, { approval: name === 'paga' }));
  const w = world(t, { tools, collectMs: 1, script: async ({ messages }) => {
    await wait(random() * 2); if (random() < 0.05) throw new Error('modelo');
    if (lastOf(messages).role === 'tool' && random() < 0.7) return text('fim');
    const n = random(); return n < 0.3 ? text('oi') : n < 0.7 ? call('livre') : call('paga'); } });
  let kernel = w.kernel; const taps = new Set();
  for (let i = 0; i < 300; i += 1) {
    const actor = `p${i % 25}`; const chat = `c${i % 25}`;
    kernel.receive(w.message(random() < 0.05 ? 'para' : `m${i}`, { actor, chat }));
    const menu = w.menus.at(-1);
    if (menu && random() < 0.6) { taps.add(menu.id); const event = w.tap(menu, 'sim', { chat: menu.chat, actor: menu.chat.replace('c', 'p') }); kernel.receive(event); kernel.receive({ ...event }); kernel.receive({ ...event, id: `${event.id}x` }); }
    if (random() < 0.2) await wait(random() * 4);
    if (i % 60 === 59) { kernel.close(); kernel = w.start(); kernel.recover(); }
  }
  await kernel.idle();
  assert.ok(done.size > 40, `ações: ${done.size}`); assert.ok(approvedCalls > 5, `aprovadas: ${approvedCalls}`);
  assert.deepEqual([...done.values()].filter(count => count > 1), []);
  assert.ok(approvedCalls <= taps.size);
  assert.deepEqual(w.events.filter(event => event.type === 'error' && !/modelo/.test(event.error)), []);
});

test('mensagem enviada logo depois do "para" não se perde, e o "para" fica no histórico', async t => {
  let release; const gate = new Promise(done => { release = done; }); let began = false;
  const w = world(t, { tools: [effect('enviar', async () => { began = true; await gate; return ok(); })], script: [call('enviar'), text('São 10h.')] });
  w.kernel.receive(w.message('envia')); await until(() => began);
  w.kernel.receive(w.message('para')); w.kernel.receive(w.message('que horas são?'));
  release(); await w.kernel.idle();
  assert.equal(w.texts().at(-1), 'São 10h.');
  const said = w.seen[1].messages.filter(item => item.role === 'user').map(item => item.text);
  assert.equal(said.length, 3); assert.match(said[1], /mandou parar/); assert.equal(said[2], 'que horas são?');
});

test('queda depois do "para" não retoma o que a pessoa cancelou', async t => {
  let began = false;
  const w = world(t, { tools: [effect('enviar', () => { began = true; return new Promise(() => {}); })], script: (_, step) => step === 0 ? call('enviar') : text('oi') });
  w.kernel.receive(w.message('envia')); await until(() => began);
  w.kernel.receive(w.message('para')); w.kernel.close();
  const back = w.start(); back.recover(); await back.idle();
  assert.equal(w.seen.length, 1);
  back.receive(w.message('oi')); await back.idle();
  assert.match(w.seen[1].messages.at(-2).text, /mandou parar/);
});

test('limite: até R$ 100 faz, acima pergunta; regra quebrada também pergunta', async t => {
  const ran = []; const limited = effect('pagar', async ({ args }) => { ran.push(args.valor); return ok(); }, { approval: ({ valor }) => { if (valor === 13) throw new Error('regra'); return valor > 100; } });
  for (const [value, asks] of [[100, 0], [101, 1], [13, 1]]) {
    const w = world(t, { tools: [limited], script: [call('pagar', { valor: value }), text('ok')] });
    w.kernel.receive(w.message('paga')); await w.kernel.idle();
    assert.equal(w.menus.length, asks, `valor ${value}`);
  }
  assert.deepEqual(ran, [100]);
});
