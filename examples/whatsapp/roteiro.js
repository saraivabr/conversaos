import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { setTimeout as wait } from 'node:timers/promises';
import { createProgressPanel, definePersona } from '../../src/index.js';

const padaria = definePersona(JSON.parse(await readFile(new URL('../../personas/padaria.json', import.meta.url), 'utf8')));

/**
 * Nove testes em uma conversa real. Depois de cada um, a pessoa diz se apareceu certo.
 * next() espera a próxima mensagem dela: { text } ou { selection: { menuId, optionId } }.
 */
export async function runRoteiro({ transport, next, menus, scope, chat, pause = 1800, log = console.log }) {
  const say = text => transport.send(text);
  const results = [];

  const panel = options => createProgressPanel({ send: transport.send, edit: transport.edit, startDelayMs: 0, throttleMs: 0, ...options });
  async function walk(target, labels, finish = ['done']) {
    target.setPlan(labels.map((label, id) => ({ id, label })));
    for (const id of labels.keys()) {
      target.stepStart(id); await target.flush(); await wait(pause); target.stepEnd(id);
    }
    return target.finish(...finish);
  }
  const ask = async (body, options, format) => {
    const { menu } = menus.create({ scope, conversationId: chat, taskId: `validacao-${randomUUID()}`, body, options, format });
    await transport.sendMenu(menu);
    return menu;
  };
  const checklist = (id, title, description) => ({ id, title, ...(description ? { description } : {}), action: { type: 'local.checklist', args: { title: `Escolha: ${title}`, items: ['Validado no WhatsApp'] } } });
  const choose = selection => menus.choose({ scope, conversationId: chat, selection: { ...selection, accountId: scope.accountId, actorId: scope.actorId } });
  async function touch(menu) {
    for (;;) {
      const event = await next();
      if (event.selection?.menuId === menu.id) return event.selection;
      if (event.text?.trim().toLowerCase() === 'pular') return undefined;
      if (event.text) await say('Toque em uma das opções. Se elas não apareceram, escreva *pular*.');
    }
  }
  async function menuTest(body, options, format) {
    const menu = await ask(body, options, format);
    const selection = await touch(menu);
    if (!selection) return { ok: false, detail: 'o menu não apareceu ou não respondeu' };
    const action = await choose(selection);
    const again = await choose(selection);
    await say(`Você tocou em *${menu.options.find(option => option.id === selection.optionId).title}*.\nComprovante: arquivo de ${action.receipt?.bytes ?? 0} bytes.`);
    return { ok: action.status === 'confirmed' && again.id === action.id, detail: `ação ${action.status}; repetição usou a mesma ação: ${again.id === action.id}` };
  }

  const tests = [
    ['Painel de progresso', 'Um balão só. O emoji anda e só encosta no destino no fim.',
      () => walk(panel(), ['ler o pedido', 'montar a planilha', 'conferir'], ['done', { result: 'Planilha de exemplo pronta' }])],
    ['Persona', 'O mesmo painel, agora com pão, cesta e frases de padaria.',
      () => walk(panel({ persona: padaria }), ['a lista de compras', 'o pedido de amanhã'])],
    ['Tarefa rápida', 'Nenhum balão de progresso. Só esta frase: "Resposta rápida."',
      async () => {
        const target = createProgressPanel({ send: transport.send, edit: transport.edit }); // espera padrão, sem flush()
        target.stepStart(1, { label: 'responder' }); target.stepEnd(1); await target.finish('done');
        await say('Resposta rápida.');
      }],
    ['Falha honesta', 'O emoji para no meio e o texto diz que não deu certo.',
      async () => {
        const target = panel(); target.setPlan([{ id: 1, label: 'preparar o arquivo' }, { id: 2, label: 'enviar o arquivo' }]);
        target.stepStart(1); await target.flush(); await wait(pause); target.stepEnd(1);
        target.stepStart(2); await target.flush(); await wait(pause); target.stepEnd(2, { error: true });
        await target.finish('failed');
      }],
    ['Assunto sério', 'Só texto, sem emoji nem gracinha.',
      () => walk(panel({ serious: true }), ['Verificando o prazo', 'Conferindo o documento'])],
    ['Balão vira resposta', 'O balão de progresso se transforma em "Esta é a resposta final."',
      async () => {
        const target = panel(); target.stepStart(1, { label: 'pensar na resposta' }); await target.flush(); await wait(pause);
        const state = await target.handoff('Esta é a resposta final.');
        return { ok: state === 'delivered', detail: `handoff: ${state}` };
      }],
    ['Lista', 'Um botão que abre três opções com descrição. Ao tocar, volta o comprovante.',
      () => menuTest('O que você quer receber?', [checklist('a', 'Resumo', 'O essencial em poucas linhas'), checklist('b', 'Lista de tarefas', 'Pronta para marcar'), checklist('c', 'Tudo', 'Resumo e tarefas')], 'list')],
    ['Botões', 'Dois botões na própria mensagem. Ao tocar, volta o comprovante.',
      () => menuTest('Qual você prefere?', [checklist('a', 'Café'), checklist('b', 'Chá')], 'buttons')],
    ['Aprovação', 'O painel pede o seu ok e só depois da escolha conclui ou cancela.',
      async () => {
        const target = panel(); target.setPlan([{ id: 1, label: 'preparar o texto' }, { id: 2, label: 'criar o arquivo' }]);
        target.stepStart(1); await target.flush(); await wait(pause); target.stepEnd(1); target.waitFor('approval'); await target.flush();
        const menu = await ask('Posso criar o arquivo de exemplo?', [checklist('sim', 'Pode criar', 'Cria um arquivo no computador do teste'), { id: 'nao', title: 'Agora não', description: 'Cancela sem criar nada', action: { type: 'validacao.recusar', args: {} } }], 'list');
        const selection = await touch(menu);
        if (!selection) { await target.finish('cancelled'); return { ok: false, detail: 'a escolha não chegou' }; }
        const action = await choose(selection);
        if (selection.optionId === 'nao') { await target.finish('cancelled'); return { ok: true, detail: 'recusou; nenhum arquivo criado' }; }
        target.stepStart(2); target.stepEnd(2, { error: action.status !== 'confirmed' });
        await target.finish(action.status === 'confirmed' ? 'done' : 'failed', { result: 'Arquivo criado com o seu ok' });
        return { ok: action.status === 'confirmed', detail: `aprovou; ação ${action.status}` };
      }],
  ];

  await say(`Vamos validar o ConversaOS em ${tests.length} testes. Depois de cada um, responda *sim* se apareceu certo ou conte o que veio errado.`);
  for (const [index, [name, expected, execute]] of tests.entries()) {
    await say(`*${index + 1}/${tests.length} · ${name}*\nO que deve aparecer: ${expected}`);
    await wait(pause);
    let machine;
    try { machine = { ok: true, detail: 'sem erro', ...await execute() }; }
    catch (error) { machine = { ok: false, detail: `erro: ${error.message}` }; }
    await say('Apareceu certo?');
    let answer;
    do { answer = (await next()).text?.trim(); } while (!answer);
    const seen = /^(sim|s|ok|certo|👍)[.!]?$/iu.test(answer);
    results.push({ test: name, passed: seen && machine.ok, person: answer, machine: machine.detail });
    log(`${seen && machine.ok ? '✅' : '❌'} ${name}: "${answer}" (${machine.detail})`);
  }
  const passed = results.filter(item => item.passed).length;
  await say(`Terminamos: ${passed} de ${tests.length} passaram.${passed < tests.length ? `\nPara rever: ${results.filter(item => !item.passed).map(item => item.test).join(', ')}.` : ''}`);
  return results;
}
