import test from 'node:test';
import assert from 'node:assert/strict';
import { createChatModel, createTranscriber } from '../src/models/openai.js';
import { readEvent } from '../src/adapters/baileys.js';

const reply = (body, status = 200) => async () => new Response(JSON.stringify(body), { status });

test('modelo: manda histórico com ferramentas e lê as chamadas', async () => {
  let sent;
  const model = createChatModel({ baseUrl: 'http://x/v1/', apiKey: 'k', model: 'm', fetch: async (url, options) => { sent = { url, ...options, body: JSON.parse(options.body) }; return new Response(JSON.stringify({ choices: [{ message: { content: null, tool_calls: [{ function: { name: 'a', arguments: '{"b":1}' } }, { function: { name: 'c', arguments: '{quebrado' } }] } }] })); } });
  const out = await model({ system: 's', tools: [{ name: 'a', description: 'd', parameters: { type: 'object' } }], messages: [{ role: 'user', text: 'oi' }, { role: 'assistant', text: '', calls: [{ id: '1', name: 'a', args: { b: 1 } }] }, { role: 'tool', callId: '1', name: 'a', result: { status: 'confirmed' } }] });
  assert.equal(sent.url, 'http://x/v1/chat/completions'); assert.equal(sent.headers.authorization, 'Bearer k');
  assert.deepEqual(sent.body.messages.map(item => item.role), ['system', 'user', 'assistant', 'tool']);
  assert.equal(sent.body.messages[3].tool_call_id, sent.body.messages[2].tool_calls[0].id);
  assert.deepEqual(out, { text: '', calls: [{ name: 'a', args: { b: 1 } }, { name: 'c', args: undefined }] });
});

test('modelo: erro não repete o corpo, que pode ter dados da conversa', async () => {
  await assert.rejects(createChatModel({ baseUrl: 'http://x', model: 'm', fetch: reply({ segredo: 'abc' }, 500) })({ system: '', messages: [], tools: [] }), error => /500/.test(error.message) && !/abc/.test(error.message));
});

test('transcrição: devolve o texto e recusa vazio', async () => {
  const audio = { read: async () => Buffer.from('x') };
  assert.equal(await createTranscriber({ baseUrl: 'http://x', model: 'm', fetch: reply({ text: ' oi ' }) })(audio), 'oi');
  await assert.rejects(createTranscriber({ baseUrl: 'http://x', model: 'm', fetch: reply({ text: '' }) })(audio));
});

test('WhatsApp: lê texto, resposta citada, áudio, legenda e toque', async () => {
  const key = { id: 'A', remoteJid: '1@lid' };
  assert.deepEqual(readEvent({ key, message: { conversation: 'oi' } }), { id: 'A', chat: '1@lid', actor: '1@lid', group: false, addressed: true, text: 'oi' });
  assert.equal(readEvent({ key, message: { extendedTextMessage: { text: 'isso', contextInfo: { quotedMessage: { conversation: 'antes' } } } } }).quoted, 'antes');
  const audio = readEvent({ key, message: { ephemeralMessage: { message: { audioMessage: { mimetype: 'audio/ogg' } } } } }, { download: async () => 'bytes' });
  assert.equal(audio.media.kind, 'audio'); assert.equal(await audio.media.read(), 'bytes');
  assert.equal(readEvent({ key, message: { imageMessage: { caption: 'olha' } } }).text, 'olha');
  assert.deepEqual(readEvent({ key, message: { listResponseMessage: { singleSelectReply: { selectedRowId: '{"menuId":"m","optionId":"o"}' } } } }).selection, { menuId: 'm', optionId: 'o' });
});

test('WhatsApp: em grupo o autor é quem escreveu, e só conta chamado quando é chamado', () => {
  const key = { id: 'A', remoteJid: 'g@g.us', participant: '7@lid' };
  const read = contextInfo => readEvent({ key, message: { extendedTextMessage: { text: 'x', contextInfo } } }, { me: ['55:3@s.whatsapp.net', '9:3@lid'] });
  assert.equal(read().actor, '7@lid'); assert.equal(read().addressed, false);
  assert.equal(read({ mentionedJid: ['9@lid'] }).addressed, true); assert.equal(read({ participant: '55@s.whatsapp.net' }).addressed, true);
  assert.equal(read({ participant: '8@lid', mentionedJid: ['8@lid'] }).addressed, false);
});

test('WhatsApp: ignora o próprio número, status, canal e mensagem de sistema', () => {
  const message = { conversation: 'x' };
  for (const key of [{ id: 'A', remoteJid: '1@lid', fromMe: true }, { id: 'A', remoteJid: 'status@broadcast' }, { id: 'A', remoteJid: '1@newsletter' }]) assert.equal(readEvent({ key, message }), undefined);
  assert.equal(readEvent({ key: { id: 'A', remoteJid: '1@lid' }, message: { protocolMessage: {} } }), undefined);
});

test('modelo: o raciocínio interno não chega à pessoa', async () => {
  for (const [content, expected] of [['<think>hum</think>\n\nOi', 'Oi'], ['hum\n</think>\nOi', 'Oi'], ['<think>sem fim', ''], ['Oi', 'Oi']]) {
    const { text } = await createChatModel({ baseUrl: 'http://x', model: 'm', fetch: reply({ choices: [{ message: { content } }] }) })({ system: '', messages: [], tools: [] });
    assert.equal(text, expected);
  }
});
