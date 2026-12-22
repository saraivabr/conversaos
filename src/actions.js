/**
 * Ações duráveis, autorizadas pelo host. Aqui não há transporte, planejador nem credencial.
 *
 * Regra central: uma ação só chega a "confirmed" com comprovante. Um despacho de
 * resultado incerto vira "unknown" e nunca é repetido sozinho.
 */
import { createHash, randomUUID } from 'node:crypto';
import { chmodSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export const DISPATCH_LEASE_MS = 5 * 60 * 1000;
const RESULT_STATES = new Set(['confirmed', 'accepted', 'failed', 'unknown']);
const SCOPE_FIELDS = ['tenantId', 'profileId', 'accountId', 'actorId'];

export class ActionError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'ActionError';
    this.code = code;
    this.details = details;
  }
}

function fail(code, message, details) {
  throw new ActionError(code, message, details);
}

function identifier(value, name, maxLength = 256) {
  if (typeof value !== 'string' || !value || value.trim() !== value ||
      value.length > maxLength || value.includes('\0')) {
    fail('INVALID_ARGUMENT', `${name} must be a nonempty, bounded string without surrounding whitespace.`);
  }
  return value;
}

function plainObject(value) {
  return value !== null && typeof value === 'object' &&
    (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
}

// JSON-only canonical encoding: key order is irrelevant, array order is material.
// Accessors and custom prototypes are rejected rather than executed/serialized.
function canonicalJson(value, ancestors = new Set()) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return JSON.stringify(value);
  if (typeof value === 'number' && Number.isFinite(value)) return JSON.stringify(value);
  if (typeof value !== 'object' || ancestors.has(value)) {
    fail('INVALID_ARGUMENT', 'Values must be finite, acyclic JSON data.');
  }
  if (!Array.isArray(value) && !plainObject(value)) {
    fail('INVALID_ARGUMENT', 'Values must contain only arrays and plain JSON objects.');
  }
  if (Object.getOwnPropertySymbols(value).length) fail('INVALID_ARGUMENT', 'JSON data cannot contain symbol keys.');
  ancestors.add(value);
  try {
    if (Array.isArray(value)) {
      const entries = [];
      for (let index = 0; index < value.length; index += 1) {
        const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
        if (!descriptor || !('value' in descriptor)) fail('INVALID_ARGUMENT', 'JSON arrays cannot contain holes or accessors.');
        entries.push(canonicalJson(descriptor.value, ancestors));
      }
      if (Object.keys(value).some(key => !/^(0|[1-9][0-9]*)$/.test(key) || Number(key) >= value.length)) {
        fail('INVALID_ARGUMENT', 'JSON arrays cannot contain additional properties.');
      }
      return `[${entries.join(',')}]`;
    }
    const entries = Object.keys(value).sort().map(key => {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (!descriptor || !('value' in descriptor)) fail('INVALID_ARGUMENT', 'JSON data cannot contain accessors.');
      return `${JSON.stringify(key)}:${canonicalJson(descriptor.value, ancestors)}`;
    });
    return `{${entries.join(',')}}`;
  } finally {
    ancestors.delete(value);
  }
}

function scopeOf(input) {
  if (!plainObject(input)) fail('INVALID_SCOPE', 'A trusted host scope is required.');
  const scope = {};
  for (const field of SCOPE_FIELDS) {
    try {
      const descriptor = Object.getOwnPropertyDescriptor(input, field);
      scope[field] = identifier(descriptor && 'value' in descriptor ? descriptor.value : undefined, `scope.${field}`);
    } catch (error) {
      if (error instanceof ActionError) fail('INVALID_SCOPE', 'All four trusted host scope identifiers are required.');
      throw error;
    }
  }
  return scope;
}

const hash = value => createHash('sha256').update(canonicalJson(value)).digest('hex');

function freezeDeep(value) {
  if (value && typeof value === 'object') {
    for (const nested of Object.values(value)) freezeDeep(nested);
    Object.freeze(value);
  }
  return value;
}

