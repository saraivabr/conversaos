import test from 'node:test';
import assert from 'node:assert/strict';
import { buildMenu, parseSelection, MenuError } from '../src/menus.js';

const scope = { tenantId: 'tenant-test', profileId: 'profile-test', accountId: 'account-test', actorId: 'actor-test' };
const options = (count = 2) => Array.from({ length: count }, (_, index) => ({
  id: `option-${index}`, title: `Ação ${index + 1}`,
  action: { type: 'artifact.summary', args: { index, topic: 'synthetic', nested: { items: ['a', 'b'] } } },
}));
const input = (patch = {}) => ({ id: 'menu-test', scope, body: 'Qual próximo passo?', options: options(), ...patch });
const build = patch => buildMenu(input(patch));
const selection = (menu, patch = {}) => ({
  menuId: menu.id, optionId: menu.options[0].id,
  accountId: scope.accountId, actorId: scope.actorId, ...patch,
});
const parse = (menu, patch = {}, trustedScope = scope) => parseSelection({ menu, selection: selection(menu, patch), scope: trustedScope });
const error = code => result => result instanceof MenuError && result.code === code;
const json = value => JSON.parse(JSON.stringify(value));

function nativeIds(menu) {
  if (menu.format === 'buttons') {
    return menu.payload.documentWithCaptionMessage.message.interactiveMessage.nativeFlowMessage.buttons
      .map(button => JSON.parse(JSON.parse(button.buttonParamsJson).id));
  }
  return menu.payload.listMessage.sections.flatMap(section => section.rows.map(row => JSON.parse(row.rowId)));
}

function freeze(value) {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}

test('synthetic button payload roundtrip resolves the stored action', () => {
  const menu = json(build());
  assert.equal(menu.format, 'buttons');
  for (const native of nativeIds(menu)) {
    const result = parse(menu, native);
    assert.deepEqual(result, { ...native, action: menu.options.find(option => option.id === native.optionId).action });
  }
  assert.ok(!JSON.stringify(menu.payload).includes('artifact.summary'));
  assert.ok(!JSON.stringify(menu.payload).includes(scope.tenantId));
});

test('auto keeps two or three compact choices as buttons, uses list otherwise', () => {
  assert.equal(build({ options: options(3) }).format, 'buttons');
  assert.equal(build({ options: options(4) }).format, 'list');
  assert.equal(build({ options: options().map(option => ({ ...option, title: option.title.padEnd(21, 'x') })) }).format, 'list');
  assert.equal(build({ options: options().map(option => ({ ...option, description: 'Descrição útil' })) }).format, 'list');
});

test('list descriptions and option identities survive a JSON roundtrip', () => {
  const menu = json(build({ options: options().map(option => ({ ...option, description: 'Detalhe preservado' })) }));
  assert.equal(menu.payload.listMessage.sections[0].rows[0].description, 'Detalhe preservado');
  assert.deepEqual(parse(menu, nativeIds(menu)[1]).action, menu.options[1].action);
});

test('11 and 20 choices are split into sections of at most ten', () => {
  for (const count of [11, 20]) {
    const menu = build({ options: options(count) });
    const sections = menu.payload.listMessage.sections;
    assert.equal(sections.length, 2);
    assert.ok(sections.every(section => section.rows.length <= 10));
    assert.deepEqual(nativeIds(menu).map(item => item.optionId), menu.options.map(option => option.id));
  }
});

test('invalid option counts never become plain-text fallback', () => {
  for (const count of [0, 1, 21]) assert.throws(() => build({ options: options(count) }), error('INVALID_INPUT'));
});

test('format is explicit and unsupported formats fail', () => {
  assert.equal(build({ format: 'list' }).format, 'list');
  for (const format of ['text', 'carousel', 'poll', null, '']) {
    assert.throws(() => build({ format }), error('UNSUPPORTED_FORMAT'));
  }
});

test('manual buttons enforce source bounds and never discard descriptions', () => {
  assert.equal(build({ format: 'buttons', options: options(5) }).format, 'buttons');
  assert.throws(() => build({ format: 'buttons', options: options(6) }), error('UNSUPPORTED_FORMAT'));
  assert.equal(build({ format: 'buttons', options: options().map(option => ({ ...option, title: option.title.padEnd(40, 'x') })) }).format, 'buttons');
  assert.throws(() => build({ format: 'buttons', options: options().map(option => ({ ...option, title: option.title.padEnd(41, 'x') })) }), error('UNSUPPORTED_FORMAT'));
  assert.throws(() => build({ format: 'buttons', options: options().map(option => ({ ...option, description: 'Não pode sumir' })) }), error('UNSUPPORTED_FORMAT'));
});

