import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { ActionService } from '../src/actions.js';
import { MenuWorkflow } from '../src/menu-workflow.js';
import { createLocalFileAdapters } from '../src/adapters/local-files.js';

const scope = { tenantId: 'synthetic', profileId: 'test-profile', accountId: 'fake-account', actorId: 'fake-owner' };
const options = [
  { id: 'summary', title: 'Resumo', action: { type: 'local.summary', args: { title: 'Teste fictício', items: ['Revisar proposta fictícia', 'Organizar pauta fictícia'] } } },
  { id: 'checklist', title: 'Checklist', action: { type: 'local.checklist', args: { title: 'Tarefas fictícias', items: ['Preparar exemplo', 'Conferir exemplo'] } } }
];
const selection = (menuId, optionId = 'summary') => ({ menuId, optionId, accountId: scope.accountId, actorId: scope.actorId });

async function fixture(t, customize = value => value) {
  const root = await mkdtemp(join(tmpdir(), 'conversaos-isolated-'));
  const databasePath = join(root, 'actions.sqlite');
  const menuPath = join(root, 'menus.sqlite');
  const outputDirectory = join(root, 'artifacts');
  const adapters = customize(createLocalFileAdapters({ outputDirectory }));
  let actions = new ActionService({ databasePath, adapters });
  let workflow = new MenuWorkflow({ databasePath: menuPath, actions, allowedActionTypes: Object.keys(adapters) });
  t.after(async () => { workflow.close(); actions.close(); await rm(root, { recursive: true, force: true }); });
  return {
    root, outputDirectory, adapters,
    get actions() { return actions; }, get workflow() { return workflow; },
    restart({ clock, allowedActionTypes = Object.keys(adapters) } = {}) {
      workflow.close(); actions.close();
      actions = new ActionService({ databasePath, adapters });
      workflow = new MenuWorkflow({ databasePath: menuPath, actions, allowedActionTypes, ...(clock ? { clock } : {}) });
    }
  };
}
function create(workflow, extra = {}) { return workflow.create({ scope, conversationId: 'fake-chat', taskId: 'task-fixture', id: 'menu-fixture', body: 'Escolha uma tarefa de teste', options, ...extra }); }

test('botão grava arquivo real; replay após reinício e expiração usa a mesma ação', async t => {
  let calls = 0;
  const f = await fixture(t, adapters => {
    const original = adapters['local.summary'];
    return { ...adapters, 'local.summary': { ...original, async execute(input) { calls++; return original.execute(input); } } };
  });
  const { menu, expiresAt } = create(f.workflow);
  assert.equal(menu.format, 'buttons');
  const action = await f.workflow.choose({ conversationId: 'fake-chat', scope, selection: selection(menu.id) });
  assert.equal(action.status, 'confirmed');
  const content = await readFile(action.receipt.path, 'utf8');
  assert.match(content, /Revisar proposta fictícia/);
  assert.equal(action.receipt.sha256, createHash('sha256').update(content).digest('hex'));
  f.restart({ clock: () => expiresAt + 1 });
  const repeated = await f.workflow.choose({ conversationId: 'fake-chat', scope, selection: selection(menu.id) });
  assert.equal(repeated.id, action.id);
  assert.equal(repeated.status, 'confirmed');
  assert.equal(calls, 1);
  assert.equal((await readdir(f.outputDirectory)).length, 1);
});

test('lista mantém descrição e dispara a tarefa associada; outra escolha é rejeitada', async t => {
  const f = await fixture(t);
  const listOptions = options.map(option => ({ ...option, description: `Descrição de ${option.title}` }));
  const { menu } = create(f.workflow, { options: listOptions });
  assert.equal(menu.format, 'list');
  assert.equal(menu.options[1].description, 'Descrição de Checklist');
  const action = await f.workflow.choose({ conversationId: 'fake-chat', scope, selection: selection(menu.id, 'checklist') });
  assert.equal(action.type, 'local.checklist');
  assert.match(await readFile(action.receipt.path, 'utf8'), /- \[ \] Preparar exemplo/);
  await assert.rejects(f.workflow.choose({ conversationId: 'fake-chat', scope, selection: selection(menu.id) }), { code: 'MENU_ALREADY_SELECTED' });
  assert.equal((await readdir(f.outputDirectory)).length, 1);
});

test('escopo e remetente adulterados não executam nem consomem a escolha', async t => {
  const f = await fixture(t);
  const { menu } = create(f.workflow);
  await assert.rejects(f.workflow.choose({ scope, conversationId: 'other-chat', selection: selection(menu.id) }), { code: 'CONVERSATION_MISMATCH' });
  for (const key of Object.keys(scope)) {
    await assert.rejects(f.workflow.choose({ conversationId: 'fake-chat', scope: { ...scope, [key]: 'intruder' }, selection: selection(menu.id) }));
  }
  for (const key of ['accountId', 'actorId']) {
    await assert.rejects(f.workflow.choose({ conversationId: 'fake-chat', scope, selection: { ...selection(menu.id), [key]: 'intruder' } }));
  }
  await assert.rejects(f.workflow.choose({ conversationId: 'fake-chat', scope, selection: selection(menu.id, 'invented') }));
  const action = await f.workflow.choose({ conversationId: 'fake-chat', scope, selection: selection(menu.id) });
  assert.equal(action.status, 'confirmed');
  assert.equal((await readdir(f.outputDirectory)).length, 1);
});

