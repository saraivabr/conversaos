// O que o servidor sabe das conversas. Fica só no disco do dono.
import { DatabaseSync } from 'node:sqlite';

export const simples = texto => String(texto ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const LIMITE = 100;

export function abrirLoja(caminho) {
  const db = new DatabaseSync(caminho);
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS nomes (jid TEXT PRIMARY KEY, nome TEXT NOT NULL, simples TEXT NOT NULL, forca INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS apelidos (jid TEXT PRIMARY KEY, principal TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS mensagens (chat TEXT NOT NULL, id TEXT NOT NULL, autor TEXT NOT NULL, minha INTEGER NOT NULL, quando INTEGER NOT NULL, tipo TEXT NOT NULL, texto TEXT NOT NULL, simples TEXT NOT NULL, estado INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (chat, id));
    CREATE INDEX IF NOT EXISTS mensagens_chat ON mensagens (chat, quando);
    CREATE INDEX IF NOT EXISTS mensagens_id ON mensagens (id);`);
  const sql = texto => db.prepare(texto);
  const limpo = jid => String(jid ?? '').replace(/:\d+(?=@)/, '');

  /** O WhatsApp usa dois endereços para a mesma pessoa (número e LID). Aqui os dois viram um. */
  function principal(jid) { const base = limpo(jid); return sql('SELECT principal FROM apelidos WHERE jid=?').get(base)?.principal ?? base; }
  function ligar(a, b) {
    const [um, dois] = [limpo(a), limpo(b)];
    if (!um || !dois || um === dois) return;
    const [numero, outro] = um.endsWith('@s.whatsapp.net') ? [um, dois] : [dois, um];
    if (!numero.endsWith('@s.whatsapp.net') || !outro.endsWith('@lid') || principal(outro) === numero) return;
    db.exec('BEGIN');
    try {
      sql('INSERT INTO apelidos VALUES (?,?) ON CONFLICT(jid) DO UPDATE SET principal=excluded.principal').run(outro, numero);
      sql('UPDATE OR IGNORE mensagens SET chat=? WHERE chat=?').run(numero, outro);
      sql('DELETE FROM mensagens WHERE chat=?').run(outro);
      sql('UPDATE mensagens SET autor=? WHERE autor=?').run(numero, outro);
      sql('INSERT OR IGNORE INTO nomes SELECT ?, nome, simples, forca FROM nomes WHERE jid=?').run(numero, outro);
      sql('DELETE FROM nomes WHERE jid=?').run(outro);
      db.exec('COMMIT');
    } catch (erro) { db.exec('ROLLBACK'); throw erro; }
  }
  /** forca: 2 é o nome salvo na agenda, 1 é o nome que a própria pessoa escolheu. O escolhido nunca cobre o da agenda. */
  function nomear(jid, nome, forca = 1) {
    if (!jid || typeof nome !== 'string' || !nome.trim()) return;
    sql('INSERT INTO nomes VALUES (?,?,?,?) ON CONFLICT(jid) DO UPDATE SET nome=excluded.nome, simples=excluded.simples, forca=excluded.forca WHERE excluded.forca>=nomes.forca').run(principal(jid), nome.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, ' ').trim().slice(0, 120), simples(nome).slice(0, 120), forca);
  }
  const nomeDe = jid => sql('SELECT nome FROM nomes WHERE jid=?').get(principal(jid))?.nome ?? (jid.endsWith('@s.whatsapp.net') ? `+${jid.split('@')[0]}` : jid.endsWith('@g.us') ? 'grupo sem nome' : 'sem nome');
  const mostrar = linha => ({ id: linha.id, conversa: linha.chat, de: linha.minha ? 'eu' : nomeDe(linha.autor), quando: new Date(linha.quando).toISOString(), tipo: linha.tipo, texto: linha.texto });
  const quantos = limite => Math.min(Math.max(Math.trunc(limite) || 20, 1), LIMITE);
  const comoBusca = texto => `%${simples(texto).replace(/[\\%_]/g, '\\$&')}%`;

  return {
    principal, ligar, nomear, nomeDe,
    guardar({ chat, id, autor, minha, quando, tipo, texto, estado = 0 }) {
      sql('INSERT INTO mensagens VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(chat,id) DO UPDATE SET estado=max(estado,excluded.estado)').run(principal(chat), id, principal(autor), minha ? 1 : 0, quando, tipo, texto, simples(texto), estado);
    },
    trocarTexto(id, texto, tipo) { sql('UPDATE mensagens SET texto=?, simples=?, tipo=coalesce(?,tipo) WHERE id=?').run(texto, simples(texto), tipo ?? null, id); },
    marcar(id, estado) { sql('UPDATE mensagens SET estado=max(estado,?) WHERE id=? AND minha=1').run(estado, id); },
    estado: id => sql('SELECT estado FROM mensagens WHERE id=? AND minha=1').get(id)?.estado,
    existe: jid => Boolean(sql('SELECT 1 FROM mensagens WHERE chat=? LIMIT 1').get(principal(jid))),
    mensagem(chat, id) { const linha = sql('SELECT * FROM mensagens WHERE chat=? AND id=?').get(principal(chat), id); return linha && { ...linha }; },
    conversas({ busca, limite } = {}) {
      const linhas = sql(`SELECT m.chat, max(m.quando) AS quando, count(*) AS total, n.nome FROM mensagens m LEFT JOIN nomes n ON n.jid=m.chat
        WHERE ? = '%%' OR n.simples LIKE ? ESCAPE '\\' OR m.chat LIKE ? ESCAPE '\\' GROUP BY m.chat ORDER BY quando DESC LIMIT ?`).all(comoBusca(busca), comoBusca(busca), `%${String(busca ?? '').replace(/\D/g, '') || '\u0000'}%`, quantos(limite));
      return linhas.map(linha => {
        const ultima = sql('SELECT * FROM mensagens WHERE chat=? ORDER BY quando DESC, rowid DESC LIMIT 1').get(linha.chat);
        return { conversa: linha.chat, nome: nomeDe(linha.chat), grupo: linha.chat.endsWith('@g.us'), mensagens: linha.total, ultima: mostrar(ultima) };
      });
    },
    ler({ conversa, antes_de: antes, limite }) {
      const ate = antes ? Date.parse(antes) : Number.MAX_SAFE_INTEGER;
      if (!Number.isFinite(ate)) throw new Error('antes_de: use uma data ISO 8601.');
      return sql('SELECT * FROM mensagens WHERE chat=? AND quando<? ORDER BY quando DESC, rowid DESC LIMIT ?').all(principal(conversa), ate, quantos(limite)).reverse().map(mostrar);
    },
    buscar({ texto, conversa, limite }) {
      return sql(`SELECT * FROM mensagens WHERE simples LIKE ? ESCAPE '\\' AND (? IS NULL OR chat=?) ORDER BY quando DESC LIMIT ?`).all(comoBusca(texto), conversa ? principal(conversa) : null, conversa ? principal(conversa) : null, quantos(limite)).map(linha => ({ ...mostrar(linha), nome_da_conversa: nomeDe(linha.chat) }));
    },
    /** Quem tem exatamente esse nome. Pode ser mais de um: quem chama decide. */
    porNome: nome => sql('SELECT jid, nome FROM nomes WHERE simples=? LIMIT 10').all(simples(nome)).map(linha => ({ conversa: linha.jid, nome: linha.nome })),
    fechar: () => db.close(),
  };
}
