import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { buildMenu, createProgressPanel, definePersona, neutral } from '../src/index.js';
import { createBaileysTransport, readSelection } from '../src/adapters/baileys.js';

const scope = { tenantId: 't', profileId: 'p', accountId: 'a', actorId: 'u' };
const options = [{ id: 'sim', title: 'Sim', action: { type: 'x.y', args: {} } }, { id: 'nao', title: 'Não', action: { type: 'x.n', args: {} } }];

test('todas as personas da pasta são válidas', async () => {
  const folder = new URL('../personas/', import.meta.url);
  for (const file of await readdir(folder)) assert.ok(definePersona(JSON.parse(await readFile(new URL(file, folder), 'utf8'))).name);
});

test('persona incompleta é recusada com o nome do campo', () => {
  assert.throws(() => definePersona({ ...neutral, copy: { ...neutral.copy, failed: '' } }), /copy\.failed/);
  assert.throws(() => definePersona({ ...neutral, trails: [] }), /trilha/);
});

test('o toque volta como identificadores, em lista e em botão', () => {
  for (const format of ['list', 'buttons']) {
    const menu = buildMenu({ id: 'm1', scope, body: 'Pode publicar?', options, format });
    const list = menu.payload.listMessage?.sections[0].rows[0].rowId;
    const native = menu.payload.documentWithCaptionMessage?.message.interactiveMessage.nativeFlowMessage.buttons[0].buttonParamsJson;
    const message = list ? { listResponseMessage: { singleSelectReply: { selectedRowId: list } } } : { interactiveResponseMessage: { nativeFlowResponseMessage: { paramsJson: native } } };
    assert.deepEqual(readSelection({ key: {}, message }), { menuId: 'm1', optionId: 'sim' });
    assert.equal(readSelection({ key: { fromMe: true }, message }), undefined);
  }
  for (const id of ['lixo', '{}', 'null', '{"menuId":1,"optionId":"sim"}']) {
    assert.equal(readSelection({ key: {}, message: { listResponseMessage: { singleSelectReply: { selectedRowId: id } } } }), undefined);
  }
});

test('transporte envia, edita e manda menu pela conexão recebida', async () => {
  const calls = [];
  const sock = { user: { id: 'eu' }, sendMessage: async (...args) => { calls.push(args); return { key: { id: 'k' } }; }, relayMessage: async (...args) => { calls.push(args); } };
  const transport = createBaileysTransport({ sock, chat: 'conversa@g.us', generateWAMessageFromContent: (jid, content) => ({ key: { id: 'menu' }, message: content }) });
  const key = await transport.send('oi');
  await transport.edit('olá', key);
  assert.deepEqual(calls[1], ['conversa@g.us', { text: 'olá', edit: key }]);
  assert.equal((await transport.sendMenu(buildMenu({ id: 'm1', scope, body: 'E aí?', options }))).id, 'menu');
  assert.equal(calls[2][2].additionalNodes[0].tag, 'biz');
});

test('a persona também troca a palavra "etapa"', async () => {
  const seen = [];
  const panel = createProgressPanel({ persona: definePersona({ ...neutral, stepWords: ['step', 'steps'] }), send: async text => { seen.push(text); return { id: '1' }; }, edit: async text => { seen.push(text); } });
  panel.stepStart('a', { label: 'read' }); await panel.flush(); panel.stepEnd('a'); await panel.finish('done');
  assert.match(seen.at(-1), /1 step ·/);
  assert.throws(() => definePersona({ ...neutral, stepWords: ['step'] }), /stepWords/);
});
