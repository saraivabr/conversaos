// A ligação com o WhatsApp: conecta, guarda o que chega e envia uma vez só.
import { createHash } from 'node:crypto';
import { rm } from 'node:fs/promises';
import * as baileys from 'baileys';

const { DisconnectReason, fetchLatestWaWebVersion, useMultiFileAuthState } = baileys;
const mudo = { level: 'silent', child: () => mudo, trace() {}, debug() {}, info() {}, warn() {}, error() {}, fatal() {} };
const ENVIADA = 2; // SERVER_ACK: o WhatsApp recebeu. 0 é erro, 1 é na fila, 3 entregue, 4 lida.
const NOMES = { imageMessage: 'foto', videoMessage: 'vídeo', audioMessage: 'áudio', documentMessage: 'documento', stickerMessage: 'figurinha', locationMessage: 'localização', contactMessage: 'contato', contactsArrayMessage: 'contatos', pollCreationMessage: 'enquete', pollCreationMessageV3: 'enquete' };

export function lerConteudo(mensagem) {
  let m = mensagem;
  for (let i = 0; i < 6 && m; i += 1) {
    const dentro = m.ephemeralMessage?.message ?? m.viewOnceMessage?.message ?? m.viewOnceMessageV2?.message ?? m.documentWithCaptionMessage?.message ?? m.editedMessage?.message ?? m.deviceSentMessage?.message;
    if (!dentro) break;
    m = dentro;
  }
  if (!m) return undefined;
  const texto = m.conversation ?? m.extendedTextMessage?.text ?? m.interactiveMessage?.body?.text ?? m.listMessage?.description ?? m.buttonsResponseMessage?.selectedDisplayText ?? m.listResponseMessage?.title;
  if (texto) return { tipo: 'texto', texto };
  const chave = Object.keys(NOMES).find(nome => m[nome]);
  if (!chave) return undefined;
  const nome = NOMES[chave];
  return { tipo: nome, texto: [`[${nome}]`, m[chave].fileName, m[chave].caption, m[chave].name].filter(Boolean).join(' ') };
}

/** O mesmo envio tem sempre o mesmo id de mensagem. É assim que dá para procurar a prova depois. */
export const idDaMensagem = chave => `3EB0${createHash('sha256').update(chave).digest('hex').slice(0, 18).toUpperCase()}`;