function publicAction(row) {
  return {
    id: row.id,
    actionId: row.id,
    scope: JSON.parse(row.scope_key),
    taskId: row.task_id,
    stepId: row.step_id,
    type: row.type,
    args: JSON.parse(row.args_json),
    idempotencyKey: row.idempotency_key,
    requestHash: row.request_hash,
    status: row.status,
    revision: row.revision,
    receipt: row.receipt_json === null ? null : JSON.parse(row.receipt_json),
    error: row.error_json === null ? null : JSON.parse(row.error_json),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    leaseExpiresAt: row.lease_expires_at,
  };
}

function uncertain(code, message) {
  return { status: 'unknown', receiptJson: null, errorJson: canonicalJson({ code, message }) };
}

function adapterResult(result, action) {
  try {
    if (!plainObject(result) || !RESULT_STATES.has(result.status)) {
      return uncertain('INVALID_ADAPTER_RESULT', 'Adapter did not return a supported result status.');
    }
    let receiptJson = null;
    if (result.receipt !== undefined && result.receipt !== null) {
      if (!plainObject(result.receipt) || Object.keys(result.receipt).length === 0) {
        return uncertain('INVALID_RECEIPT', 'Receipt must be a nonempty JSON object.');
      }
      receiptJson = canonicalJson(result.receipt);
      const receipt = JSON.parse(receiptJson);
      const mismatchedScope = Object.hasOwn(receipt, 'scope') &&
        canonicalJson(scopeOf(receipt.scope)) !== canonicalJson(action.scope);
      const mismatchedIdentity = SCOPE_FIELDS.some(field =>
        Object.hasOwn(receipt, field) && receipt[field] !== action.scope[field]);
      if (mismatchedScope || mismatchedIdentity ||
          (Object.hasOwn(receipt, 'actionId') && receipt.actionId !== action.id) ||
          (Object.hasOwn(receipt, 'idempotencyKey') && receipt.idempotencyKey !== action.idempotencyKey) ||
          (Object.hasOwn(receipt, 'requestHash') && receipt.requestHash !== action.requestHash)) {
        return uncertain('RECEIPT_SCOPE_MISMATCH', 'Receipt identity does not match the dispatched action.');
      }
    }
    if (result.status === 'confirmed' && receiptJson === null) {
      return uncertain('RECEIPT_REQUIRED', 'Confirmation requires a nonempty JSON object receipt.');
    }
    if (result.status === 'confirmed' && result.error != null) {
      return uncertain('INVALID_ADAPTER_RESULT', 'A confirmed result cannot also report an error.');
    }
    let errorJson = null;
    if (result.error != null) {
      errorJson = canonicalJson(result.error instanceof Error
        ? { message: String(result.error.message).slice(0, 1000) }
        : result.error);
    } else if (result.status === 'failed' || result.status === 'unknown') {
      errorJson = canonicalJson({
        code: result.status === 'failed' ? 'ADAPTER_FAILED' : 'ADAPTER_UNCERTAIN',
        message: `Adapter reported ${result.status}.`,
      });
    }
    return { status: result.status, receiptJson, errorJson };
  } catch {
    return uncertain('INVALID_ADAPTER_RESULT', 'Adapter result was not valid JSON data.');
  }
}

/**
 * Scope is supplied by the trusted host, never by model/tool arguments. This core
 * enforces exact scope equality; authentication and adapter receipt semantics are
 * host responsibilities. clock is a function returning epoch milliseconds/Date.
 *
 * prepare/status/cancel/close are synchronous. execute/reconcile are asynchronous.
 * expectedRevision is a mandatory compare-and-swap guard on every mutation.
 */
export class ActionService {
  #db;
  #adapters;
  #clock;
  #closed = false;
  #pending = new Map();

