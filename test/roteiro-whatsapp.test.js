import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ActionService, MenuWorkflow } from '../src/index.js';
import { createBaileysTransport, readSelection } from '../src/adapters/baileys.js';
import { createLocalFileAdapters } from '../src/adapters/local-files.js';
import { runRoteiro } from '../examples/whatsapp/roteiro.js';

// Uma pessoa simulada: toca na opção pedida e responde "sim" quando perguntam.
async function person({ approve = 'sim', skipMenus = false } = {}) {
  const root = await mkdtemp(join(tmpdir(), 'conversaos-'));
  const inbox = []; const waiting = []; const screen = new Map(); let count = 0;
  const reply = event => { const resolve = waiting.shift(); if (resolve) resolve(event); else inbox.push(event); };
  const sock = {
    user: { id: 'teste' },
    async sendMessage(chat, { text, edit }) {
      const key = edit ?? { id: `m${count += 1}` };
      if (edit) assert.ok(screen.has(edit.id));
      screen.set(key.id, [...(screen.get(key.id) ?? []), text]);
      if (text === 'Apareceu certo?') reply({ text: 'Sim' });
      return { key };
    },
    async relayMessage(chat, content) {
      if (skipMenus) { reply({ text: 'pular' }); return; }
      const rows = content.listMessage?.sections[0].rows.map(row => row.rowId);
      const ids = rows ?? content.documentWithCaptionMessage.message.interactiveMessage.nativeFlowMessage.buttons.map(button => JSON.parse(button.buttonParamsJson).id);
      const id = ids.find(item => JSON.parse(item).optionId === approve) ?? ids[0];
      const message = rows ? { listResponseMessage: { singleSelectReply: { selectedRowId: id } } } : { interactiveResponseMessage: { nativeFlowResponseMessage: { paramsJson: JSON.stringify({ id }) } } };
      reply({ selection: readSelection({ key: {}, message }) });
    },
  };
  const adapters = { ...createLocalFileAdapters({ outputDirectory: join(root, 'arquivos') }), 'validacao.recusar': { execute: async () => ({ status: 'confirmed', receipt: { recusado: true } }) } };
  const actions = new ActionService({ databasePath: join(root, 'a.sqlite'), adapters });
  const menus = new MenuWorkflow({ databasePath: join(root, 'm.sqlite'), actions, allowedActionTypes: Object.keys(adapters) });
  try {
    const results = await runRoteiro({
      transport: createBaileysTransport({ sock, chat: 'c', generateWAMessageFromContent: (jid, content) => ({ key: { id: `menu${count += 1}` }, message: content }) }),
      next: () => inbox.length ? Promise.resolve(inbox.shift()) : new Promise(resolve => waiting.push(resolve)),
      menus, chat: 'c', pause: 0, log: () => {}, scope: { tenantId: 't', profileId: 'p', accountId: 'a', actorId: 'c' },
    });
    return { results, screen: [...screen.values()], files: (await readdir(join(root, 'arquivos')).catch(() => [])).length };
  } finally { menus.close(); actions.close(); await rm(root, { recursive: true, force: true }); }
}

test('o roteiro inteiro passa e cada tarefa usa um balão só', async () => {
  const { results, screen, files } = await person();
  assert.equal(results.length, 9);
  assert.deepEqual(results.filter(item => !item.passed), []);
  assert.equal(files, 3);
  const last = screen.map(edits => edits.at(-1));
  assert.ok(last.some(text => /Planilha de exemplo pronta/.test(text)));
  assert.ok(last.includes('Esta é a resposta final.'));
  assert.ok(last.some(text => /Não deu certo/.test(text)));
  assert.ok(!screen.flat().some(text => /responder$/.test(text)), 'tarefa rápida criou balão');
});

test('recusar a aprovação não cria o arquivo', async () => {
  const { results, files, screen } = await person({ approve: 'nao' });
  assert.equal(files, 2);
  assert.match(results.at(-1).machine, /recusou/);
  assert.ok(screen.some(edits => /Cancelado/.test(edits.at(-1))));
});

test('menu que não aparece vira reprovação, mesmo com "sim"', async () => {
  const { results } = await person({ skipMenus: true });
  assert.deepEqual(results.filter(item => !item.passed).map(item => item.test), ['Lista', 'Botões', 'Aprovação']);
});
