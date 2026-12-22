// Quem pede é a IA. Quem decide é o dono. Quem envia é o motor de ações, uma vez só.
import { randomInt, randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { ActionService } from '../src/index.js';

const VALIDADE = 15 * 60_000;
const REPETIDO = 10 * 60_000;
const TIPO = 'whatsapp.enviar';

export function criarPedidos({ caminho, zap, loja, clock = Date.now, esperaMs = 25_000 }) {
  const db = new DatabaseSync(caminho);
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS pedidos (id TEXT PRIMARY KEY, acao TEXT NOT NULL, app TEXT NOT NULL, app_nome TEXT NOT NULL, conversa TEXT NOT NULL, texto TEXT NOT NULL, estado TEXT NOT NULL, codigo TEXT, quando INTEGER NOT NULL);`);
  const acoes = new ActionService({ databasePath: caminho, adapters: { [TIPO]: zap.envio }, clock });
  const escopo = app => ({ tenantId: 'dono', profileId: 'mcp', accountId: 'whatsapp', actorId: app });
  const ouvintes = new Map();
  const sql = texto => db.prepare(texto);
  const linha = id => sql('SELECT * FROM pedidos WHERE id=?').get(id);
  const vencer = () => sql("UPDATE pedidos SET estado='venceu' WHERE estado='esperando' AND quando<?").run(clock() - VALIDADE);

  const FRASES = {
    esperando: 'Ainda não foi enviado: espera a aprovação do dono, no WhatsApp dele ou no painel. Use conferir_envio para saber. Não crie outro pedido.',
    recusado: 'O dono recusou. Nada foi enviado. Não insista sem ele pedir.',
    venceu: 'O pedido venceu sem resposta. Nada foi enviado.',
    confirmed: 'Enviado, com comprovante.', failed: 'Não foi enviado.', unknown: 'Não há prova de que chegou. Não reenvie: use conferir_envio.', accepted: 'Em andamento. Use conferir_envio.', ready: 'Ainda não foi enviado.', cancelled: 'Cancelado. Nada foi enviado.',
  };
  function resumo(pedido) {
    const base = { envio: pedido.id, para: loja.nomeDe(pedido.conversa), conversa: pedido.conversa };
    if (pedido.estado !== 'liberado') return { ...base, estado: pedido.estado, explicacao: FRASES[pedido.estado] };
    const acao = acoes.status({ scope: escopo(pedido.app), actionId: pedido.acao });
    const status = acao.status === 'dispatching' ? 'accepted' : acao.status;
    return { ...base, estado: { confirmed: 'enviado', failed: 'falhou', unknown: 'sem_prova', accepted: 'enviando', ready: 'esperando', cancelled: 'cancelado' }[status], explicacao: FRASES[status], ...(acao.receipt ? { comprovante: acao.receipt } : {}), ...(acao.error ? { erro: acao.error.message } : {}) };
  }

  async function executar(pedido) {
    const alvo = { scope: escopo(pedido.app), actionId: pedido.acao };
    const acao = acoes.status(alvo);
    if (acao.status === 'ready') { try { await acoes.execute({ ...alvo, expectedRevision: acao.revision }); } catch (erro) { if (erro.code !== 'REVISION_CONFLICT') throw erro; } }
    ouvintes.get(pedido.id)?.forEach(fn => fn());
  }

  async function decidir(id, aprovado) {
    vencer();
    const mudou = sql("UPDATE pedidos SET estado=? WHERE id=? AND estado='esperando'").run(aprovado ? 'liberado' : 'recusado', id).changes;
    if (!mudou) return undefined;
    const pedido = linha(id);
    if (aprovado) await executar(pedido); else ouvintes.get(id)?.forEach(fn => fn());
    return resumo(pedido);
  }

  function aguardar(id) {
    return new Promise(pronto => {
      const lista = ouvintes.get(id) ?? new Set(); ouvintes.set(id, lista);
      const fim = () => { clearTimeout(relogio); lista.delete(fim); if (!lista.size) ouvintes.delete(id); pronto(); };
      const relogio = setTimeout(fim, esperaMs); relogio.unref?.();
      lista.add(fim);
    });
  }

  return {
    async pedir({ app, conversa, texto, responder_a: responder, repetir = false }) {
      vencer();
      const igual = !repetir && sql("SELECT * FROM pedidos WHERE app=? AND conversa=? AND texto=? AND quando>? AND estado IN ('esperando','liberado') ORDER BY quando DESC LIMIT 1").get(app.id, conversa, texto, clock() - REPETIDO);
      if (igual) {
        const antes = resumo(igual);
        if (antes.estado !== 'falhou') return { ...antes, aviso: 'Este mesmo texto já foi pedido há pouco. Não criei outro envio.' };
      }
      const id = randomUUID();
      const acao = acoes.prepare({ scope: escopo(app.id), taskId: id, stepId: 'enviar', type: TIPO, args: { conversa, texto, ...(responder ? { responder_a: responder } : {}) } });
      const direto = app.modo === 'direto';
      let codigo;
      do codigo = String(randomInt(1000, 10_000)); while (sql("SELECT 1 FROM pedidos WHERE codigo=? AND estado='esperando'").get(codigo));
      sql('INSERT INTO pedidos VALUES (?,?,?,?,?,?,?,?,?)').run(id, acao.id, app.id, app.nome, conversa, texto, direto ? 'liberado' : 'esperando', codigo, clock());
      if (direto) await executar(linha(id));
      else {
        const espera = aguardar(id);
        zap.avisarDono(`*${app.nome}* quer mandar uma mensagem por você.\n\nPara: *${loja.nomeDe(conversa)}* (${conversa.endsWith('@g.us') ? 'grupo' : `+${conversa.split('@')[0]}`})\n\n${texto}\n\nResponda aqui *sim ${codigo}* ou *não ${codigo}*. Vale por 15 minutos.`).catch(() => {});
        await espera;
        vencer();
      }
      return resumo(linha(id));
    },
    async conferir({ app, envio }) {
      vencer();
      const pedido = linha(envio);
      if (!pedido || pedido.app !== app.id) return undefined;
      if (pedido.estado === 'liberado') {
        const alvo = { scope: escopo(app.id), actionId: pedido.acao };
        const acao = acoes.status(alvo);
        if (['unknown', 'accepted'].includes(acao.status)) await acoes.reconcile({ ...alvo, expectedRevision: acao.revision }).catch(() => {});
      }
      return resumo(pedido);
    },
    decidir,
    /** Lê "sim 4821" que o dono escreveu na conversa com ele mesmo. */
    async respostaDoDono(texto) {
      const [, palavra, codigo] = /^\s*(sim|n[aã]o)\s+(\d{4})\s*$/i.exec(texto) ?? [];
      if (!codigo) return undefined;
      const pedido = sql("SELECT id FROM pedidos WHERE codigo=? AND estado='esperando'").get(codigo);
      const fim = pedido && await decidir(pedido.id, palavra.toLowerCase() === 'sim');
      await zap.avisarDono(fim ? `${fim.explicacao} (${fim.para})` : 'Esse código não vale mais. Nada foi enviado.').catch(() => {});
      return fim;
    },
    lista() {
      vencer();
      return sql('SELECT * FROM pedidos ORDER BY quando DESC LIMIT 30').all().map(p => ({ ...resumo(p), app: p.app_nome, texto: p.texto, quando: p.quando }));
    },
    fechar() { acoes.close(); db.close(); },
  };
}
