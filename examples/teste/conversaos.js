import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ActionService } from '../../src/index.js';

const scope = { tenantId: 'teste', profileId: 'teste', accountId: 'teste', actorId: 'pessoa-1' };
const WORDS = { confirmed: 'pronto', failed: 'falhou' };

// O ConversaOS ligado ao teste. Use como modelo para ligar o seu sistema.
export async function conversaos({ fazer, procurar }) {
  const root = await mkdtemp(join(tmpdir(), 'conversaos-teste-'));
  const adapters = {
    'teste.fazer': {
      async execute({ action, idempotencyKey }) {
        const { ok, recibo } = await fazer({ pedido: action.args.pedido, chave: idempotencyKey });
        return ok ? { status: 'confirmed', receipt: recibo } : { status: 'failed' };
      },
      async reconcile({ idempotencyKey }) {
        const recibo = await procurar({ chave: idempotencyKey });
        return recibo ? { status: 'confirmed', receipt: recibo } : { status: 'unknown' };
      },
    },
  };
  const open = () => new ActionService({ databasePath: join(root, 'acoes.sqlite'), adapters });
  let actions = open();
  const prepare = pedido => actions.prepare({ scope, taskId: pedido, stepId: 'fazer', type: 'teste.fazer', args: { pedido } });
  const input = action => ({ scope, actionId: action.id, expectedRevision: action.revision });
  const answer = action => ({ disse: WORDS[action.status] ?? 'nao-sei', comprovante: action.receipt ?? undefined });
  return {
    async pedir({ pedido }) { const action = prepare(pedido); return answer(action.status === 'ready' ? await actions.execute(input(action)) : action); },
    async conferir({ pedido }) { return answer(await actions.reconcile(input(prepare(pedido)))); },
    async reiniciar() { actions.close(); actions = open(); },
    async fechar() { actions.close(); await rm(root, { recursive: true, force: true }); },
  };
}
