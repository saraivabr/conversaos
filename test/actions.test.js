import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import test from 'node:test';
import { ActionService, ActionError, DISPATCH_LEASE_MS } from '../src/actions.js';

const scope = Object.freeze({
  tenantId: 'synthetic-tenant-a', profileId: 'personal', accountId: 'synthetic-account-a', actorId: 'synthetic-owner-a',
});
const request = (overrides = {}) => ({ scope, taskId: 'task-a', stepId: 'step-a', type: 'fixture', args: { text: 'synthetic' }, ...overrides });
const inputFor = action => ({ scope: action.scope, actionId: action.id, expectedRevision: action.revision });
const codeIs = code => error => error instanceof ActionError && error.code === code;
const moduleUrl = new URL('../src/actions.js', import.meta.url).href;

function childMessage(child, predicate) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => done(new Error('Synthetic subprocess response timed out.')), 8000);
    const onMessage = message => { if (predicate(message)) done(null, message); };
    const onError = error => done(error);
    const onExit = code => done(new Error(`Synthetic subprocess exited before response (${code}).`));
    function done(error, message) {
      clearTimeout(timeout);
      child.off('message', onMessage);
      child.off('error', onError);
      child.off('exit', onExit);
      if (error) reject(error); else resolve(message);
    }
    child.on('message', onMessage);
    child.once('error', onError);
    child.once('exit', onExit);
  });
}

function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}

function fixture(t, adapter = { execute: async () => ({ status: 'confirmed', receipt: { fixtureId: 'synthetic-1' } }) }) {
  const directory = mkdtempSync(join(tmpdir(), 'conversaos-actions-synthetic-'));
  const databasePath = join(directory, 'ledger.sqlite');
  const instances = [];
  const open = (options = {}) => {
    const service = new ActionService({ databasePath, adapters: { fixture: adapter }, ...options });
    instances.push(service);
    return service;
  };
  t.after(() => {
    for (const instance of instances) instance.close();
    rmSync(directory, { recursive: true, force: true });
  });
  return { directory, databasePath, open };
}

test('prepare canonicalizes requests, binds task/step keys and survives reload without executing', t => {
  let effects = 0;
  const f = fixture(t, { execute: async () => { effects += 1; return { status: 'unknown' }; } });
  const service = f.open();
  const first = service.prepare(request({ args: { z: [1, { b: false, a: null }], a: 'value' } }));
  const second = service.prepare(request({ args: { a: 'value', z: [1, { a: null, b: false }] } }));
  assert.equal(first.id, second.id);
  assert.equal(first.id, first.actionId);
  assert.equal(first.requestHash, second.requestHash);
  assert.equal(first.revision, 1);
  assert.equal(first.status, 'ready');
  first.args.z.push('host-side-mutation');
  assert.equal(service.status(inputFor(first)).args.z.length, 2);
  assert.throws(() => service.prepare(request({ args: { z: [2], a: 'value' } })), codeIs('IDEMPOTENCY_CONFLICT'));
  service.close();
  const reloaded = f.open();
  assert.equal(reloaded.prepare(request({ args: { a: 'value', z: [1, { b: false, a: null }] } })).id, first.id);
  assert.equal(effects, 0, 'construction and reload never dispatch');
  assert.equal(statSync(f.databasePath).mode & 0o777, 0o600);
});

test('caller keys bind the entire request and are namespaced across the full scope', t => {
  const service = fixture(t).open();
  const first = service.prepare(request({ idempotencyKey: 'same-caller-key' }));
  const same = service.prepare(request({ idempotencyKey: 'same-caller-key' }));
  assert.equal(first.id, same.id);
  for (const change of [
    { args: { text: 'different' } }, { taskId: 'other-task' }, { stepId: 'other-step' },
  ]) {
    assert.throws(() => service.prepare(request({ idempotencyKey: 'same-caller-key', ...change })), codeIs('IDEMPOTENCY_CONFLICT'));
  }
  for (const field of Object.keys(scope)) {
    const action = service.prepare(request({ scope: { ...scope, [field]: `other-${field}` }, idempotencyKey: 'same-caller-key' }));
    assert.notEqual(action.id, first.id);
    assert.notEqual(action.idempotencyKey, first.idempotencyKey);
  }
});

