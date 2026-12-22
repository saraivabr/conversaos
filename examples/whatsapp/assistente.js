// O assistente no WhatsApp. Só responde a quem mandar o código que aparece aqui.
import { randomInt } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import makeWASocket, { DisconnectReason, downloadMediaMessage, fetchLatestWaWebVersion, generateWAMessageFromContent, useMultiFileAuthState } from 'baileys';
import qrcode from 'qrcode-terminal';
import { createBaileysTransport, readEvent } from '../../src/adapters/baileys.js';
import { configuracao, criarAssistente } from '../assistente/assistente.js';

let config;
try { config = configuracao(); } catch (error) { console.error(error.message.replace('npm start', 'npm run assistente')); process.exit(1); }
const work = fileURLToPath(new URL('./work/', import.meta.url));
mkdirSync(work, { recursive: true, mode: 0o700 });
const guest = `${work}liberados.json`;
const allowed = new Set(existsSync(guest) ? JSON.parse(readFileSync(guest, 'utf8')) : []);
const code = String(randomInt(100_000, 1_000_000));
const { state, saveCreds } = await useMultiFileAuthState(`${work}sessao`);
const quiet = { level: 'silent', child: () => quiet, trace() {}, debug() {}, info() {}, warn() {}, error() {}, fatal() {} };
let sock;
let ready = false;

// A conexão pode cair e voltar, então o transporte usa sempre a atual.
const live = { get user() { return sock.user; }, sendMessage: (...args) => sock.sendMessage(...args), relayMessage: (...args) => sock.relayMessage(...args) };
const kernel = criarAssistente({
  pasta: `${work}assistente`, ...config,
  onEvent: event => { if (/failed|error/.test(event.type)) console.error(`[${event.type}] ${event.error ?? ''}`); },
  transport: chat => ({ ...createBaileysTransport({ sock: live, chat, generateWAMessageFromContent }), typing: () => sock.sendPresenceUpdate('composing', chat) }),
});

function receive({ messages, type }) {
  if (type !== 'notify') return;
  for (const message of messages) {
    const event = readEvent(message, { me: [sock.user?.id, sock.user?.lid], download: item => downloadMediaMessage(item, 'buffer', {}) });
    if (!event) continue;
    if (!allowed.has(event.actor)) {
      if (event.group || event.text?.trim().toLowerCase() !== `entrar ${code}`) continue; // Quem não tem o código não é respondido nem gravado.
      allowed.add(event.actor);
      writeFileSync(guest, JSON.stringify([...allowed]), { mode: 0o600 });
      event.text = 'Oi! Acabei de entrar. O que você sabe fazer?';
    }
    kernel.receive(event);
  }
}

async function connect() {
  const { version } = await fetchLatestWaWebVersion({});
  sock = makeWASocket({ auth: state, version, logger: quiet, markOnlineOnConnect: false, syncFullHistory: false });
  sock.ev.on('creds.update', saveCreds);
  sock.ev.on('messages.upsert', receive);
  sock.ev.on('connection.update', ({ connection, qr, lastDisconnect }) => {
    if (qr) { console.log('\nNo celular do número do assistente: Aparelhos conectados → Conectar aparelho.\n'); qrcode.generate(qr, { small: true }); }
    if (connection === 'open' && !ready) { ready = true; kernel.recover(); console.log(`\nNo ar. De OUTRO WhatsApp, mande para este número:\n\n    entrar ${code}\n`); }
    if (connection === 'close') {
      if (lastDisconnect?.error?.output?.statusCode === DisconnectReason.loggedOut) { console.log('O aparelho foi desconectado. Apague a pasta work/sessao e rode de novo.'); kernel.close(); process.exit(1); }
      setTimeout(() => connect().catch(retry), 2000);
    }
  });
}
function retry(error) { console.error('Sem conexão, tentando de novo:', error.message); setTimeout(() => connect().catch(retry), 10_000); }
process.on('SIGINT', () => { kernel.close(); process.exit(0); });
await connect().catch(retry);
