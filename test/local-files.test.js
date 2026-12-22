import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createLocalFileAdapters } from '../src/adapters/local-files.js';

const scope = { tenantId: 'fixture', profileId: 'fixture', accountId: 'fixture', actorId: 'fixture' };
async function setup(t) {
  const root = await mkdtemp(join(tmpdir(), 'local-artifacts-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  return { root, adapters: createLocalFileAdapters({ outputDirectory: root }) };
}
function action(extra = {}) { return { id: 'fixed-id', scope, type: 'local.summary', args: { title: 'Fictício', items: ['Um', 'Dois'] }, ...extra }; }

test('recibo depende do arquivo lido; reexecução direta do adaptador também não duplica arquivo', async t => {
  const { root, adapters } = await setup(t);
  const input = { action: action() };
  const first = await adapters['local.summary'].execute(input);
  const second = await adapters['local.summary'].execute(input);
  assert.equal(first.status, 'confirmed');
  assert.deepEqual(first, second);
  assert.equal((await readdir(root)).length, 1);
  assert.equal(first.receipt.bytes, Buffer.byteLength(await readFile(first.receipt.path, 'utf8')));
  assert.deepEqual(await adapters['local.summary'].reconcile(input), first);
});

test('evidência ausente ou alterada permanece incerta; reconciliação não escreve', async t => {
  const { root, adapters } = await setup(t);
  const adapter = adapters['local.summary'];
  const input = { action: action() };
  assert.equal((await adapter.reconcile(input)).status, 'unknown');
  assert.deepEqual(await readdir(root), []);
  const initial = await adapter.execute(input);
  await writeFile(initial.receipt.path, 'Conteúdo divergente');
  assert.equal((await adapter.reconcile(input)).status, 'unknown');
  assert.equal((await adapter.execute(input)).status, 'unknown');
  assert.equal(await readFile(initial.receipt.path, 'utf8'), 'Conteúdo divergente');
});

test('id igual em outro escopo usa outro arquivo e argumentos não controlam caminho', async t => {
  const { root, adapters } = await setup(t);
  const adapter = adapters['local.summary'];
  const first = await adapter.execute({ action: action() });
  const other = await adapter.execute({ action: action({ scope: { ...scope, actorId: 'another-fixture' }, args: { title: '../../outside', items: ['Fictício'], outputPath: '/tmp/ignored' } }) });
  assert.notEqual(first.receipt.path, other.receipt.path);
  assert.ok(other.receipt.path.startsWith(`${root}/`));
  assert.equal((await readdir(root)).length, 2);
});

test('argumentos inválidos falham antes de qualquer escrita', async t => {
  const { root, adapters } = await setup(t);
  const result = await adapters['local.summary'].execute({ action: action({ args: { title: '', items: [] } }) });
  assert.equal(result.status, 'failed');
  assert.deepEqual(await readdir(root), []);
});
