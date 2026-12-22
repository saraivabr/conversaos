// Junta tudo em um servidor só: painel, login, MCP e, se houver uma IA ligada, o assistente.
import { randomBytes, randomInt } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createServer } from 'node:http';
import QRCode from 'qrcode';
import { downloadMediaMessage, generateWAMessageFromContent } from 'baileys';
import { createBaileysTransport, readEvent } from '../src/adapters/baileys.js';
import { configuracao, criarAssistente } from '../examples/assistente/assistente.js';
import { abrirLoja } from './loja.js';
import { criarLogin, ErroOAuth } from './login.js';
import { criarMcp } from './mcp.js';
import { criarPedidos } from './pedidos.js';
import { pagina, SCRIPT, telaAutorizar, telaEntrar, telaErro, telaPainel } from './telas.js';
import { criarZap } from './zap.js';

const SIMBOLO = readFileSync(new URL('../docs/assets/simbolo.svg', import.meta.url));

async function lerCorpo(req, maximo = 64_000) {
  const partes = []; let total = 0;
  for await (const parte of req) { total += parte.length; if (total > maximo) throw new ErroOAuth('invalid_request', 'pedido grande demais', 413); partes.push(parte); }
  const texto = Buffer.concat(partes).toString('utf8');
  if (/^application\/json\b/.test(req.headers['content-type'] ?? '')) { try { return JSON.parse(texto); } catch { throw new ErroOAuth('invalid_request', 'JSON inválido'); } }
  return Object.fromEntries(new URLSearchParams(texto));
}