test('only one competing service can dispatch; duplicates and stale revisions cannot repeat the effect', async t => {
  const started = deferred();
  const finish = deferred();
  let effects = 0;
  let readbacks = 0;
  const f = fixture(t, {
    execute: async ({ action, idempotencyKey }) => {
      effects += 1;
      assert.equal(action.status, 'dispatching');
      assert.equal(idempotencyKey, action.idempotencyKey);
      assert.ok(Object.isFrozen(action.args));
      assert.throws(() => { action.args.text = 'changed'; }, TypeError);
      started.resolve();
      await finish.promise;
      return { status: 'confirmed', receipt: { actionId: action.id, scope: action.scope, fixtureId: 'effect-1' } };
    },
    reconcile: async () => { readbacks += 1; return { status: 'unknown' }; },
  });
  const a = f.open();
  const b = f.open();
  const ready = a.prepare(request());
  const executing = a.execute(inputFor(ready));
  await started.promise;
  await assert.rejects(b.execute(inputFor(ready)), codeIs('REVISION_CONFLICT'));
  const dispatching = b.status(inputFor(ready));
  assert.equal(dispatching.status, 'dispatching');
  assert.equal((await b.execute(inputFor(dispatching))).status, 'dispatching');
  assert.equal((await b.reconcile(inputFor(dispatching))).status, 'dispatching');
  assert.equal(effects, 1);
  assert.equal(readbacks, 0);
  finish.resolve();
  const confirmed = await executing;
  assert.equal(confirmed.status, 'confirmed');
  assert.equal(confirmed.revision, 3);
  assert.equal((await b.execute(inputFor(confirmed))).status, 'confirmed');
  assert.equal((await b.reconcile(inputFor(confirmed))).status, 'confirmed');
  assert.equal(effects, 1);
  assert.equal(readbacks, 0);
});

