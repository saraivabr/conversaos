import { isDeepStrictEqual } from 'node:util';

/**
 * Menus de WhatsApp como funções puras: montam o payload nativo e conferem a escolha.
 * Aqui não há conexão, envio, credencial nem sessão.
 */
export class MenuError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'MenuError';
    this.code = code;
  }
}

const fail = (code, message) => { throw new MenuError(code, message); };
const SCOPE_KEYS = ['tenantId', 'profileId', 'accountId', 'actorId'];
const FORMATS = ['auto', 'buttons', 'list'];

function object(value, name, allowed) {
  if (!value || typeof value !== 'object' || Array.isArray(value)
      || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) {
    fail('INVALID_INPUT', `${name}: objeto simples obrigatório.`);
  }
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) fail('INVALID_INPUT', `${name}: campo desconhecido ${key}.`);
  }
  return value;
}

function text(value, name, max, optional = false) {
  if (value === undefined && optional) return undefined;
  if (typeof value !== 'string' || !value.trim() || value.length > max || /\u0000/.test(value)) {
    fail('INVALID_INPUT', `${name}: texto obrigatório, máximo ${max} caracteres.`);
  }
  return value;
}

function identifier(value, name) {
  const result = text(value, name, 128);
  if (/\s|[\u0000-\u001f\u007f]/u.test(result)) {
    fail('INVALID_INPUT', `${name}: identificador sem espaços ou caracteres de controle.`);
  }
  return result;
}

function normalizeScope(value) {
  object(value, 'scope', SCOPE_KEYS);
  return Object.fromEntries(SCOPE_KEYS.map(key => [key, identifier(value[key], `scope.${key}`)]));
}

function cloneJson(value, state = { seen: new Set(), nodes: 0 }, depth = 0) {
  if (depth > 12 || ++state.nodes > 10_000) fail('INVALID_INPUT', 'action.args: estrutura excessiva.');
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (!value || typeof value !== 'object' || state.seen.has(value)) {
    fail('INVALID_INPUT', 'action.args: use apenas valores JSON finitos, sem ciclos.');
  }
  state.seen.add(value);
  let result;
  if (Array.isArray(value)) {
    if (value.length > 10_000) fail('INVALID_INPUT', 'action.args: lista excessiva.');
    result = Array.from(value, item => cloneJson(item, state, depth + 1));
  } else {
    object(value, 'action.args', Object.keys(value));
    result = {};
    for (const [key, item] of Object.entries(value)) {
      if (['__proto__', 'constructor', 'prototype'].includes(key)) {
        fail('INVALID_INPUT', 'action.args: chave reservada.');
      }
      result[key] = cloneJson(item, state, depth + 1);
    }
  }
  state.seen.delete(value);
  return result;
}

function normalizeAction(value) {
  object(value, 'action', ['type', 'args']);
  const type = text(value.type, 'action.type', 80);
  if (!/^[a-zA-Z][a-zA-Z0-9_.:-]*$/.test(type)) {
    fail('INVALID_INPUT', 'action.type: identificador de ação inválido.');
  }
  object(value.args, 'action.args', Object.keys(value.args ?? {}));
  const args = cloneJson(value.args);
  if (JSON.stringify(args).length > 32_768) fail('INVALID_INPUT', 'action.args: máximo 32768 caracteres JSON.');
  return { type, args };
}

function normalizeOptions(value) {
  if (!Array.isArray(value) || value.length < 2 || value.length > 20) {
    fail('INVALID_INPUT', 'options: lista com 2 a 20 itens.');
  }
  const ids = new Set();
  const labels = new Set();
  return value.map(option => {
    object(option, 'option', ['id', 'title', 'description', 'action']);
    const id = identifier(option.id, 'option.id');
    const title = text(option.title, 'option.title', 80).trim();
    const labelKey = title.replace(/\s+/g, ' ').normalize('NFKC').toLocaleLowerCase('pt-BR');
    if (ids.has(id) || labels.has(labelKey)) {
      fail('DUPLICATE_OPTION', 'Cada opção precisa de identificador e título distintos.');
    }
    ids.add(id);
    labels.add(labelKey);
    let description;
    if (option.description !== undefined) {
      if (typeof option.description !== 'string') fail('INVALID_INPUT', 'option.description: texto obrigatório.');
      description = option.description.trim() || undefined;
      if (description !== undefined) description = text(description, 'option.description', 200);
    }
    return { id, title, ...(description !== undefined ? { description } : {}), action: normalizeAction(option.action) };
  });
}

function replyId(menuId, optionId) {
  // The host adapter reads this JSON and supplies the validated event's IDs.
  return JSON.stringify({ menuId, optionId });
}