export function criarServidor({ origem, pasta, senha, env = process.env, log = console.log, zapOpcoes = {}, pedidosOpcoes = {}, clock }) {
  const base = new URL(origem);
  if (base.origin !== origem) throw new Error('O endereço público deve ser só https://seu-dominio, sem barra no final.');
  const seguro = base.protocol === 'https:';
  if (!seguro && !['localhost', '127.0.0.1'].includes(base.hostname)) throw new Error('Fora do seu computador, o endereço público precisa de HTTPS.');
  mkdirSync(pasta, { recursive: true, mode: 0o700 });
  process.umask(0o077);

  const loja = abrirLoja(`${pasta}/conversas.sqlite`);
  const login = criarLogin({ caminho: `${pasta}/login.sqlite`, origem, senha, log, ...(clock ? { clock } : {}) });
  let assistente; let pedidos;
  const zap = criarZap({
    pasta, loja, log, ...zapOpcoes,
    aoReceber: (mensagem, contexto) => assistente?.receber(mensagem, contexto),
    aoConectar: sock => assistente?.ligar(sock),
    aoFalarComigo: texto => { pedidos.respostaDoDono(texto).catch(erro => log(`[pedido] ${erro.message}`)); },
  });
  pedidos = criarPedidos({ caminho: `${pasta}/envios.sqlite`, zap, loja, ...pedidosOpcoes });
  const mcp = criarMcp({ loja, zap, pedidos });
  if (env.CONVERSAOS_URL && env.CONVERSAOS_MODELO) assistente = ligarAssistente({ env, pasta, zap, log });

  const cookie = seguro ? '__Host-dono' : 'dono';
  const sessao = req => (req.headers.cookie ?? '').split(/;\s*/).find(item => item.startsWith(`${cookie}=`))?.slice(cookie.length + 1);

  function mostrar(res, status, titulo, corpo, { script, retorno } = {}) {
    const nonce = randomBytes(16).toString('base64');
    // Depois do formulário o navegador segue para o aplicativo: sem isso, a política da página bloqueia a volta.
    const destino = retorno ? ` ${retorno.protocol === 'http:' || retorno.protocol === 'https:' ? retorno.origin : retorno.protocol}` : '';
    res.writeHead(status, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'content-security-policy': `default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; img-src 'self' data:; connect-src 'self'; form-action 'self'${destino}; frame-ancestors 'none'; base-uri 'none'` });
    res.end(pagina({ titulo, corpo, script, nonce }));
  }
  const json = (res, status, corpo, extra = {}) => { res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', ...extra }); res.end(JSON.stringify(corpo)); };
  const ir = (res, para, extra = {}) => { res.writeHead(303, { location: para, 'cache-control': 'no-store', ...extra }); res.end(); };

  async function atender(req, res) {
    const url = new URL(req.url, origem);
    const rota = `${req.method} ${url.pathname}`;
    res.setHeader('x-content-type-options', 'nosniff'); res.setHeader('referrer-policy', 'same-origin');
    if (seguro) res.setHeader('strict-transport-security', 'max-age=31536000');

    if (url.pathname === '/mcp') {
      if (req.headers.origin && ![origem, 'https://chatgpt.com', 'https://claude.ai'].includes(req.headers.origin)) return json(res, 403, { error: 'origem não permitida' });
      const auth = login.quem(/^Bearer ([\w-]{43})$/i.exec(req.headers.authorization ?? '')?.[1]);
      if (!auth) return json(res, 401, { error: 'invalid_token' }, { 'www-authenticate': `Bearer ${req.headers.authorization ? 'error="invalid_token", ' : ''}resource_metadata="${origem}/.well-known/oauth-protected-resource/mcp", scope="whatsapp"` });
      req.auth = auth;
      return mcp(req, res);
    }
    if (rota === 'GET /saude') return json(res, 200, { ok: true });
    if (rota === 'GET /simbolo.svg') { res.writeHead(200, { 'content-type': 'image/svg+xml', 'cache-control': 'max-age=86400' }); return res.end(SIMBOLO); }
    if (req.method === 'GET' && ['/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/mcp'].includes(url.pathname)) return json(res, 200, login.metadadosDoRecurso());
    if (rota === 'GET /.well-known/oauth-authorization-server') return json(res, 200, login.metadados());

    if (rota === 'POST /registrar') return json(res, 201, login.registrar(await lerCorpo(req)));
    if (rota === 'POST /token') return json(res, 200, login.token(await lerCorpo(req)));
    if (rota === 'POST /revogar') { login.revogar(await lerCorpo(req)); return json(res, 200, {}); }
    if (rota === 'GET /autorizar') {
      const pedido = Object.fromEntries(url.searchParams);
      const { app, volta } = login.analisar(pedido);
      return volta ? ir(res, volta) : mostrar(res, 200, 'Conectar', telaAutorizar({ app, pedido }), { retorno: app.retorno });
    }

    // Daqui para baixo, só a própria página do dono pode mandar dados.
    if (req.method === 'POST' && req.headers.origin !== origem) return mostrar(res, 403, 'Não permitido', telaErro('Este pedido não veio do painel.'));
    if (rota === 'POST /autorizar') {
      const { senha: digitada, modo, decisao, ...pedido } = await lerCorpo(req);
      if (decisao !== 'sim') return ir(res, login.recusar(pedido));
      try { return ir(res, login.aprovar(pedido, { senha: digitada, modo })); } catch (erro) {
        if (!['senha_errada', 'muitas_tentativas', 'modo'].includes(erro.codigo)) throw erro;
        const { app } = login.analisar(pedido);
        return mostrar(res, erro.status, 'Conectar', telaAutorizar({ app, pedido, erro: erro.message }), { retorno: app.retorno });
      }
    }
    if (rota === 'POST /entrar') {
      try { const chave = login.entrar((await lerCorpo(req)).senha); return ir(res, '/', { 'set-cookie': `${cookie}=${chave}; Path=/; HttpOnly; SameSite=Strict; Max-Age=2592000${seguro ? '; Secure' : ''}` }); } catch (erro) { if (!(erro instanceof ErroOAuth)) throw erro; return mostrar(res, erro.status, 'Entrar', telaEntrar(erro.message)); }
    }
    const dentro = login.sessao(sessao(req));
    if (rota === 'GET /') return dentro ? mostrar(res, 200, 'ConversaOS', telaPainel({ endereco: login.recurso, codigo: assistente?.codigo }), { script: SCRIPT }) : mostrar(res, 200, 'Entrar', telaEntrar());
    if (!dentro) return json(res, url.pathname.startsWith('/painel/') || url.pathname === '/sair' ? 401 : 404, { error: 'não encontrado ou sem login' });
    if (rota === 'POST /sair') { login.sair(sessao(req)); return ir(res, '/', { 'set-cookie': `${cookie}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${seguro ? '; Secure' : ''}` }); }
    if (rota === 'GET /painel/estado') return json(res, 200, { ...zap.estado, qr: zap.estado.qr && await QRCode.toDataURL(zap.estado.qr, { margin: 2, width: 560 }), conexoes: login.conexoes(), envios: pedidos.lista() });
    if (rota === 'POST /painel/acao') {
      const { acao, id, modo } = await lerCorpo(req);
      if (acao === 'sim' || acao === 'nao') await pedidos.decidir(String(id), acao === 'sim');
      else if (acao === 'desligar') login.desligar(String(id));
      else if (acao === 'modo') login.trocarModo(String(id), modo);
      else if (acao === 'desconectar') await zap.sair();
      else return json(res, 400, { error: 'ação desconhecida' });
      return json(res, 200, { ok: true });
    }
    return json(res, 404, { error: 'não encontrado' });
  }

  const http = createServer((req, res) => {
    atender(req, res).catch(erro => {
      if (!(erro instanceof ErroOAuth)) log(`[servidor] ${erro.message}`);
      if (res.headersSent) return res.end();
      const status = erro instanceof ErroOAuth ? erro.status : 500;
      if (req.url.startsWith('/autorizar')) return mostrar(res, status, 'Não deu certo', telaErro(erro instanceof ErroOAuth ? erro.message : 'Erro no servidor.'));
      return json(res, status, erro instanceof ErroOAuth ? { error: erro.codigo, error_description: erro.message } : { error: 'server_error' });
    });
  });
  http.requestTimeout = 60_000;
  return {
    http, zap, loja, login, pedidos,
    async fechar() { assistente?.fechar(); zap.fechar(); http.closeAllConnections(); await new Promise(pronto => { http.close(pronto); }); pedidos.fechar(); login.fechar(); loja.fechar(); },
  };
}

