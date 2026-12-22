import test from 'node:test';
import assert from 'node:assert/strict';
import { createProgressPanel, neutral } from '../src/index.js';

// Sorteio com semente: uma falha se repete com o mesmo número.
const seeded = seed => () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
const position = text => text.split('\n')[0].match(/\u2800+/)[0].length;
const arrived = text => neutral.trails.some(trail => text.split('\n')[0].endsWith(trail.walker + trail.goal));

async function run(seed) {
  const random = seeded(seed);
  const writes = [];
  let sends = 0;
  let answered;
  const calm = random() < 0.5; // metade das conexões é estável
  const outcomeOf = () => { const n = random(); return calm || n < 0.8 ? 'ok' : n < 0.87 ? 'reject' : n < 0.94 ? 'throw' : 'hang'; };
  const io = async (kind, text) => {
    const what = outcomeOf();
    if (what === 'hang') return new Promise(() => {});
    if (what === 'throw') throw Object.assign(new Error('queda'), { statusCode: random() < 0.5 ? 503 : 400 });
    if (what === 'reject') return { success: false };
    writes.push(text);
    return kind === 'send' ? { key: { id: 'k' } } : undefined;
  };
  const panel = createProgressPanel({
    random, startDelayMs: 0, throttleMs: 0, retryDelayMs: 0, operationTimeoutMs: 4,
    send: text => { sends += 1; return io('send', text); }, edit: text => io('edit', text),
  });
  const state = new Map();
  if (random() < 0.5) {
    const plan = Array.from({ length: 1 + Math.floor(random() * 5) }, (_, id) => ({ id, label: `etapa ${id}` }));
    panel.setPlan(plan); plan.forEach(item => state.set(String(item.id), 'pending'));
  }
  for (let turn = 0; turn < 25; turn += 1) {
    const id = String(Math.floor(random() * 6)); const n = random();
    if (n < 0.4) { if (panel.stepStart(id, { label: `etapa ${id}` })) state.set(id, 'active'); }
    else if (n < 0.75) { const error = random() < 0.15; if (panel.stepEnd(id, { error })) state.set(id, error ? 'failed' : 'done'); }
    else if (n < 0.8) panel.waitFor('approval');
    else if (n < 0.95) await panel.flush();
    else await new Promise(resolve => setImmediate(resolve));
  }
  if (random() < 0.5) {
    for (const [id, status] of state) {
      if (status !== 'done' && status !== 'active') assert.ok(panel.stepStart(id));
      if (status !== 'done') assert.ok(panel.stepEnd(id));
      state.set(id, 'done');
    }
  }
  if (random() < 0.2) answered = await panel.handoff('RESPOSTA');
  const complete = state.size > 0 && [...state.values()].every(status => status === 'done');
  const end = await panel.finish(random() < 0.85 ? 'done' : 'failed');
  const total = writes.length;
  panel.stepStart('tarde', { label: 'tarde demais' }); await panel.flush();

  assert.ok(sends <= 1, 'mais de um balão');
  assert.equal(end.phase, 'finished');
  assert.equal(writes.length, total, 'escreveu depois de terminar');
  const trails = writes.filter(text => text !== 'RESPOSTA');
  if (!(complete && end.outcome === 'done')) assert.ok(!trails.some(arrived), 'declarou sucesso sem terminar');
  assert.ok(trails.slice(0, -1).every(text => !arrived(text)), 'chegou antes da hora');
  trails.slice(1).forEach((text, index) => assert.ok(position(text) >= position(trails[index]), 'andou para trás'));
  if (answered === 'delivered') assert.equal(writes.at(-1), 'RESPOSTA', 'apagou a resposta');
  return { sends, arrived: trails.some(arrived), stopped: Boolean(end.stopped), answered };
}

test('1.000 tarefas aleatórias com queda, recusa e trava mantêm as garantias', async () => {
  const seen = { arrived: 0, stopped: 0, delivered: 0 };
  for (let start = 0; start < 1000; start += 100) {
    const batch = await Promise.all(Array.from({ length: 100 }, (_, i) => run(start + i + 1).catch(error => { error.message = `semente ${start + i + 1}: ${error.message}`; throw error; })));
    for (const item of batch) { seen.arrived += item.arrived; seen.stopped += item.stopped; seen.delivered += item.answered === 'delivered'; }
  }
  // O teste só vale se cada situação aconteceu de fato.
  for (const [name, count] of Object.entries(seen)) assert.ok(count > 10, `${name}: ${count}`);
});