test('timeout após efeito continua incerto após expiração; só reconciliação confirma', async t => {
  let calls = 0;
  const f = await fixture(t, adapters => {
    const original = adapters['local.summary'];
    return { ...adapters, 'local.summary': { ...original, async execute(input) { calls++; await original.execute(input); throw new Error('Conexão caiu após escrita'); } } };
  });
  const { menu, expiresAt } = create(f.workflow);
  const uncertain = await f.workflow.choose({ conversationId: 'fake-chat', scope, selection: selection(menu.id) });
  assert.equal(uncertain.status, 'unknown');
  f.restart({ clock: () => expiresAt + 1 });
  const repeated = await f.workflow.choose({ conversationId: 'fake-chat', scope, selection: selection(menu.id) });
  assert.equal(repeated.status, 'unknown');
  const checked = await f.actions.reconcile({ scope, actionId: repeated.id, expectedRevision: repeated.revision });
  assert.equal(checked.status, 'confirmed');
  assert.equal(calls, 1);
  assert.equal((await readdir(f.outputDirectory)).length, 1);
});

test('dois callbacks concorrentes compartilham uma única execução', async t => {
  let calls = 0;
  const f = await fixture(t, adapters => {
    const original = adapters['local.summary'];
    return { ...adapters, 'local.summary': { ...original, async execute(input) { calls++; await new Promise(resolve => setImmediate(resolve)); return original.execute(input); } } };
  });
  const { menu } = create(f.workflow);
  const results = await Promise.all(Array.from({ length: 8 }, () => f.workflow.choose({ conversationId: 'fake-chat', scope, selection: selection(menu.id) })));
  assert.equal(new Set(results.map(result => result.id)).size, 1);
  assert.equal(calls, 1);
  assert.equal(f.actions.status({ scope, actionId: results[0].id }).status, 'confirmed');
});

test('menu persistido é retomado antes da escolha e não pode ser redefinido', async t => {
  const f = await fixture(t);
  const { menu, expiresAt } = create(f.workflow);
  f.restart();
  assert.equal(create(f.workflow).expiresAt, expiresAt);
  assert.throws(() => create(f.workflow, { body: 'Outra tarefa' }), { code: 'MENU_CONFLICT' });
  const action = await f.workflow.choose({ conversationId: 'fake-chat', scope, selection: selection(menu.id) });
  assert.equal(action.status, 'confirmed');
});

test('menu vencido e tipo removido da autorização não executam', async t => {
  const f = await fixture(t);
  const { menu, expiresAt } = create(f.workflow, { ttlMs: 1 });
  f.restart({ clock: () => expiresAt });
  await assert.rejects(f.workflow.choose({ conversationId: 'fake-chat', scope, selection: selection(menu.id) }), { code: 'MENU_EXPIRED' });
  f.restart({ allowedActionTypes: ['local.checklist'] });
  await assert.rejects(f.workflow.choose({ conversationId: 'fake-chat', scope, selection: selection(menu.id) }), { code: 'ACTION_NOT_ALLOWED' });
  assert.throws(() => create(f.workflow, { id: 'forbidden' }), { code: 'ACTION_NOT_ALLOWED' });
});

test('queda após gravar escolha permite retomada após expiração sem trocar a ação', async t => {
  const f = await fixture(t);
  const { menu, expiresAt } = create(f.workflow);
  const original = f.actions.prepare.bind(f.actions);
  f.actions.prepare = () => { throw new Error('Queda antes do registro da ação'); };
  await assert.rejects(f.workflow.choose({ conversationId: 'fake-chat', scope, selection: selection(menu.id) }), /Queda/);
  f.actions.prepare = original;
  await assert.rejects(f.workflow.choose({ conversationId: 'fake-chat', scope, selection: selection(menu.id, 'checklist') }), { code: 'MENU_ALREADY_SELECTED' });
  f.restart({ clock: () => expiresAt + 1 });
  const action = await f.workflow.choose({ conversationId: 'fake-chat', scope, selection: selection(menu.id) });
  assert.equal(action.status, 'confirmed');
});

test('dados de ação enviados junto ao callback não substituem a ação persistida', async t => {
  const f = await fixture(t);
  const { menu } = create(f.workflow);
  await assert.rejects(f.workflow.choose({ conversationId: 'fake-chat', scope, selection: {
    ...selection(menu.id), action: { type: 'local.checklist', args: { title: 'ADULTERADO', items: ['ADULTERADO'] } }
  } }));
  const action = await f.workflow.choose({ conversationId: 'fake-chat', scope, selection: selection(menu.id) });
  assert.equal(action.type, 'local.summary');
  assert.doesNotMatch(await readFile(action.receipt.path, 'utf8'), /ADULTERADO/);
});