function ligarAssistente({ env, pasta, zap, log }) {
  const arquivo = `${pasta}/liberados.json`;
  const liberados = new Set(existsSync(arquivo) ? JSON.parse(readFileSync(arquivo, 'utf8')) : []);
  const codigo = String(randomInt(100_000, 1_000_000));
  let sock; let pronto = false;
  const vivo = { get user() { return sock.user; }, sendMessage: (...args) => sock.sendMessage(...args), relayMessage: (...args) => sock.relayMessage(...args) };
  const nucleo = criarAssistente({
    pasta: `${pasta}/assistente`, ...configuracao(env), onEvent: evento => { if (/failed|error/.test(evento.type)) log(`[assistente] ${evento.type} ${evento.error ?? ''}`); },
    transport: chat => ({ ...createBaileysTransport({ sock: vivo, chat, generateWAMessageFromContent }), typing: () => sock.sendPresenceUpdate('composing', chat) }),
  });
  return {
    codigo,
    ligar(atual) { sock = atual; if (!pronto) { pronto = true; nucleo.recover(); } },
    receber(mensagem, contexto) {
      const evento = readEvent(mensagem, { me: contexto.me, download: item => downloadMediaMessage(item, 'buffer', {}) });
      if (!evento) return;
      if (!liberados.has(evento.actor)) {
        if (evento.group || evento.text?.trim().toLowerCase() !== `entrar ${codigo}`) return;
        liberados.add(evento.actor); writeFileSync(arquivo, JSON.stringify([...liberados]), { mode: 0o600 });
        evento.text = 'Oi! Acabei de entrar. O que você sabe fazer?';
      }
      nucleo.receive(evento);
    },
    fechar: () => nucleo.close(),
  };
}