export function criarZap({ pasta, loja, aoReceber = () => {}, aoConectar = () => {}, aoFalarComigo = () => {}, esperaMs = 10_000, criarSocket = baileys.default, versao = () => fetchLatestWaWebVersion({}), log = console.log }) {
  const estado = { ligado: false, qr: undefined, numero: undefined, saiu: false };
  const nossas = new Set(); // Mensagens que este servidor mandou: nunca valem como resposta do dono.
  const esperando = new Map();
  let sock; let parado = false; let volta;

  const eu = () => [sock?.user?.id, sock?.user?.lid].filter(Boolean).map(jid => loja.principal(jid));
  const avisar = id => { esperando.get(id)?.(); };

  function guardar(m, aoVivo) {
    const chat = m.key?.remoteJid;
    if (!chat || !m.key.id || chat === 'status@broadcast' || chat.endsWith('@newsletter') || chat.endsWith('@broadcast')) return;
    loja.ligar(chat, m.key.remoteJidAlt); loja.ligar(m.key.participant, m.key.participantAlt);
    const conteudo = lerConteudo(m.message);
    if (!conteudo) return;
    const grupo = chat.endsWith('@g.us');
    const minha = Boolean(m.key.fromMe);
    const autor = minha ? (sock?.user?.id ?? chat) : grupo ? (m.key.participant ?? m.participant ?? chat) : chat;
    if (!minha) loja.nomear(autor, m.pushName);
    loja.guardar({ chat, id: m.key.id, autor, minha, quando: Number(m.messageTimestamp ?? 0) * 1000 || Date.now(), tipo: conteudo.tipo, texto: conteudo.texto, estado: Number(m.status ?? 0) });
    if (!aoVivo) return;
    if (minha && !nossas.has(m.key.id) && eu().includes(loja.principal(chat))) aoFalarComigo(conteudo.texto);
    if (!minha) aoReceber(m, { me: [sock.user?.id, sock.user?.lid] });
  }
  const tentar = fn => valor => { try { fn(valor); } catch (erro) { log(`[whatsapp] não consegui guardar: ${erro.message}`); } };

  async function conectar() {
    if (parado) return;
    const { state, saveCreds } = await useMultiFileAuthState(`${pasta}/sessao`);
    const { version } = await versao();
    if (parado) return;
    const atual = criarSocket({ auth: state, version, logger: mudo, markOnlineOnConnect: false, syncFullHistory: false, browser: ['ConversaOS', 'Chrome', '1.0'] });
    sock = atual;
    atual.ev.on('creds.update', saveCreds);
    atual.ev.on('messages.upsert', ({ messages, type }) => messages.forEach(tentar(m => guardar(m, type === 'notify'))));
    atual.ev.on('messages.update', mudancas => mudancas.forEach(tentar(({ key, update }) => {
      if (typeof update.status === 'number') { loja.marcar(key.id, update.status); avisar(key.id); }
      if (update.message?.editedMessage) { const novo = lerConteudo(update.message); if (novo) loja.trocarTexto(key.id, novo.texto); }
      if (update.message === null) loja.trocarTexto(key.id, '[mensagem apagada]', 'apagada');
    })));
    atual.ev.on('messaging-history.set', ({ chats = [], contacts = [], messages = [], lidPnMappings = [] }) => {
      lidPnMappings.forEach(tentar(({ lid, pn }) => loja.ligar(pn, lid)));
      contacts.forEach(tentar(contato)); chats.forEach(tentar(c => loja.nomear(c.id, c.name, 2))); messages.forEach(tentar(m => guardar(m, false)));
    });
    const contato = c => { loja.ligar(c.phoneNumber ?? c.id, c.lid ?? c.id); loja.nomear(c.id, c.name, 2); loja.nomear(c.id, c.notify); };
    atual.ev.on('contacts.upsert', lista => lista.forEach(tentar(contato))); atual.ev.on('contacts.update', lista => lista.forEach(tentar(contato)));
    for (const evento of ['groups.upsert', 'groups.update']) atual.ev.on(evento, grupos => grupos.forEach(tentar(g => loja.nomear(g.id, g.subject, 2))));
    atual.ev.on('connection.update', ({ connection, qr, lastDisconnect }) => {
      if (atual !== sock || parado) return;
      if (qr) Object.assign(estado, { qr, ligado: false });
      if (connection === 'open') {
        Object.assign(estado, { ligado: true, qr: undefined, saiu: false, numero: atual.user?.id?.split(/[:@]/)[0] });
        loja.ligar(atual.user?.id, atual.user?.lid); log('[whatsapp] conectado'); aoConectar(atual);
        Promise.resolve(atual.groupFetchAllParticipating?.()).then(grupos => Object.values(grupos ?? {}).forEach(g => loja.nomear(g.id, g.subject, 2))).catch(() => {});
      }
      if (connection === 'close') {
        Object.assign(estado, { ligado: false, qr: undefined });
        const saiu = lastDisconnect?.error?.output?.statusCode === DisconnectReason.loggedOut;
        estado.saiu = saiu;
        volta = setTimeout(async () => { if (saiu) await rm(`${pasta}/sessao`, { recursive: true, force: true }); ligar(); }, saiu ? 0 : 2000);
      }
    });
  }
  function ligar() { conectar().catch(erro => { log(`[whatsapp] sem conexão, tentando de novo: ${erro.message}`); volta = setTimeout(ligar, 10_000); }); }

  function esperarAceite(id) {
    if (loja.estado(id) >= ENVIADA) return Promise.resolve();
    return new Promise(pronto => {
      const fim = () => { clearTimeout(relogio); esperando.delete(id); pronto(); };
      const relogio = setTimeout(fim, esperaMs);
      esperando.set(id, () => { if (loja.estado(id) >= ENVIADA) fim(); });
    });
  }
  const prova = id => loja.estado(id) >= ENVIADA
    ? { status: 'confirmed', receipt: { mensagem: id, estado: ['', '', 'o WhatsApp recebeu', 'entregue no aparelho', 'lida', 'lida'][loja.estado(id)] ?? 'o WhatsApp recebeu' } }
    : { status: 'unknown', error: { code: 'SEM_PROVA', message: 'O WhatsApp ainda não confirmou que recebeu. Não reenvie: confira antes.' } };

  return {
    estado, ligar, eu,
    numeroProprio: () => eu()[0],
    /** Acha o endereço certo de um telefone. No Brasil, o nono dígito pode existir ou não. */
    async acharNumero(numero) { const [achado] = await sock.onWhatsApp(numero) ?? []; return achado?.exists ? loja.principal(achado.jid) : undefined; },
    async avisarDono(texto) {
      const jid = eu()[0];
      if (!estado.ligado || !jid) return false;
      const id = idDaMensagem(`aviso:${Date.now()}:${Math.random()}`);
      nossas.add(id);
      await sock.sendMessage(jid, { text: texto }, { messageId: id });
      return true;
    },
    /** Peça de ação do ConversaOS: executa uma vez e só confirma com a prova do WhatsApp. */
    envio: {
      async execute({ action, idempotencyKey }) {
        if (!estado.ligado) return { status: 'failed', error: { code: 'DESLIGADO', message: 'O WhatsApp está desconectado. Nada foi enviado.' } };
        const { conversa, texto, responder_a: citada } = action.args;
        const id = idDaMensagem(idempotencyKey);
        const original = citada && loja.mensagem(conversa, citada);
        nossas.add(id);
        loja.guardar({ chat: conversa, id, autor: sock.user.id, minha: true, quando: Date.now(), tipo: 'texto', texto });
        await sock.sendMessage(conversa, { text: texto }, { messageId: id, ...(original ? { quoted: { key: { remoteJid: conversa, id: citada, fromMe: Boolean(original.minha), ...(conversa.endsWith('@g.us') ? { participant: original.autor } : {}) }, message: { conversation: original.texto } } } : {}) });
        await esperarAceite(id);
        return prova(id);
      },
      reconcile: async ({ idempotencyKey }) => prova(idDaMensagem(idempotencyKey)),
    },
    async sair() { try { await sock?.logout(); } catch { /* já estava fora */ } },
    fechar() { parado = true; clearTimeout(volta); try { sock?.end?.(undefined); } catch { /* já fechou */ } },
  };
}