test('two independent processes racing the same revision produce exactly one synthetic effect', async t => {
  const f = fixture(t);
  const owner = f.open();
  const action = owner.prepare(request());
  owner.close();
  const effectPath = join(f.directory, 'concurrent-effects.jsonl');
  const workerSource = `
    import { appendFileSync } from 'node:fs';
    import { ActionService } from ${JSON.stringify(moduleUrl)};
    const [databasePath, effectPath] = process.argv.slice(1);
    const service = new ActionService({ databasePath, adapters: { fixture: {
      execute: async ({ action }) => {
        appendFileSync(effectPath, JSON.stringify({ actionId: action.id, key: action.idempotencyKey }) + '\\n', { mode: 0o600 });
        await new Promise(resolve => setTimeout(resolve, 30));
        return { status: 'confirmed', receipt: { fixtureId: 'synthetic-process-effect' } };
      }
    } } });
    process.on('message', async message => {
      try {
        const result = await service.execute(message);
        process.send({ kind: 'result', status: result.status });
      } catch (error) {
        process.send({ kind: 'result', error: error.code || error.message });
      } finally {
        service.close();
        process.disconnect();
      }
    });
    process.send({ kind: 'ready' });
  `;
  const children = [0, 1].map(() => spawn(process.execPath, ['--input-type=module', '--eval', workerSource, f.databasePath, effectPath], { stdio: ['ignore', 'ignore', 'ignore', 'ipc'] }));
  t.after(() => { for (const child of children) if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL'); });
  await Promise.all(children.map(child => childMessage(child, message => message.kind === 'ready')));
  const resultsPending = children.map(child => childMessage(child, message => message.kind === 'result'));
  for (const child of children) child.send(inputFor(action));
  const results = await Promise.all(resultsPending);
  assert.equal(results.filter(result => result.status === 'confirmed').length, 1);
  assert.equal(results.filter(result => result.error === 'REVISION_CONFLICT').length, 1);
  const effects = readFileSync(effectPath, 'utf8').trim().split('\n').map(line => JSON.parse(line));
  assert.equal(effects.length, 1);
  assert.equal(effects[0].actionId, action.id);
  const reloaded = f.open();
  assert.equal(reloaded.status(inputFor(action)).status, 'confirmed');
});

test('accepted is durable and is confirmed only by an explicit readback with a receipt', async t => {
  let effects = 0;
  let readbacks = 0;
  const f = fixture(t, {
    execute: async () => { effects += 1; return { status: 'accepted', receipt: { fixtureJobId: 'job-1' } }; },
    reconcile: async () => {
      readbacks += 1;
      return readbacks === 1 ? { status: 'confirmed' } : { status: 'confirmed', receipt: { fixtureJobId: 'job-1', verified: true } };
    },
  });
  const first = f.open();
  let current = await first.execute(inputFor(first.prepare(request())));
  assert.equal(current.status, 'accepted');
  first.close();
  const reloaded = f.open();
  assert.equal(effects, 1);
  current = reloaded.status(inputFor(current));
  assert.equal((await reloaded.execute(inputFor(current))).status, 'accepted');
  current = await reloaded.reconcile(inputFor(current));
  assert.equal(current.status, 'unknown');
  assert.equal(current.error.code, 'RECEIPT_REQUIRED');
  assert.equal(current.receipt.fixtureJobId, 'job-1');
  current = await reloaded.reconcile(inputFor(current));
  assert.equal(current.status, 'confirmed');
  assert.equal(current.receipt.verified, true);
  assert.equal(effects, 1);
  assert.equal(readbacks, 2);
});

test('adapter exceptions and invalid confirmations become unknown and never trigger implicit execution', async t => {
  const responses = [
    async () => { throw new Error('synthetic transport disconnected after dispatch'); },
    async () => ({ status: 'confirmed' }),
    async () => ({ status: 'confirmed', receipt: {} }),
    async () => ({ status: 'confirmed', receipt: [] }),
    async () => ({ status: 'confirmed', receipt: { fixtureId: undefined } }),
    async () => ({ status: 'confirmed', receipt: { fixtureId: 'x' }, error: 'contradiction' }),
    async () => ({ status: 'unsupported' }),
  ];
  for (let index = 0; index < responses.length; index += 1) {
    let effects = 0;
    const service = fixture(t, { execute: async (...args) => { effects += 1; return responses[index](...args); } }).open();
    const ready = service.prepare(request({ stepId: `step-${index}` }));
    const unknown = await service.execute(inputFor(ready));
    assert.equal(unknown.status, 'unknown');
    assert.ok(unknown.error.code);
    assert.equal((await service.execute(inputFor(unknown))).status, 'unknown');
    await assert.rejects(service.reconcile(inputFor(unknown)), codeIs('RECONCILE_UNAVAILABLE'));
    assert.equal(effects, 1);
  }
});

test('receipts that declare a different scope, account, action or request cannot confirm', async t => {
  const receipts = [
    action => ({ scope: { ...action.scope, tenantId: 'different-tenant' } }),
    () => ({ accountId: 'different-account' }),
    () => ({ profileId: 'different-profile' }),
    () => ({ actorId: 'different-actor' }),
    () => ({ actionId: 'different-action' }),
    () => ({ idempotencyKey: 'different-key' }),
    () => ({ requestHash: 'different-hash' }),
  ];
  for (const receipt of receipts) {
    const service = fixture(t, { execute: async ({ action }) => ({ status: 'confirmed', receipt: receipt(action) }) }).open();
    const result = await service.execute(inputFor(service.prepare(request())));
    assert.equal(result.status, 'unknown');
    assert.equal(result.error.code, 'RECEIPT_SCOPE_MISMATCH');
  }
});

test('every scope dimension is required and prevents status, execution, readback and cancellation access', async t => {
  let effects = 0;
  const service = fixture(t, { execute: async () => { effects += 1; return { status: 'unknown' }; } }).open();
  const action = service.prepare(request());
  for (const field of Object.keys(scope)) {
    const otherScope = { ...scope, [field]: `different-${field}` };
    assert.throws(() => service.status({ ...inputFor(action), scope: otherScope }), codeIs('ACTION_NOT_FOUND'));
    assert.throws(() => service.cancel({ ...inputFor(action), scope: otherScope }), codeIs('ACTION_NOT_FOUND'));
    await assert.rejects(service.execute({ ...inputFor(action), scope: otherScope }), codeIs('ACTION_NOT_FOUND'));
    await assert.rejects(service.reconcile({ ...inputFor(action), scope: otherScope }), codeIs('ACTION_NOT_FOUND'));
    const incomplete = { ...scope };
    delete incomplete[field];
    assert.throws(() => service.prepare(request({ scope: incomplete })), codeIs('INVALID_SCOPE'));
    assert.throws(() => service.status({ ...inputFor(action), scope: incomplete }), codeIs('INVALID_SCOPE'));
  }
  assert.throws(() => service.prepare(request({ scope: Object.create(scope) })), codeIs('INVALID_SCOPE'));
  assert.equal(service.status(inputFor(action)).status, 'ready');
  assert.equal(effects, 0);
});

test('failed and cancelled actions are terminal; cancellation uses CAS and never cancels a sent action', async t => {
  let effects = 0;
  const service = fixture(t, { execute: async () => { effects += 1; return { status: 'failed', error: { code: 'SYNTHETIC_REJECTED' } }; } }).open();
  const ready = service.prepare(request());
  const cancelled = service.cancel(inputFor(ready));
  assert.equal(cancelled.status, 'cancelled');
  assert.equal(service.cancel(inputFor(cancelled)).status, 'cancelled');
  assert.throws(() => service.cancel(inputFor(ready)), codeIs('REVISION_CONFLICT'));
  assert.equal((await service.execute(inputFor(cancelled))).status, 'cancelled');
  assert.equal(effects, 0);
  const failed = await service.execute(inputFor(service.prepare(request({ stepId: 'rejected-step' }))));
  assert.equal(failed.status, 'failed');
  assert.equal((await service.execute(inputFor(failed))).status, 'failed');
  assert.equal((await service.reconcile(inputFor(failed))).status, 'failed');
  assert.throws(() => service.cancel(inputFor(failed)), codeIs('INVALID_STATE'));
  await assert.rejects(service.reconcile(inputFor(service.prepare(request({ stepId: 'still-ready' })))), codeIs('INVALID_STATE'));
  assert.equal(effects, 1);
});

test('lease expiry commits unknown even if the caller has a stale revision, and fences a late response', async t => {
  let now = 1000;
  let effects = 0;
  const finish = deferred();
  const f = fixture(t, { execute: async () => { effects += 1; await finish.promise; return { status: 'confirmed', receipt: { fixtureId: 'late' } }; } });
  const service = f.open({ clock: () => now });
  const observer = f.open({ clock: () => now });
  const ready = service.prepare(request());
  const pending = service.execute(inputFor(ready));
  const dispatching = observer.status(inputFor(ready));
  now += DISPATCH_LEASE_MS;
  await assert.rejects(observer.execute(inputFor(dispatching)), codeIs('REVISION_CONFLICT'));
  const unknown = observer.status(inputFor(ready));
  assert.equal(unknown.status, 'unknown');
  assert.equal(unknown.error.code, 'DISPATCH_LEASE_EXPIRED');
  assert.equal(unknown.revision, dispatching.revision + 1);
  assert.equal((await observer.execute(inputFor(unknown))).status, 'unknown');
  finish.resolve();
  assert.equal((await pending).status, 'unknown', 'late confirmation cannot overwrite recovery');
  assert.equal(effects, 1);
});

test('clean close with an in-flight effect persists unknown and fences completion after reopening', async t => {
  const finish = deferred();
  let effects = 0;
  const f = fixture(t, { execute: async () => { effects += 1; await finish.promise; return { status: 'confirmed', receipt: { fixtureId: 'late' } }; } });
  const service = f.open();
  const ready = service.prepare(request());
  const pending = service.execute(inputFor(ready));
  service.close();
  const reopened = f.open();
  const unknown = reopened.status(inputFor(ready));
  assert.equal(unknown.status, 'unknown');
  assert.equal(unknown.error.code, 'SERVICE_CLOSED');
  finish.resolve();
  assert.equal((await pending).status, 'unknown');
  assert.equal((await reopened.execute(inputFor(unknown))).status, 'unknown');
  assert.equal(effects, 1);
  assert.throws(() => service.status(inputFor(ready)), codeIs('SERVICE_CLOSED'));
});

test('reconciliation is itself single-owner, expires safely and never calls execute', async t => {
  let now = 1000;
  let effects = 0;
  let readbacks = 0;
  const finish = deferred();
  const f = fixture(t, {
    execute: async () => { effects += 1; return { status: 'unknown' }; },
    reconcile: async () => { readbacks += 1; await finish.promise; return { status: 'confirmed', receipt: { fixtureId: 'readback' } }; },
  });
  const a = f.open({ clock: () => now });
  const b = f.open({ clock: () => now });
  const unknown = await a.execute(inputFor(a.prepare(request())));
  const pending = a.reconcile(inputFor(unknown));
  await assert.rejects(b.reconcile(inputFor(unknown)), codeIs('REVISION_CONFLICT'));
  const reconciling = b.status(inputFor(unknown));
  assert.equal((await b.reconcile(inputFor(reconciling))).revision, reconciling.revision);
  assert.equal((await b.execute(inputFor(reconciling))).status, 'unknown');
  now += DISPATCH_LEASE_MS + 1;
  const expired = b.status(inputFor(unknown));
  assert.equal(expired.error.code, 'RECONCILE_LEASE_EXPIRED');
  finish.resolve();
  assert.equal((await pending).status, 'unknown');
  assert.equal(effects, 1);
  assert.equal(readbacks, 1);
});

test('a real process death after a synthetic external effect recovers unknown and readback, without replay', async t => {
  let replayEffects = 0;
  let readbacks = 0;
  const f = fixture(t, {
    execute: async () => { replayEffects += 1; return { status: 'unknown' }; },
    reconcile: async ({ action }) => {
      readbacks += 1;
      const marker = JSON.parse(readFileSync(join(f.directory, 'synthetic-effect.json'), 'utf8'));
      assert.equal(marker.idempotencyKey, action.idempotencyKey);
      return { status: 'confirmed', receipt: { fixtureId: marker.fixtureId, actionId: action.id } };
    },
  });
  const workerSource = `
    import { writeFileSync } from 'node:fs';
    import { ActionService } from ${JSON.stringify(moduleUrl)};
    const [databasePath, effectPath] = process.argv.slice(1);
    const scope = ${JSON.stringify(scope)};
    const service = new ActionService({ databasePath, adapters: { fixture: {
      execute: async ({ action, idempotencyKey }) => {
        writeFileSync(effectPath, JSON.stringify({ fixtureId: 'synthetic-external-effect', idempotencyKey }), { flag: 'wx', mode: 0o600 });
        process.stdout.write(JSON.stringify(action) + '\\n');
        setInterval(() => {}, 1000);
        await new Promise(() => {});
      }
    } } });
    const action = service.prepare({ scope, taskId: 'crash-task', stepId: 'crash-step', type: 'fixture', args: { synthetic: true } });
    await service.execute({ scope, actionId: action.id, expectedRevision: action.revision });
  `;
  const child = spawn(process.execPath, ['--input-type=module', '--eval', workerSource, f.databasePath, join(f.directory, 'synthetic-effect.json')], { stdio: ['ignore', 'pipe', 'pipe'] });
  t.after(() => { if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL'); });
  let stderr = '';
  child.stderr.on('data', chunk => { stderr += chunk; });
  const dispatched = await new Promise((resolve, reject) => {
    let output = '';
    const timeout = setTimeout(() => reject(new Error(`Synthetic crash worker timed out: ${stderr}`)), 8000);
    child.stdout.on('data', chunk => {
      output += chunk;
      if (output.includes('\n')) {
        clearTimeout(timeout);
        try { resolve(JSON.parse(output.split('\n')[0])); } catch (error) { reject(error); }
      }
    });
    child.once('error', error => { clearTimeout(timeout); reject(error); });
    child.once('exit', code => { clearTimeout(timeout); reject(new Error(`Worker exited early (${code}): ${stderr}`)); });
  });
  const exited = once(child, 'exit');
  child.kill('SIGKILL');
  await exited;
  const beforeExpiry = f.open({ clock: () => dispatched.leaseExpiresAt - 1 });
  const pending = beforeExpiry.status({ scope, actionId: dispatched.id });
  assert.equal(pending.status, 'dispatching');
  assert.equal((await beforeExpiry.execute(inputFor(pending))).status, 'dispatching');
  assert.equal(replayEffects, 0, 'restart before lease expiry never reclaims dispatch');
  beforeExpiry.close();
  const service = f.open({ clock: () => dispatched.leaseExpiresAt + 1 });
  let action = service.status({ scope, actionId: dispatched.id });
  assert.equal(action.status, 'unknown');
  assert.equal(action.error.code, 'DISPATCH_LEASE_EXPIRED');
  assert.equal(replayEffects, 0);
  assert.equal((await service.execute(inputFor(action))).status, 'unknown');
  action = await service.reconcile(inputFor(action));
  assert.equal(action.status, 'confirmed');
  assert.equal(action.receipt.fixtureId, 'synthetic-external-effect');
  assert.equal(replayEffects, 0);
  assert.equal(readbacks, 1);
});

test('invalid data and missing CAS are rejected before dispatch', async t => {
  let effects = 0;
  const service = fixture(t, { execute: async () => { effects += 1; return { status: 'unknown' }; } }).open();
  const circular = {}; circular.self = circular;
  const accessor = {};
  Object.defineProperty(accessor, 'value', { enumerable: true, get: () => { throw new Error('must not run'); } });
  const invalidArgs = [undefined, { value: undefined }, { value: NaN }, { value: Infinity }, { value: 1n }, { value: () => 1 }, circular, accessor, new Date(), [, 1]];
  for (const args of invalidArgs) assert.throws(() => service.prepare(request({ args })), codeIs('INVALID_ARGUMENT'));
  assert.throws(() => service.prepare(request({ type: 'unregistered' })), codeIs('ADAPTER_UNAVAILABLE'));
  const action = service.prepare(request());
  for (const revision of [undefined, null, 0, -1, 1.5, '1', Number.MAX_SAFE_INTEGER + 1]) {
    await assert.rejects(service.execute({ ...inputFor(action), expectedRevision: revision }), codeIs('INVALID_ARGUMENT'));
    assert.throws(() => service.cancel({ ...inputFor(action), expectedRevision: revision }), codeIs('INVALID_ARGUMENT'));
  }
  assert.equal(effects, 0);
});
