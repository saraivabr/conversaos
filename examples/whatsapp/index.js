// Validação em um WhatsApp de verdade. Leia o README desta pasta antes de rodar.
import { randomInt } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import makeWASocket, { DisconnectReason, fetchLatestWaWebVersion, generateWAMessageFromContent, useMultiFileAuthState } from 'baileys';
import qrcode from 'qrcode-terminal';
import { ActionService, MenuWorkflow } from '../../src/index.js';
import { createBaileysTransport, readSelection } from '../../src/adapters/baileys.js';
import { createLocalFileAdapters } from '../../src/adapters/local-files.js';
import { runRoteiro } from './roteiro.js';

const work = fileURLToPath(new URL('./work/', import.meta.url));
await mkdir(work, { recursive: true, mode: 0o700 });
const { state, saveCreds } = await useMultiFileAuthState(`${work}sessao`);
const quiet = { level: 'silent', child: () => quiet, trace() {}, debug() {}, info() {}, warn() {}, error() {}, fatal() {} };
const code = String(randomInt(1000, 10000));
const queue = [];
const waiting = [];
let chat;
let sock;

const next = () => queue.length ? Promise.resolve(queue.shift()) : new Promise(resolve => waiting.push(resolve));
const push = event => { const resolve = waiting.shift(); if (resolve) resolve(event); else queue.push(event); };

function receive({ messages, type }) {
  if (type !== 'notify') return;
  for (const message of messages) {
    const from = message.key?.remoteJid;
    if (message.key?.fromMe || !from || from.endsWith('@g.us') || from === 'status@broadcast') continue;
    const text = message.message?.conversation ?? message.message?.extendedTextMessage?.text;
    // Só a primeira conversa que mandar o código participa. O resto é ignorado e não é gravado.
    if (!chat) { if (text?.trim().toLowerCase() === `validar ${code}`) { chat = from; void start(); } continue; }
    if (from !== chat) continue;
    const selection = readSelection(message);
    if (selection || text) push({ text: selection ? undefined : text, selection });
  }
}

async function connect() {
  const { version } = await fetchLatestWaWebVersion({});
  sock = makeWASocket({ auth: state, version, logger: quiet, markOnlineOnConnect: false, syncFullHistory: false });
  sock.ev.on('creds.update', saveCreds);
  sock.ev.on('messages.upsert', receive);
  sock.ev.on('connection.update', ({ connection, qr, lastDisconnect }) => {
    if (qr) { console.log('\nNo celular do número de teste: Aparelhos conectados → Conectar aparelho.\n'); qrcode.generate(qr, { small: true }); }
    if (connection === 'open') console.log(chat ? '\nReconectado.' : `\nConectado. De OUTRO WhatsApp, mande para este número:\n\n    validar ${code}\n`);
    if (connection === 'close') {
      const status = lastDisconnect?.error?.output?.statusCode;
      if (status === DisconnectReason.loggedOut) { console.log('O aparelho foi desconectado. Apague a pasta work/sessao e rode de novo.'); process.exit(1); }
      setTimeout(() => connect().catch(fail), 2000);
    }
  });
}

async function start() {
  const scope = { tenantId: 'validacao', profileId: 'conversaos', accountId: 'numero-de-teste', actorId: chat };
  const adapters = { ...createLocalFileAdapters({ outputDirectory: `${work}arquivos` }), 'validacao.recusar': { execute: async () => ({ status: 'confirmed', receipt: { recusado: true } }) } };
  const actions = new ActionService({ databasePath: `${work}acoes.sqlite`, adapters });
  const menus = new MenuWorkflow({ databasePath: `${work}menus.sqlite`, actions, allowedActionTypes: Object.keys(adapters) });
  // A conexão pode cair e voltar no meio, então o transporte usa sempre a atual.
  const live = { get user() { return sock.user; }, sendMessage: (...args) => sock.sendMessage(...args), relayMessage: (...args) => sock.relayMessage(...args) };
  const transport = createBaileysTransport({ sock: live, chat, generateWAMessageFromContent });
  try {
    const results = await runRoteiro({ transport, next, menus, scope, chat });
    await writeFile(`${work}resultado.json`, JSON.stringify({ at: new Date().toISOString(), results }, null, 2), { mode: 0o600 });
    console.log(`\nResultado salvo em ${work}resultado.json`);
    menus.close(); actions.close();
    setTimeout(() => process.exit(0), 1500);
  } catch (error) { fail(error); }
}

function fail(error) { console.error('A validação parou:', error.message); process.exit(1); }
await connect().catch(fail);
