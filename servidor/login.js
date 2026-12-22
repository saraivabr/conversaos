// Login do dono e OAuth 2.1 para os aplicativos de IA. Um servidor, um dono.
import { createHash, randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

const MINUTO = 60_000; const HORA = 60 * MINUTO; const DIA = 24 * HORA;
export const MODOS = ['ler', 'aprovar', 'direto'];
const segredo = () => randomBytes(32).toString('base64url');
const resumo = valor => createHash('sha256').update(String(valor)).digest('hex');
const igual = (a, b) => { const [x, y] = [Buffer.from(a), Buffer.from(b)]; return x.length === y.length && timingSafeEqual(x, y); };
const LOCAIS = new Set(['localhost', '127.0.0.1', '[::1]']);

export class ErroOAuth extends Error { constructor(codigo, mensagem, status = 400) { super(mensagem); this.codigo = codigo; this.status = status; } }
const falha = (...args) => { throw new ErroOAuth(...args); };

function endereco(valor) { try { return new URL(valor); } catch { return undefined; } }
/** HTTPS, o próprio computador da pessoa, ou os editores que usam esquema próprio. */
function retornoValido(valor) {
  const url = typeof valor === 'string' && valor.length <= 500 && endereco(valor);
  if (!url || url.hash || url.username || url.password) return false;
  return url.protocol === 'https:' || (url.protocol === 'http:' && LOCAIS.has(url.hostname)) || ['cursor:', 'vscode:', 'vscode-insiders:'].includes(url.protocol);
}
/** Programas de terminal abrem uma porta diferente a cada vez: só nesse caso a porta não conta. */
function mesmoRetorno(registrado, pedido) {
  if (registrado === pedido) return true;
  const [a, b] = [endereco(registrado), endereco(pedido)];
  return Boolean(a && b && a.protocol === 'http:' && b.protocol === 'http:' && LOCAIS.has(a.hostname) && a.hostname === b.hostname && a.pathname === b.pathname && a.search === b.search && !b.hash && !b.username);
}

export function criarLogin({ caminho, origem, senha: escolhida, clock = Date.now, log = console.log }) {
  const db = new DatabaseSync(caminho);
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS dono (um INTEGER PRIMARY KEY CHECK (um=1), sal TEXT NOT NULL, senha TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS sessoes (chave TEXT PRIMARY KEY, vence INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS aplicativos (id TEXT PRIMARY KEY, nome TEXT NOT NULL, retornos TEXT NOT NULL, quando INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS conexoes (id TEXT PRIMARY KEY, aplicativo TEXT NOT NULL, nome TEXT NOT NULL, modo TEXT NOT NULL, quando INTEGER NOT NULL, uso INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS chaves (chave TEXT PRIMARY KEY, conexao TEXT NOT NULL, tipo TEXT NOT NULL, vence INTEGER NOT NULL, trocada INTEGER);`);
  const sql = texto => db.prepare(texto);
  const recurso = `${origem}/mcp`;
  const codigos = new Map();
  let tentativas = [];

  const embaralhar = (senha, sal) => scryptSync(senha, sal, 32).toString('hex');
  function trocarSenha(senha) {
    const sal = segredo();
    sql('INSERT INTO dono VALUES (1,?,?) ON CONFLICT(um) DO UPDATE SET sal=excluded.sal, senha=excluded.senha').run(sal, embaralhar(senha, sal));
    sql('DELETE FROM sessoes').run();
  }
  const guardada = () => sql('SELECT * FROM dono').get();
  if (escolhida) {
    if (escolhida.length < 12) throw new Error('CONVERSAOS_SENHA precisa ter pelo menos 12 caracteres.');
    const atual = guardada();
    if (!atual || !igual(embaralhar(escolhida, atual.sal), atual.senha)) trocarSenha(escolhida);
  } else if (!guardada()) {
    const nova = randomBytes(12).toString('base64url');
    trocarSenha(nova);
    log(`\n  Sua senha do painel (aparece só agora): ${nova}\n`);
  }

  function conferirSenha(senha) {
    tentativas = tentativas.filter(quando => quando > clock() - 10 * MINUTO);
    if (tentativas.length >= 20) falha('muitas_tentativas', 'Muitas tentativas. Espere 10 minutos.', 429);
    const { sal, senha: certa } = guardada();
    if (typeof senha === 'string' && senha.length <= 200 && igual(embaralhar(senha, sal), certa)) return;
    tentativas.push(clock());
    falha('senha_errada', 'Senha errada.', 401);
  }

  function clienteDo(pedido) {
    const app = sql('SELECT * FROM aplicativos WHERE id=?').get(String(pedido.client_id ?? ''));
    if (!app) falha('invalid_client', 'Este aplicativo não está registrado. Remova a conexão nele e adicione de novo.');
    if (!JSON.parse(app.retornos).some(retorno => mesmoRetorno(retorno, pedido.redirect_uri))) falha('invalid_request', 'O endereço de retorno não é o que o aplicativo registrou.');
    return app;
  }
  function voltar(pedido, campos) {
    const url = new URL(pedido.redirect_uri);
    for (const [chave, valor] of Object.entries({ ...campos, ...(pedido.state ? { state: pedido.state } : {}), iss: origem })) url.searchParams.set(chave, valor);
    return url.href;
  }
  function emitir(conexao) {
    const [acesso, renovar] = [segredo(), segredo()];
    const guardar = sql('INSERT INTO chaves VALUES (?,?,?,?,NULL)');
    guardar.run(resumo(acesso), conexao, 'acesso', clock() + HORA); guardar.run(resumo(renovar), conexao, 'renovar', clock() + 90 * DIA);
    return { access_token: acesso, token_type: 'Bearer', expires_in: 3600, refresh_token: renovar, scope: 'whatsapp' };
  }
  function desligar(conexao) { sql('DELETE FROM chaves WHERE conexao=?').run(conexao); return sql('DELETE FROM conexoes WHERE id=?').run(conexao).changes > 0; }
  function limpar() {
    sql('DELETE FROM chaves WHERE vence<?').run(clock()); sql('DELETE FROM sessoes WHERE vence<?').run(clock());
    sql('DELETE FROM aplicativos WHERE quando<? AND id NOT IN (SELECT aplicativo FROM conexoes)').run(clock() - DIA);
    for (const [chave, codigo] of codigos) if (codigo.vence < clock()) codigos.delete(chave);
  }

  return {
    recurso, conferirSenha, desligar,
    entrar(senha) { conferirSenha(senha); limpar(); const chave = segredo(); sql('INSERT INTO sessoes VALUES (?,?)').run(resumo(chave), clock() + 30 * DIA); return chave; },
    sessao: chave => Boolean(chave && sql('SELECT 1 FROM sessoes WHERE chave=? AND vence>?').get(resumo(chave), clock())),
    sair: chave => sql('DELETE FROM sessoes WHERE chave=?').run(resumo(chave)),
    conexoes: () => sql('SELECT id, nome, modo, quando, uso FROM conexoes ORDER BY uso DESC').all().map(linha => ({ ...linha })),
    trocarModo(id, modo) { if (!MODOS.includes(modo)) falha('modo', 'Permissão desconhecida.'); return sql('UPDATE conexoes SET modo=? WHERE id=?').run(modo, id).changes > 0; },

    metadadosDoRecurso: () => ({ resource: recurso, authorization_servers: [origem], scopes_supported: ['whatsapp'], bearer_methods_supported: ['header'], resource_name: 'ConversaOS' }),
    metadados: () => ({
      issuer: origem, authorization_endpoint: `${origem}/autorizar`, token_endpoint: `${origem}/token`, registration_endpoint: `${origem}/registrar`, revocation_endpoint: `${origem}/revogar`,
      response_types_supported: ['code'], grant_types_supported: ['authorization_code', 'refresh_token'], code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'], scopes_supported: ['whatsapp'], authorization_response_iss_parameter_supported: true,
    }),
    registrar(dados) {
      limpar();
      const retornos = dados?.redirect_uris;
      if (!Array.isArray(retornos) || !retornos.length || retornos.length > 10 || !retornos.every(retornoValido)) falha('invalid_redirect_uri', 'redirect_uris inválido.');
      if (sql('SELECT count(*) AS n FROM aplicativos').get().n >= 500) falha('temporarily_unavailable', 'Registros demais. Tente amanhã.', 503);
      const id = randomUUID();
      const nome = String(dados.client_name ?? 'Aplicativo sem nome').replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069*]/g, '').trim().slice(0, 60) || 'Aplicativo sem nome';
      sql('INSERT INTO aplicativos VALUES (?,?,?,?)').run(id, nome, JSON.stringify(retornos), clock());
      return { client_id: id, client_id_issued_at: Math.floor(clock() / 1000), client_name: nome, redirect_uris: retornos, grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none' };
    },
    /** Confere o pedido antes de mostrar a tela. Devolve { app } ou { volta } com o erro para o aplicativo. */
    analisar(pedido) {
      const app = clienteDo(pedido);
      const erro = pedido.response_type !== 'code' ? ['unsupported_response_type', 'use code']
        : pedido.code_challenge_method !== 'S256' || !/^[\w-]{43}$/.test(pedido.code_challenge ?? '') ? ['invalid_request', 'PKCE S256 é obrigatório']
          : pedido.resource && pedido.resource.replace(/\/$/, '') !== recurso ? ['invalid_target', 'recurso desconhecido'] : undefined;
      if (erro) return { volta: voltar(pedido, { error: erro[0], error_description: erro[1] }) };
      return { app: { nome: app.nome, retorno: new URL(pedido.redirect_uri) } };
    },
    aprovar(pedido, { senha, modo }) {
      const analise = this.analisar(pedido);
      if (analise.volta) return analise.volta;
      conferirSenha(senha);
      if (!MODOS.includes(modo)) falha('modo', 'Escolha o que o aplicativo pode fazer.');
      const codigo = segredo();
      codigos.set(resumo(codigo), { aplicativo: pedido.client_id, nome: analise.app.nome, retorno: pedido.redirect_uri, desafio: pedido.code_challenge, modo, vence: clock() + MINUTO });
      return voltar(pedido, { code: codigo });
    },
    recusar(pedido) { clienteDo(pedido); return voltar(pedido, { error: 'access_denied' }); },
    token(dados) {
      if (dados.resource && dados.resource.replace(/\/$/, '') !== recurso) falha('invalid_target', 'recurso desconhecido');
      if (dados.grant_type === 'authorization_code') {
        const chave = resumo(dados.code ?? '');
        const codigo = codigos.get(chave);
        if (codigo?.conexao) { desligar(codigo.conexao); codigos.delete(chave); falha('invalid_grant', 'código já usado'); } // Alguém copiou o código: derruba a conexão que nasceu dele.
        const prova = createHash('sha256').update(String(dados.code_verifier ?? '')).digest('base64url');
        if (!codigo || codigo.vence < clock() || codigo.aplicativo !== dados.client_id || codigo.retorno !== dados.redirect_uri || !igual(prova, codigo.desafio)) { codigos.delete(chave); falha('invalid_grant', 'código inválido'); }
        codigo.conexao = randomUUID(); codigo.vence = clock() + 10 * MINUTO;
        sql('INSERT INTO conexoes VALUES (?,?,?,?,?,?)').run(codigo.conexao, codigo.aplicativo, codigo.nome, codigo.modo, clock(), clock());
        return emitir(codigo.conexao);
      }
      if (dados.grant_type === 'refresh_token') {
        const chave = resumo(dados.refresh_token ?? '');
        const atual = sql("SELECT c.*, x.aplicativo FROM chaves c JOIN conexoes x ON x.id=c.conexao WHERE c.chave=? AND c.tipo='renovar'").get(chave);
        if (!atual || atual.vence < clock() || atual.aplicativo !== dados.client_id) falha('invalid_grant', 'renovação inválida');
        // Uma resposta perdida pode fazer o aplicativo repetir logo em seguida. Muito depois, é cópia roubada.
        if (atual.trocada && clock() - atual.trocada > MINUTO) { desligar(atual.conexao); falha('invalid_grant', 'renovação já usada'); }
        if (!atual.trocada) sql('UPDATE chaves SET trocada=? WHERE chave=?').run(clock(), chave);
        limpar();
        return emitir(atual.conexao);
      }
      return falha('unsupported_grant_type', 'tipo não aceito');
    },
    revogar(dados) { const linha = sql('SELECT conexao FROM chaves WHERE chave=?').get(resumo(dados.token ?? '')); if (linha) desligar(linha.conexao); },
    /** Quem está chamando o MCP. A permissão é lida na hora: mudar no painel vale já. */
    quem(chave) {
      const linha = chave && sql("SELECT x.*, c.vence FROM chaves c JOIN conexoes x ON x.id=c.conexao WHERE c.chave=? AND c.tipo='acesso' AND c.vence>?").get(resumo(chave), clock());
      if (!linha) return undefined;
      if (clock() - linha.uso > MINUTO) sql('UPDATE conexoes SET uso=? WHERE id=?').run(clock(), linha.id);
      return { token: chave, clientId: linha.aplicativo, scopes: ['whatsapp'], expiresAt: Math.floor(linha.vence / 1000), extra: { app: { id: linha.id, nome: linha.nome, modo: linha.modo } } };
    },
    fechar: () => db.close(),
  };
}
