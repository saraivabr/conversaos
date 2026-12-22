// Uma conversa inteira no terminal: menu, escolha, progresso, arquivo de verdade e comprovante.
// Não usa WhatsApp, internet nem chave. Rode com: npm run demo
import { readFile, mkdir, mkdtemp } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { ActionService, MenuWorkflow, createProgressPanel, definePersona } from '../src/index.js';
import { createLocalFileAdapters } from '../src/adapters/local-files.js';

const pause = process.argv.includes('--fast') ? 20 : 900;
const persona = definePersona(JSON.parse(await readFile(new URL('../personas/padaria.json', import.meta.url), 'utf8')));
await mkdir('work', { recursive: true });
const root = await mkdtemp(join('work', 'demo-'));

// Em um caso real, estes quatro identificadores vêm da sua autenticação.
const scope = { tenantId: 'demo', profileId: 'padaria', accountId: 'terminal', actorId: 'voce' };
const adapters = createLocalFileAdapters({ outputDirectory: join(root, 'arquivos') });
const actions = new ActionService({ databasePath: join(root, 'acoes.sqlite'), adapters });
const menus = new MenuWorkflow({ databasePath: join(root, 'menus.sqlite'), actions, allowedActionTypes: Object.keys(adapters) });

const panel = createProgressPanel({
  persona, startDelayMs: 0, throttleMs: 0,
  send: async text => { console.log(`\n${text}`); return { id: 'balao-1' }; },
  edit: async text => { console.log(`\n${text}`); },
});

try {
  console.log('você: organiza o pedido de amanhã pra mim');
  const { menu } = menus.create({
    scope, conversationId: 'conversa-1', taskId: 'pedido-1', body: 'Como você prefere receber?',
    options: [
      { id: 'lista', title: 'Lista de tarefas', action: { type: 'local.checklist', args: { title: 'Pedido de amanhã', items: ['40 pães franceses', '2 bolos de fubá', 'Separar troco'] } } },
      { id: 'resumo', title: 'Resumo', action: { type: 'local.summary', args: { title: 'Pedido de amanhã', items: ['40 pães e 2 bolos, retirada às 7h'] } } },
    ],
  });
  console.log(`\n${persona.name}: ${menu.body}`);
  for (const option of menu.options) console.log(`  ( ) ${option.title}`);
  console.log('\nvocê toca em: Lista de tarefas');

  panel.setPlan([{ id: 'ler', label: 'ler o pedido' }, { id: 'montar', label: 'montar a lista', category: 'create' }, { id: 'conferir', label: 'conferir o arquivo' }]);
  panel.stepStart('ler'); await panel.flush(); await wait(pause); panel.stepEnd('ler');
  panel.stepStart('montar'); await panel.flush(); await wait(pause);
  const selection = { menuId: menu.id, optionId: 'lista', accountId: scope.accountId, actorId: scope.actorId };
  const action = await menus.choose({ scope, conversationId: 'conversa-1', selection });
  panel.stepEnd('montar', { error: action.status !== 'confirmed' });
  if (action.status !== 'confirmed') await panel.finish('failed');
  else {
    panel.stepStart('conferir'); await panel.flush(); await wait(pause);
    const content = await readFile(action.receipt.path, 'utf8');
    panel.stepEnd('conferir');
    await panel.finish('done', { result: 'Lista com 3 itens pronta' });
    console.log(`\n${content}\ncomprovante: ${action.receipt.path} (${action.receipt.bytes} bytes)`);
    const again = await menus.choose({ scope, conversationId: 'conversa-1', selection });
    console.log(`toque repetido: ${again.id === action.id ? 'mesma ação, nada foi refeito' : 'ERRO: ação duplicada'}`);
  }
} finally { panel.dispose(); menus.close(); actions.close(); }