function nativePayload(id, body, options, format) {
  if (format === 'buttons') {
    return {
      documentWithCaptionMessage: {
        message: {
          messageContextInfo: { deviceListMetadata: {}, deviceListMetadataVersion: 2 },
          interactiveMessage: {
            header: { hasMediaAttachment: false },
            body: { text: body },
            nativeFlowMessage: {
              buttons: options.map(option => ({
                name: 'quick_reply',
                buttonParamsJson: JSON.stringify({ display_text: option.title, id: replyId(id, option.id) }),
              })),
              messageParamsJson: '',
            },
          },
        },
      },
    };
  }
  const count = Math.ceil(options.length / 10);
  return {
    listMessage: {
      title: '', description: body, buttonText: 'Ver opções', footerText: '', listType: 1,
      sections: Array.from({ length: count }, (_, index) => ({
        title: count > 1 ? `Opções (${index + 1}/${count})` : 'Opções',
        rows: options.slice(index * 10, (index + 1) * 10).map(option => ({
          rowId: replyId(id, option.id), title: option.title,
          ...(option.description !== undefined ? { description: option.description } : {}),
        })),
      })),
    },
  };
}

/**
 * Build a serializable native payload; this function does not send a message.
 * scope is supplied by the authenticated host, never inferred from menu text.
 * action.type is validated syntactically; the host must apply its action registry.
 * The returned options/actions are server metadata and are absent from payload.
 */
export function buildMenu(input) {
  object(input, 'menu input', ['id', 'scope', 'body', 'options', 'format']);
  const id = identifier(input.id, 'id');
  const scope = normalizeScope(input.scope);
  const body = text(input.body, 'body', 1024);
  const options = normalizeOptions(input.options);
  const requested = input.format === undefined ? 'auto' : input.format;
  if (!FORMATS.includes(requested)) fail('UNSUPPORTED_FORMAT', 'Use auto, buttons ou list.');
  const compact = options.length <= 3
    && options.every(option => option.title.length <= 20 && option.description === undefined);
  const format = requested === 'auto' ? (compact ? 'buttons' : 'list') : requested;
  if (format === 'buttons'
      && (options.length > 5 || options.some(option => option.title.length > 40 || option.description !== undefined))) {
    fail('UNSUPPORTED_FORMAT', 'Botões aceitam até 5 opções, títulos até 40 caracteres e nenhuma descrição; use list.');
  }
  return { id, scope, format, body, options, payload: nativePayload(id, body, options, format) };
}

/**
 * menu MUST be recovered from the host's trusted menu/ledger record. Never use a
 * menu or action returned by a client callback. Structural checks are not a
 * signature and cannot authenticate an attacker who replaces an entire menu.
 * The host already validated the native event and supplies its account/actor.
 * Expiration, action authorization, atomic claims and replay handling belong to
 * the host workflow. This pure parser neither records nor dispatches an effect.
 */
export function parseSelection(input) {
  object(input, 'selection input', ['menu', 'selection', 'scope']);
  const scope = normalizeScope(input.scope);
  const menu = object(input.menu, 'menu', ['id', 'scope', 'format', 'body', 'options', 'payload']);
  if (!['buttons', 'list'].includes(menu.format)) fail('UNSUPPORTED_FORMAT', 'Menu persistido precisa de formato nativo resolvido.');
  const canonical = buildMenu({ id: menu.id, scope: menu.scope, body: menu.body, options: menu.options, format: menu.format });
  if (!isDeepStrictEqual(menu, canonical)) fail('INVALID_MENU', 'Menu persistido inconsistente.');
  if (SCOPE_KEYS.some(key => menu.scope[key] !== scope[key])) {
    fail('SCOPE_MISMATCH', 'A escolha não pertence ao escopo autenticado.');
  }
  const selection = object(input.selection, 'selection', ['menuId', 'optionId', 'accountId', 'actorId']);
  for (const key of ['menuId', 'optionId', 'accountId', 'actorId']) identifier(selection[key], `selection.${key}`);
  if (selection.menuId !== menu.id) fail('WRONG_MENU', 'A escolha pertence a outro menu.');
  if (selection.accountId !== scope.accountId || selection.actorId !== scope.actorId) {
    fail('SCOPE_MISMATCH', 'Conta ou autor diferentes do evento autenticado.');
  }
  const option = canonical.options.find(item => item.id === selection.optionId);
  if (!option) fail('UNKNOWN_OPTION', 'Opção não encontrada neste menu.');
  return { menuId: menu.id, optionId: option.id, action: option.action };
}