test('native body, list-title and description bounds match adapted source', () => {
  assert.equal(build({ body: 'x'.repeat(1024) }).body.length, 1024);
  assert.throws(() => build({ body: 'x'.repeat(1025) }), error('INVALID_INPUT'));
  assert.equal(build({ options: options().map(option => ({ ...option, title: option.title.padEnd(80, 'x'), description: 'x'.repeat(200) })) }).format, 'list');
  for (const field of ['title', 'description']) {
    const max = field === 'title' ? 80 : 200;
    assert.throws(() => build({ options: options().map(option => ({ ...option, [field]: 'x'.repeat(max + 1) })) }), error('INVALID_INPUT'));
  }
});

test('duplicate IDs and normalized visible labels are rejected', () => {
  const duplicatedIds = options();
  duplicatedIds[1].id = duplicatedIds[0].id;
  assert.throws(() => build({ options: duplicatedIds }), error('DUPLICATE_OPTION'));
  const duplicatedLabels = options();
  duplicatedLabels[0].title = 'Gerar  Resumo';
  duplicatedLabels[1].title = '  GERAR resumo  ';
  assert.throws(() => build({ options: duplicatedLabels }), error('DUPLICATE_OPTION'));
  duplicatedLabels[0].title = 'Ａção';
  duplicatedLabels[1].title = 'Ação';
  assert.throws(() => build({ options: duplicatedLabels }), error('DUPLICATE_OPTION'));
});

test('wrong menu, unknown option and injected action fields fail closed', () => {
  const menu = build();
  assert.throws(() => parse(menu, { menuId: 'other-menu' }), error('WRONG_MENU'));
  assert.throws(() => parse(menu, { optionId: 'other-option' }), error('UNKNOWN_OPTION'));
  assert.throws(() => parse(menu, { action: { type: 'forged', args: {} } }), error('INVALID_INPUT'));
  const other = build({ id: 'second-menu' });
  assert.throws(() => parse(menu, nativeIds(other)[0]), error('WRONG_MENU'));
});

test('all four trusted scope dimensions must match the stored menu', () => {
  const menu = build();
  for (const key of Object.keys(scope)) {
    assert.throws(() => parse(menu, {}, { ...scope, [key]: `different-${key}` }), error('SCOPE_MISMATCH'));
  }
  for (const key of ['accountId', 'actorId']) {
    assert.throws(() => parse(menu, { [key]: `different-${key}` }), error('SCOPE_MISMATCH'));
  }
});

test('inconsistent stored payload or option title is detected', () => {
  const changedPayload = json(build());
  changedPayload.payload.documentWithCaptionMessage.message.interactiveMessage.nativeFlowMessage.buttons[0].buttonParamsJson = '{}';
  assert.throws(() => parse(changedPayload), error('INVALID_MENU'));
  const changedTitle = json(build());
  changedTitle.options[0].title = 'Título adulterado';
  assert.throws(() => parse(changedTitle), error('INVALID_MENU'));
});

test('missing explicit scope or identifiers and unknown fields are errors', () => {
  assert.throws(() => build({ scope: undefined }), error('INVALID_INPUT'));
  for (const id of ['', 'a b', 'line\nbreak', 'x\u0000y', 'x'.repeat(129)]) {
    assert.throws(() => build({ id }), error('INVALID_INPUT'));
  }
  assert.throws(() => build({ footer: 'Unknown configuration' }), error('INVALID_INPUT'));
  assert.throws(() => parse(build(), { actorId: undefined }), error('INVALID_INPUT'));
});

test('actions accept JSON data and reject unsupported values, cycles and reserved keys', () => {
  for (const bad of [undefined, NaN, Infinity, BigInt(1), () => {}, new Date()]) {
    const choices = options();
    choices[0].action.args.nested = bad;
    assert.throws(() => build({ options: choices }), error('INVALID_INPUT'));
  }
  const cyclic = {};
  cyclic.self = cyclic;
  const choices = options();
  choices[0].action.args = cyclic;
  assert.throws(() => build({ options: choices }), error('INVALID_INPUT'));
  choices[0].action.args = JSON.parse('{"__proto__":{"polluted":true}}');
  assert.throws(() => build({ options: choices }), error('INVALID_INPUT'));
  choices[0].action = { type: 'invalid type', args: {} };
  assert.throws(() => build({ options: choices }), error('INVALID_INPUT'));
});

test('construction and parsing do not mutate inputs or retain mutable references', () => {
  const original = freeze(input({ options: options().map(option => ({ ...option, title: `  ${option.title}  ` })) }));
  const before = json(original);
  const menu = buildMenu(original);
  assert.deepEqual(original, before);
  const persisted = freeze(json(menu));
  const result = parse(persisted);
  result.action.args.nested.items.push('changed');
  assert.deepEqual(persisted.options[0].action.args.nested.items, ['a', 'b']);
  menu.options[0].action.args.nested.items.push('another-change');
  assert.deepEqual(original.options[0].action.args.nested.items, ['a', 'b']);
});
