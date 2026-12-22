/**
 * Liga o ConversaOS a uma conexão Baileys que já existe. Não abre sessão nem guarda credencial.
 * O Baileys não é a API oficial do WhatsApp: veja os riscos em SECURITY.md.
 */
const unwrap = content => {
  let message = content;
  for (let depth = 0; depth < 6 && message; depth += 1) {
    const inner = message.ephemeralMessage?.message ?? message.viewOnceMessage?.message ?? message.viewOnceMessageV2?.message ?? message.documentWithCaptionMessage?.message;
    if (!inner) break;
    message = inner;
  }
  return message ?? {};
};

export function menuNodes(chat, format) {
  if (format === 'list') return [{ tag: 'biz', attrs: {}, content: [{ tag: 'list', attrs: { type: 'product_list', v: '2' } }] }];
  return [
    { tag: 'biz', attrs: {}, content: [{ tag: 'interactive', attrs: { type: 'native_flow', v: '1' }, content: [{ tag: 'native_flow', attrs: { name: 'mixed', v: '9' } }] }] },
    ...(chat.endsWith('@g.us') ? [] : [{ tag: 'bot', attrs: { biz_bot: '1' } }]),
  ];
}

/** generateWAMessageFromContent vem do pacote baileys instalado por você. */
export function createBaileysTransport({ sock, chat, generateWAMessageFromContent }) {
  if (typeof sock?.sendMessage !== 'function' || typeof chat !== 'string' || !chat) throw new TypeError('sock e chat são obrigatórios.');
  return {
    send: async text => (await sock.sendMessage(chat, { text }))?.key,
    edit: (text, key) => sock.sendMessage(chat, { text, edit: key }),
    /** Devolve a chave local. Isso confirma o envio à conexão, não a entrega ao aparelho. */
    async sendMenu(menu) {
      if (typeof generateWAMessageFromContent !== 'function') throw new TypeError('generateWAMessageFromContent é obrigatório para menus.');
      const message = generateWAMessageFromContent(chat, menu.payload, { userJid: sock.user?.id });
      await sock.relayMessage(chat, message.message, { messageId: message.key.id, additionalNodes: menuNodes(chat, menu.format) });
      return message.key;
    },
  };
}

/** Lê o toque em um menu. Devolve { menuId, optionId } ou undefined. Conta e autor vêm do host, nunca daqui. */
export function readSelection(event) {
  if (event?.key?.fromMe) return undefined;
  const message = unwrap(event?.message);
  let id = message.listResponseMessage?.singleSelectReply?.selectedRowId ?? message.buttonsResponseMessage?.selectedButtonId ?? message.templateButtonReplyMessage?.selectedId;
  try {
    const native = message.interactiveResponseMessage?.nativeFlowResponseMessage?.paramsJson;
    if (!id && typeof native === 'string' && native.length < 10_000) id = JSON.parse(native).id;
    if (typeof id !== 'string' || id.length > 1000) return undefined;
    const { menuId, optionId } = JSON.parse(id);
    return typeof menuId === 'string' && typeof optionId === 'string' ? { menuId, optionId } : undefined;
  } catch { return undefined; }
}

const user = jid => String(jid ?? '').split('@')[0].split(':')[0];

/**
 * Traduz uma mensagem do Baileys para o evento do núcleo. Devolve undefined quando não há o que responder.
 * me: os identificadores do próprio número (sock.user.id e sock.user.lid). download: baixa o arquivo, só se alguém for abrir.
 */
export function readEvent(event, { me = [], download } = {}) {
  const { key } = event ?? {};
  const chat = key?.remoteJid;
  if (!key?.id || key.fromMe || !chat || chat === 'status@broadcast' || chat.endsWith('@newsletter')) return undefined;
  const group = chat.endsWith('@g.us');
  const actor = group ? key.participant : chat;
  if (!actor) return undefined;
  const message = unwrap(event.message);
  const selection = readSelection(event);
  const kind = ['audio', 'image', 'document'].find(name => message[`${name}Message`]);
  const content = kind ? message[`${kind}Message`] : message.extendedTextMessage;
  const text = message.conversation ?? message.extendedTextMessage?.text ?? content?.caption;
  if (!selection && !text && !kind) return undefined;
  const context = content?.contextInfo ?? {};
  const quotedMessage = unwrap(context.quotedMessage);
  const quoted = quotedMessage.conversation ?? quotedMessage.extendedTextMessage?.text;
  const mine = new Set(me.filter(Boolean).map(user));
  const addressed = !group || mine.has(user(context.participant)) || (context.mentionedJid ?? []).some(jid => mine.has(user(jid)));
  return {
    id: key.id, chat, actor, group, addressed,
    ...(selection ? { selection } : {}), ...(!selection && text ? { text } : {}), ...(quoted ? { quoted } : {}),
    ...(kind ? { media: { kind, mime: content.mimetype, ...(download ? { read: () => download(event) } : {}) } } : {}),
  };
}
