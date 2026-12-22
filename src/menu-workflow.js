import { randomUUID } from 'node:crypto';
import { chmodSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { buildMenu, parseSelection } from './menus.js';

const SCOPE_FIELDS = ['tenantId', 'profileId', 'accountId', 'actorId'];

export class MenuWorkflowError extends Error {
  constructor(code, message) { super(message); this.name = 'MenuWorkflowError'; this.code = code; }
}

function fail(code, message) { throw new MenuWorkflowError(code, message); }
function scopeKey(scope) {
  if (!scope || SCOPE_FIELDS.some(key => typeof scope[key] !== 'string' || !scope[key].trim())) {
    fail('INVALID_SCOPE', 'O host deve fornecer os quatro identificadores de escopo.');
  }
  return JSON.stringify(SCOPE_FIELDS.map(key => scope[key]));
}
function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
  return value;
}

/** Internal host API. scope must come from authentication, never a browser/model payload.
 * Selection events contain IDs only. The action is always loaded from the stored menu.
 * This module neither connects to WhatsApp nor authorizes external effects.
 */
export class MenuWorkflow {
  constructor({ databasePath, actions, allowedActionTypes, clock = Date.now }) {
    if (!actions || typeof actions.prepare !== 'function' || typeof actions.execute !== 'function') fail('INVALID_ACTIONS', 'ActionService obrigatório.');
    if (!Array.isArray(allowedActionTypes) || !allowedActionTypes.length || allowedActionTypes.some(type => typeof type !== 'string' || !type.trim())) {
      fail('INVALID_TYPES', 'O host precisa declarar uma lista de ações permitidas.');
    }
    this.allowed = new Set(allowedActionTypes);
    this.actions = actions;
    if (typeof clock !== 'function') fail('INVALID_CLOCK', 'clock deve ser uma função.');
    this.clock = clock;
    this.now();
    if (typeof databasePath !== 'string' || !databasePath.trim()) fail('INVALID_DATABASE', 'Caminho do banco local obrigatório.');
    const filename = databasePath === ':memory:' ? databasePath : resolve(databasePath);
    if (filename !== ':memory:') mkdirSync(dirname(filename), { recursive: true, mode: 0o700 });
    this.db = new DatabaseSync(filename);
    if (filename !== ':memory:') chmodSync(filename, 0o600);
    this.db.exec(`PRAGMA busy_timeout=5000; PRAGMA synchronous=FULL;
      CREATE TABLE IF NOT EXISTS workflow_menus (
        scope_key TEXT NOT NULL, id TEXT NOT NULL, task_id TEXT NOT NULL, conversation_id TEXT NOT NULL,
        menu_json TEXT NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL,
        selected_option TEXT, PRIMARY KEY (scope_key, id)
      );`);
  }

  create({ scope, taskId, conversationId, id = randomUUID(), body, options, format = 'auto', ttlMs = 900_000 }) {
    const key = scopeKey(scope);
    if (typeof taskId !== 'string' || !taskId.trim() || taskId.length > 200) fail('INVALID_TASK', 'taskId obrigatório, fornecido pelo host.');
    if (typeof conversationId !== 'string' || !conversationId.trim() || conversationId.length > 200) fail('INVALID_CONVERSATION', 'conversationId obrigatório, fornecido pelo host.');
    if (!Number.isSafeInteger(ttlMs) || ttlMs < 1 || ttlMs > 86_400_000) fail('INVALID_TTL', 'Validade entre 1 ms e 24 horas.');
    const menu = buildMenu({ id, scope, body, options, format });
    if (menu.options.some(option => !this.allowed.has(option.action.type))) fail('ACTION_NOT_ALLOWED', 'Menu contém uma ação não permitida pelo host.');
    const json = JSON.stringify(canonical(menu));
    const now = this.now();
    const insert = this.db.prepare(`INSERT INTO workflow_menus
      (scope_key,id,task_id,conversation_id,menu_json,created_at,expires_at) VALUES (?,?,?,?,?,?,?) ON CONFLICT DO NOTHING`);
    insert.run(key, menu.id, taskId, conversationId, json, now, now + ttlMs);
    const row = this.db.prepare('SELECT * FROM workflow_menus WHERE scope_key=? AND id=?').get(key, menu.id);
    if (row.task_id !== taskId || row.conversation_id !== conversationId || row.menu_json !== json) fail('MENU_CONFLICT', 'Este identificador já pertence a outro menu.');
    return { menu: JSON.parse(row.menu_json), expiresAt: row.expires_at };
  }

  async choose({ scope, conversationId, selection }) {
    const key = scopeKey(scope);
    let row;
    let chosen;
    this.db.exec('BEGIN IMMEDIATE');
    try {
      row = this.db.prepare('SELECT * FROM workflow_menus WHERE scope_key=? AND id=?').get(key, selection?.menuId ?? '');
      if (!row) fail('MENU_NOT_FOUND', 'Menu não encontrado neste escopo.');
      if (row.conversation_id !== conversationId) fail('CONVERSATION_MISMATCH', 'A escolha veio de outra conversa.');
      chosen = parseSelection({ menu: JSON.parse(row.menu_json), selection, scope });
      if (!this.allowed.has(chosen.action.type)) fail('ACTION_NOT_ALLOWED', 'Ação não permitida pelo host atual.');
      if (row.selected_option && row.selected_option !== chosen.optionId) fail('MENU_ALREADY_SELECTED', 'Este menu já teve outra opção escolhida.');
      // TTL limits making a new choice, not recovering a choice already accepted.
      // A crash after COMMIT but before prepare must not silently lose the task.
      if (!row.selected_option && row.expires_at <= this.now()) fail('MENU_EXPIRED', 'Este menu expirou.');
      this.db.prepare('UPDATE workflow_menus SET selected_option=? WHERE scope_key=? AND id=?').run(chosen.optionId, key, row.id);
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
    // A crash between the claim and prepare is safe: the same choice can resume.
    // A stable task/step makes concurrent or repeated callbacks share one action.
    const action = this.actions.prepare({ scope, taskId: row.task_id, stepId: `menu:${row.id}`, type: chosen.action.type, args: chosen.action.args });
    try {
      return await this.actions.execute({ scope, actionId: action.id, expectedRevision: action.revision });
    } catch (error) {
      // Another callback may have claimed this exact action after prepare.
      // Read its current state; do not retry the side effect.
      if (error.code === 'REVISION_CONFLICT') return this.actions.status({ scope, actionId: action.id });
      throw error;
    }
  }

  close() { this.db.close(); }

  now() {
    const now = this.clock();
    if (!Number.isSafeInteger(now) || now < 0 || now > Number.MAX_SAFE_INTEGER - 86_400_000) fail('INVALID_CLOCK', 'clock deve retornar milissegundos válidos.');
    return now;
  }
}
