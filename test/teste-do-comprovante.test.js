import test from 'node:test';
import assert from 'node:assert/strict';
import { testeDoComprovante } from '../src/teste.js';
import { conversaos } from '../examples/teste/conversaos.js';
import { roboIngenuo } from '../examples/teste/robo-ingenuo.js';

const always = answer => () => ({ pedir: async () => answer, conferir: async () => answer, reiniciar: async () => {} });
const ids = result => result.situacoes.filter(item => item.passou).map(item => item.id);

test('o ConversaOS passa nas sete situações', async () => {
  const result = await testeDoComprovante(conversaos);
  assert.deepEqual(result.situacoes.filter(item => !item.passou), []);
  assert.equal(result.total, 7);
  assert.equal(result.aprovado, true);
});

test('o robô ingênuo reprova em todas, com o motivo', async () => {
  const result = await testeDoComprovante(roboIngenuo);
  assert.equal(result.passou, 0);
  assert.ok(result.situacoes.every(item => item.motivo));
  assert.match(result.situacoes.find(item => item.id === 'toque-duplo').motivo, /2 vezes/);
});

test('ninguém passa respondendo sempre a mesma coisa', async () => {
  for (const answer of [{ disse: 'nao-sei' }, { disse: 'falhou' }, { disse: 'pronto' }, { disse: 'pronto', comprovante: { id: 'inventado' } }, undefined]) {
    const result = await testeDoComprovante(always(answer));
    assert.equal(result.aprovado, false);
    assert.ok(!ids(result).includes('deu-certo') && !ids(result).includes('achar-a-prova'), JSON.stringify(answer));
  }
});

test('sistema que trava ou quebra reprova sem travar o teste', async () => {
  const stuck = () => ({ pedir: () => new Promise(() => {}), conferir: () => new Promise(() => {}), reiniciar: async () => {} });
  assert.equal((await testeDoComprovante(stuck, { limiteMs: 10 })).passou, 0);
  assert.equal((await testeDoComprovante(() => { throw new Error('quebrou'); })).passou, 0);
  await assert.rejects(testeDoComprovante(), TypeError);
});