  constructor({ databasePath, adapters = {}, clock = Date.now } = {}) {
    identifier(databasePath, 'databasePath', 4096);
    if (typeof clock !== 'function') fail('INVALID_ARGUMENT', 'clock must be a function.');
    this.#clock = clock;
    this.#now();
    const entries = adapters instanceof Map ? [...adapters] : plainObject(adapters) ? Object.entries(adapters) : null;
    if (!entries) fail('INVALID_ARGUMENT', 'adapters must be an object or Map.');
    this.#adapters = new Map();
    for (const [type, adapter] of entries) {
      identifier(type, 'adapter type');
      if (!adapter || typeof adapter.execute !== 'function' ||
          (adapter.reconcile !== undefined && typeof adapter.reconcile !== 'function')) {
        fail('INVALID_ARGUMENT', 'Each adapter needs execute and may provide reconcile.');
      }
      this.#adapters.set(type, adapter);
    }
    const filename = databasePath === ':memory:' ? databasePath : resolve(databasePath);
    if (filename !== ':memory:') mkdirSync(dirname(filename), { recursive: true, mode: 0o700 });
    this.#db = new DatabaseSync(filename);
    try {
      if (filename !== ':memory:') chmodSync(filename, 0o600);
      this.#db.exec(`
        PRAGMA busy_timeout = 5000;
        PRAGMA journal_mode = WAL;
        PRAGMA synchronous = FULL;
        CREATE TABLE IF NOT EXISTS conversaos_actions_v1 (
          id TEXT PRIMARY KEY,
          scope_key TEXT NOT NULL,
          task_id TEXT NOT NULL,
          step_id TEXT NOT NULL,
          type TEXT NOT NULL,
          args_json TEXT NOT NULL,
          idempotency_key TEXT NOT NULL,
          request_hash TEXT NOT NULL,
          status TEXT NOT NULL CHECK (status IN ('ready','dispatching','accepted','confirmed','failed','unknown','cancelled')),
          revision INTEGER NOT NULL CHECK (revision >= 1),
          receipt_json TEXT,
          error_json TEXT,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL,
          operation_token TEXT,
          operation_kind TEXT CHECK (operation_kind IN ('execute','reconcile')),
          lease_expires_at INTEGER,
          UNIQUE(scope_key, idempotency_key),
          CHECK (status <> 'confirmed' OR receipt_json IS NOT NULL),
          CHECK ((operation_token IS NULL AND operation_kind IS NULL AND lease_expires_at IS NULL)
              OR (operation_token IS NOT NULL AND operation_kind IS NOT NULL AND lease_expires_at IS NOT NULL))
        );
      `);
    } catch (error) {
      this.#db.close();
      throw error;
    }
  }

  prepare({ scope: inputScope, taskId, stepId, type, args, idempotencyKey } = {}) {
    this.#assertOpen();
    const scope = scopeOf(inputScope);
    identifier(taskId, 'taskId');
    identifier(stepId, 'stepId');
    identifier(type, 'type');
    if (!this.#adapters.has(type)) fail('ADAPTER_UNAVAILABLE', 'No adapter is registered for this action type.');
    const argsJson = canonicalJson(args);
    const requestHash = hash({ scope, taskId, stepId, type, args: JSON.parse(argsJson) });
    if (idempotencyKey !== undefined) identifier(idempotencyKey, 'idempotencyKey', 1024);
    // Even a custom caller key is namespaced by the full scope before leaving the host.
    const key = `action_${hash(idempotencyKey === undefined
      ? { kind: 'task-step', scope, taskId, stepId }
      : { kind: 'caller-key', scope, key: idempotencyKey })}`;
    const scopeKey = canonicalJson(scope);
    return this.#transaction(() => {
      const existing = this.#db.prepare('SELECT * FROM conversaos_actions_v1 WHERE scope_key = ? AND idempotency_key = ?').get(scopeKey, key);
      if (existing) {
        if (existing.request_hash !== requestHash) {
          fail('IDEMPOTENCY_CONFLICT', 'The idempotency key is already bound to a different request.');
        }
        return publicAction(this.#recoverExpired(existing));
      }
      const now = this.#now();
      const id = randomUUID();
      this.#db.prepare(`INSERT INTO conversaos_actions_v1
        (id,scope_key,task_id,step_id,type,args_json,idempotency_key,request_hash,status,revision,created_at,updated_at)
        VALUES (?,?,?,?,?,?,?,?,'ready',1,?,?)`).run(id, scopeKey, taskId, stepId, type, argsJson, key, requestHash, now, now);
      return publicAction(this.#find(scopeKey, id));
    });
  }

  status({ scope: inputScope, actionId } = {}) {
    this.#assertOpen();
    const scopeKey = canonicalJson(scopeOf(inputScope));
    identifier(actionId, 'actionId');
    return this.#transaction(() => publicAction(this.#recoverExpired(this.#find(scopeKey, actionId))));
  }

  async execute(input = {}) {
    return this.#run('execute', input);
  }

  async reconcile(input = {}) {
    return this.#run('reconcile', input);
  }

  cancel({ scope: inputScope, actionId, expectedRevision } = {}) {
    this.#assertOpen();
    const scopeKey = canonicalJson(scopeOf(inputScope));
    identifier(actionId, 'actionId');
    this.#validateRevision(expectedRevision);
    this.#recoverBeforeMutation(scopeKey, actionId);
    return this.#transaction(() => {
      const row = this.#find(scopeKey, actionId);
      this.#checkRevision(row, expectedRevision);
      if (row.status === 'cancelled') return publicAction(row);
      if (row.status !== 'ready') fail('INVALID_STATE', 'Only a ready action can be cancelled.', { status: row.status });
      return publicAction(this.#update(row, { status: 'cancelled' }));
    });
  }

  close() {
    if (this.#closed) return;
    // A clean host shutdown is also an uncertainty boundary if an effect is in flight.
    this.#transaction(() => {
      for (const operation of this.#pending.values()) {
        let row = this.#find(operation.scopeKey, operation.actionId);
        if (row.operation_token === operation.token) {
          row = this.#update(row, {
            status: 'unknown',
            errorJson: canonicalJson({ code: 'SERVICE_CLOSED', message: 'Host closed while an adapter operation was in flight.' }),
            token: null, kind: null, leaseExpiresAt: null,
          });
        }
        operation.closedAction = publicAction(row);
      }
    });
    this.#db.close();
    this.#closed = true;
  }

  async #run(kind, { scope: inputScope, actionId, expectedRevision } = {}) {
    this.#assertOpen();
    const scopeKey = canonicalJson(scopeOf(inputScope));
    identifier(actionId, 'actionId');
    this.#validateRevision(expectedRevision);
    this.#recoverBeforeMutation(scopeKey, actionId);
    const claim = this.#transaction(() => {
      const row = this.#find(scopeKey, actionId);
      this.#checkRevision(row, expectedRevision);
      if (kind === 'execute' && row.status !== 'ready') return { action: publicAction(row) };
      if (kind === 'reconcile') {
        if (['confirmed', 'failed', 'cancelled'].includes(row.status) || row.operation_token) return { action: publicAction(row) };
        if (!['accepted', 'unknown'].includes(row.status)) fail('INVALID_STATE', 'Only accepted or unknown actions can be reconciled.', { status: row.status });
      }
      const adapter = this.#adapters.get(row.type);
      if (!adapter || typeof adapter[kind] !== 'function') {
        fail(kind === 'reconcile' ? 'RECONCILE_UNAVAILABLE' : 'ADAPTER_UNAVAILABLE', `No ${kind} adapter is registered for this action type.`);
      }
      const token = randomUUID();
      const updated = this.#update(row, {
        status: kind === 'execute' ? 'dispatching' : row.status,
        token, kind, leaseExpiresAt: this.#now() + DISPATCH_LEASE_MS,
      });
      return { action: publicAction(updated), adapter, token };
    });
    if (!claim.token) return claim.action;
    const operation = { actionId, scopeKey, token: claim.token, closedAction: null };
    this.#pending.set(claim.token, operation);
    let result;
    try {
      const response = await claim.adapter[kind]({
        action: freezeDeep(claim.action),
        idempotencyKey: claim.action.idempotencyKey,
      });
      result = adapterResult(response, claim.action);
    } catch {
      // A thrown exception is not proof that no external side effect occurred.
      result = uncertain('ADAPTER_EXCEPTION', 'Adapter threw; the external outcome is uncertain.');
    }
    try {
      if (this.#closed) return operation.closedAction;
      return this.#transaction(() => {
        const row = this.#recoverExpired(this.#find(scopeKey, actionId));
        // A recovered/closed/otherwise advanced action cannot be overwritten by a late response.
        if (row.operation_token !== claim.token || row.revision !== claim.action.revision) return publicAction(row);
        return publicAction(this.#update(row, {
          status: result.status,
          receiptJson: result.receiptJson === null ? row.receipt_json : result.receiptJson,
          errorJson: result.errorJson,
          token: null, kind: null, leaseExpiresAt: null,
        }));
      });
    } finally {
      this.#pending.delete(claim.token);
    }
  }

  #assertOpen() {
    if (this.#closed) fail('SERVICE_CLOSED', 'ActionService is closed.');
  }

  #now() {
    const value = this.#clock();
    const now = value instanceof Date ? value.getTime() : value;
    if (!Number.isSafeInteger(now) || now < 0 || now > Number.MAX_SAFE_INTEGER - DISPATCH_LEASE_MS) {
      fail('INVALID_CLOCK', 'clock must return a valid nonnegative epoch millisecond value.');
    }
    return now;
  }

  #transaction(callback) {
    this.#assertOpen();
    this.#db.exec('BEGIN IMMEDIATE');
    try {
      const result = callback();
      this.#db.exec('COMMIT');
      return result;
    } catch (error) {
      this.#db.exec('ROLLBACK');
      throw error;
    }
  }

  #find(scopeKey, actionId) {
    const row = this.#db.prepare('SELECT * FROM conversaos_actions_v1 WHERE scope_key = ? AND id = ?').get(scopeKey, actionId);
    if (!row) fail('ACTION_NOT_FOUND', 'Action was not found in this scope.');
    return row;
  }

  #validateRevision(expectedRevision) {
    if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 1) fail('INVALID_ARGUMENT', 'expectedRevision must be a positive integer.');
  }

  #checkRevision(row, expectedRevision) {
    if (row.revision !== expectedRevision) fail('REVISION_CONFLICT', 'Action changed; read its current status before continuing.', { currentRevision: row.revision, status: row.status });
  }

  #recoverExpired(row) {
    if (row.operation_token && row.lease_expires_at <= this.#now()) {
      return this.#update(row, {
        status: 'unknown',
        errorJson: canonicalJson({
          code: row.operation_kind === 'execute' ? 'DISPATCH_LEASE_EXPIRED' : 'RECONCILE_LEASE_EXPIRED',
          message: 'Adapter lease expired; no automatic replay is permitted.',
        }),
        token: null, kind: null, leaseExpiresAt: null,
      });
    }
    return row;
  }

  #recoverBeforeMutation(scopeKey, actionId) {
    // Commit expiry independently: a subsequent stale CAS error must not roll
    // back the safety transition from an abandoned dispatch to unknown.
    this.#transaction(() => this.#recoverExpired(this.#find(scopeKey, actionId)));
  }

  #update(row, changes) {
    const value = (key, original) => Object.hasOwn(changes, key) ? changes[key] : original;
    const result = this.#db.prepare(`UPDATE conversaos_actions_v1 SET
      status=?, revision=revision+1, receipt_json=?, error_json=?, updated_at=?,
      operation_token=?, operation_kind=?, lease_expires_at=?
      WHERE id=? AND scope_key=? AND revision=?`).run(
      value('status', row.status), value('receiptJson', row.receipt_json), value('errorJson', row.error_json), this.#now(),
      value('token', row.operation_token), value('kind', row.operation_kind), value('leaseExpiresAt', row.lease_expires_at),
      row.id, row.scope_key, row.revision,
    );
    if (result.changes !== 1) fail('REVISION_CONFLICT', 'Action changed during the operation.');
    return this.#find(row.scope_key, row.id);
  }
}

export default ActionService;
