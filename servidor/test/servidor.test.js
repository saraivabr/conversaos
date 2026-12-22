import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createHash, randomBytes } from 'node:crypto';
import { mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as pausa } from 'node:timers/promises';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { criarServidor } from '../app.js';
import { lerConteudo } from '../zap.js';

const SENHA = 'uma-senha-de-teste';
const EU = '5511900000000@s.whatsapp.net'; const ANA = '5511911111111@s.whatsapp.net';
const ate = async (certo, ms = 2000) => { const fim = Date.now() + ms; while (!await certo()) { if (Date.now() > fim) assert.fail('esperou demais'); await pausa(5); } };

async function mundo(t, { aceita = true, espera = 400, ligado = true, clock, env = {} } = {}) {
  const pasta = mkdtempSync(join(tmpdir(), 'conversaos-servidor-'));
  const enviadas = []; const w = { aceita, enviadas }; let porta;
  const criarSocket = () => {
    const ev = new EventEmitter();
    const sock = { ev, user: { id: '5511900000000:7@s.whatsapp.net', lid: '99:7@lid' }, end() {}, logout: async () => {},
      onWhatsApp: async numero => numero.startsWith('0') ? [] : [{ jid: `${numero.replace(/^(55\d\d)9(\d{8})$/, '$1$2')}@s.whatsapp.net`, exists: true }],
      async sendMessage(jid, conteudo, opcoes) {
        if (w.cai && jid !== EU) throw new Error('caiu');
        enviadas.push({ jid, texto: conteudo.text, id: opcoes.messageId, citada: opcoes.quoted?.key.id });
        if (w.aceita) setTimeout(() => ev.emit('messages.update', [{ key: { id: opcoes.messageId, remoteJid: jid }, update: { status: 2 } }]), 5);
        return { key: { id: opcoes.messageId } };
      } };
    w.sock = sock;
    if (ligado) setTimeout(() => ev.emit('connection.update', { connection: 'open' }), 0);
    return sock;
  };
  const { createServer } = await import('node:net');
  porta = await new Promise(pronto => { const s = createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => pronto(port)); }); });
  const origem = `http://127.0.0.1:${porta}`;
  const s = criarServidor({ origem, pasta, senha: SENHA, env, log: () => {}, clock, zapOpcoes: { criarSocket, versao: async () => ({ version: [1, 1, 1] }), esperaMs: 80 }, pedidosOpcoes: { esperaMs: espera } });
  await new Promise(pronto => { s.http.listen(porta, '127.0.0.1', pronto); });
  s.zap.ligar();
  if (ligado) await ate(() => s.zap.estado.ligado);
  t.after(async () => { await s.fechar(); rmSync(pasta, { recursive: true, force: true }); });
  let n = 0;
  w.chega = (chat, texto, extra = {}) => w.sock.ev.emit('messages.upsert', { type: 'notify', messages: [{ key: { id: `m${n += 1}`, remoteJid: chat, ...extra.key }, message: { conversation: texto }, messageTimestamp: 1_800_000_000 + n, pushName: extra.nome }] });
  w.codigo = () => /sim (\d{4})/.exec(enviadas.filter(e => e.jid === EU).at(-1)?.texto)?.[1];
  const form = (caminho, dados, headers = {}) => fetch(origem + caminho, { method: 'POST', redirect: 'manual', headers: { origin: origem, 'content-type': 'application/x-www-form-urlencoded', ...headers }, body: new URLSearchParams(dados) });
  return Object.assign(w, { s, origem, pasta, form });
}

const RETORNO = 'http://localhost:4321/callback';
/** Faz o papel do ChatGPT ou do Claude, com o cliente oficial, e do dono, que digita a senha. */
async function conectar(w, modo = 'aprovar', opcoes = {}) {
  let guardado; let cliente; let verificador; let destino;
  const authProvider = { redirectUrl: RETORNO, clientMetadata: { client_name: 'IA de teste', redirect_uris: [RETORNO] }, clientInformation: () => cliente, saveClientInformation: v => { cliente = v; }, tokens: () => guardado, saveTokens: v => { guardado = v; }, redirectToAuthorization: url => { destino = url; }, saveCodeVerifier: v => { verificador = v; }, codeVerifier: () => verificador };
  const url = new URL(`${w.origem}/mcp`);
  const primeiro = new StreamableHTTPClientTransport(url, { authProvider });
  await assert.rejects(new Client({ name: 't', version: '1' }, opcoes).connect(primeiro));
  assert.ok(destino, 'o cliente oficial achou a tela de login sozinho');
  const tela = await (await fetch(destino)).text(); assert.match(tela, /IA de teste/); assert.match(tela, /localhost:4321/);
  const resposta = await w.form('/autorizar', { ...Object.fromEntries(destino.searchParams), modo, senha: SENHA, decisao: 'sim' });
  assert.equal(resposta.status, 303);
  await primeiro.finishAuth(new URL(resposta.headers.get('location')).searchParams);
  const cli = new Client({ name: 't', version: '1' }, opcoes);
  await cli.connect(new StreamableHTTPClientTransport(url, { authProvider }));
  const usar = async (name, args = {}) => { const r = await cli.callTool({ name, arguments: args }); return r.isError ? { erro: r.content[0].text } : JSON.parse(r.content[0].text); };
  return { cli, usar, chaves: () => guardado, cliente: () => cliente, pedidoUrl: destino, codigoUrl: resposta.headers.get('location'), verificador: () => verificador };
}

test('caminho inteiro com o cliente oficial: login, leitura e envio com o sim no WhatsApp', async t => {
  const w = await mundo(t);
  w.chega(ANA, 'Reunião às três?', { nome: 'Ana' });
  const ia = await conectar(w);
  assert.deepEqual((await ia.cli.listTools()).tools.map(f => f.name), ['situacao', 'listar_conversas', 'ler_conversa', 'buscar_mensagens', 'enviar_mensagem', 'conferir_envio']);
  assert.equal((await ia.usar('listar_conversas')).conversas[0].nome, 'Ana');
  assert.equal((await ia.usar('buscar_mensagens', { texto: 'REUNIAO' })).mensagens[0].texto, 'Reunião às três?');
  const envio = ia.usar('enviar_mensagem', { conversa: 'ana', texto: 'Pode ser!' });
  await ate(() => w.codigo());
  assert.equal(w.enviadas.filter(e => e.jid === ANA).length, 0);
  assert.match(w.enviadas[0].texto, /IA de teste[\s\S]*Ana[\s\S]*\+5511911111111[\s\S]*Pode ser!/);
  w.chega(EU, `Sim ${w.codigo()}`, { key: { fromMe: true } });
  const fim = await envio;
  assert.equal(fim.estado, 'enviado'); assert.equal(fim.comprovante.mensagem, w.enviadas.find(e => e.jid === ANA).id);
  assert.equal(w.enviadas.filter(e => e.jid === ANA).length, 1);
});

test('as duas versões do protocolo funcionam', async t => {
  const w = await mundo(t);
  const ia = await conectar(w, 'ler');
  const chamar = (corpo, headers = {}) => fetch(`${w.origem}/mcp`, { method: 'POST', headers: { authorization: `Bearer ${ia.chaves().access_token}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...headers }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, ...corpo }) });
  const velha = await chamar({ method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'x', version: '1' } } });
  assert.equal(velha.status, 200); assert.match(await velha.text(), /2025-06-18/);
  const meta = { _meta: { 'io.modelcontextprotocol/protocolVersion': '2026-07-28', 'io.modelcontextprotocol/clientInfo': { name: 'x', version: '1' }, 'io.modelcontextprotocol/clientCapabilities': {} } };
  const nova = await chamar({ method: 'tools/list', params: meta }, { 'mcp-protocol-version': '2026-07-28', 'mcp-method': 'tools/list' });
  assert.equal(nova.status, 200); assert.match(await nova.text(), /ler_conversa/);
});

test('só outra pessoa, código errado ou a própria IA não aprovam', async t => {
  const w = await mundo(t, { espera: 150 });
  w.chega(ANA, 'oi', { nome: 'Ana' });
  const ia = await conectar(w); const outra = await conectar(w, 'direto');
  const envio = ia.usar('enviar_mensagem', { conversa: ANA, texto: 'x' });
  await ate(() => w.codigo()); const codigo = w.codigo();
  w.chega(ANA, `sim ${codigo}`); w.chega(ANA, `sim ${codigo}`, { key: { fromMe: true } }); w.chega(EU, `sim ${codigo === '1000' ? '1001' : '1000'}`, { key: { fromMe: true } });
  await outra.usar('enviar_mensagem', { conversa: '5511900000000', texto: `sim ${codigo}` });
  const eco = w.enviadas.find(e => e.texto === `sim ${codigo}`); w.chega(EU, eco.texto, { key: { fromMe: true, id: eco.id } });
  assert.equal((await envio).estado, 'esperando');
  assert.equal(w.enviadas.filter(e => e.jid === ANA).length, 0);
  w.chega(EU, `não ${codigo}`, { key: { fromMe: true } });
  const { envio: id } = await envio;
  assert.equal((await ia.usar('conferir_envio', { envio: id })).estado, 'recusado');
  assert.match((await outra.usar('conferir_envio', { envio: id })).erro, /Não conheço/);
});

test('repetir a chamada não manda duas vezes, e sem prova não vira enviado', async t => {
  const w = await mundo(t, { aceita: false }); w.chega(ANA, 'oi');
  const ia = await conectar(w, 'direto');
  const [a, b] = await Promise.all([ia.usar('enviar_mensagem', { conversa: ANA, texto: 'só uma' }), ia.usar('enviar_mensagem', { conversa: ANA, texto: 'só uma' })]);
  assert.equal(w.enviadas.length, 1); assert.equal(a.envio, b.envio);
  const c = await ia.usar('conferir_envio', { envio: a.envio }); assert.equal(c.estado, 'sem_prova');
  w.sock.ev.emit('messages.update', [{ key: { id: w.enviadas[0].id }, update: { status: 3 } }]);
  assert.equal((await ia.usar('conferir_envio', { envio: a.envio })).estado, 'enviado'); assert.equal(w.enviadas.length, 1);
  await ia.usar('enviar_mensagem', { conversa: ANA, texto: 'só uma', repetir: true }); assert.equal(w.enviadas.length, 2);
  w.cai = true; assert.equal((await ia.usar('enviar_mensagem', { conversa: ANA, texto: 'caiu' })).estado, 'sem_prova');
});

test('desconectado falha sem enviar; telefone novo é conferido; nome repetido pergunta', async t => {
  const w = await mundo(t); const ia = await conectar(w, 'direto');
  await ia.usar('enviar_mensagem', { conversa: '+55 (11) 92222-2222', texto: 'oi' }); assert.equal(w.enviadas[0].jid, '551122222222@s.whatsapp.net');
  assert.match((await ia.usar('enviar_mensagem', { conversa: '00000000000', texto: 'oi' })).erro, /não está no WhatsApp/);
  w.chega(ANA, 'a', { nome: 'Zé' }); w.chega('5511933333333@s.whatsapp.net', 'b', { nome: 'Zé' });
  assert.match((await ia.usar('enviar_mensagem', { conversa: 'Zé', texto: 'oi' })).erro, /mais de uma/);
  w.s.zap.estado.ligado = false;
  assert.equal((await ia.usar('enviar_mensagem', { conversa: ANA, texto: 'oi' })).estado, 'falhou'); assert.equal(w.enviadas.length, 1);
});

test('permissão: "só ler" não tem envio, e mudar ou desligar no painel vale na hora', async t => {
  const w = await mundo(t); const ia = await conectar(w, 'ler');
  assert.equal((await ia.cli.listTools()).tools.length, 4);
  const [conexao] = w.s.login.conexoes(); w.s.login.trocarModo(conexao.id, 'aprovar');
  assert.equal((await ia.usar('situacao')).permissao, 'ler, e enviar com a aprovação do dono');
  const acesso = ia.chaves().access_token; w.s.login.desligar(conexao.id);
  assert.equal((await fetch(`${w.origem}/mcp`, { method: 'POST', headers: { authorization: `Bearer ${acesso}` } })).status, 401);
});

test('login: senha, retorno, PKCE, código e renovação', async t => {
  let agora = Date.now(); const w = await mundo(t, { clock: () => agora });
  const registrar = redirect_uris => fetch(`${w.origem}/registrar`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ client_name: '<b>x</b>', redirect_uris }) });
  for (const ruim of ['http://ruim.com/x', 'javascript:alert(1)', 'https://a.com/#x', 'https://u:p@a.com/', 'data:text/html,x']) assert.equal((await registrar([ruim])).status, 400, ruim);
  const app = await (await registrar(['https://claude.ai/api/mcp/auth_callback', 'http://127.0.0.1/cb'])).json();
  const prova = randomBytes(32).toString('base64url'); const desafio = createHash('sha256').update(prova).digest('base64url');
  const base = { response_type: 'code', client_id: app.client_id, redirect_uri: 'https://claude.ai/api/mcp/auth_callback', code_challenge: desafio, code_challenge_method: 'S256', state: 'e"><script>', resource: `${w.origem}/mcp` };
  const ver = p => fetch(`${w.origem}/autorizar?${new URLSearchParams(p)}`, { redirect: 'manual' });
  const tela = await ver(base); const corpo = await tela.text();
  assert.match(tela.headers.get('content-security-policy'), /form-action 'self' https:\/\/claude\.ai;/); assert.doesNotMatch(corpo, /<b>x<\/b>|"><script>/);
  assert.equal((await ver({ ...base, redirect_uri: 'http://127.0.0.1:5555/cb' })).status, 200);
  for (const troca of [{ redirect_uri: 'https://ruim.com/' }, { redirect_uri: 'http://127.0.0.1:5555/outra' }, { client_id: 'x' }]) { const r = await ver({ ...base, ...troca }); assert.equal(r.status, 400); assert.equal(r.headers.get('location'), null); }
  for (const troca of [{ code_challenge_method: 'plain' }, { code_challenge: '' }, { resource: 'https://outro/mcp' }]) assert.match((await ver({ ...base, ...troca })).headers.get('location'), /^https:\/\/claude\.ai.*error=/);
  const sim = (extra = {}, headers) => w.form('/autorizar', { ...base, modo: 'ler', decisao: 'sim', senha: SENHA, ...extra }, headers);
  assert.equal((await sim({ senha: 'errada' })).status, 401); assert.equal((await sim({}, { origin: 'https://ruim.com' })).status, 403); assert.equal((await sim({ modo: 'tudo' })).status, 400);
  assert.match((await sim({ decisao: 'nao', senha: '' })).headers.get('location'), /access_denied/);
  const pegar = async () => { const u = new URL((await sim()).headers.get('location')).searchParams; assert.equal(u.get('iss'), w.origem); assert.equal(u.get('state'), base.state); return u.get('code'); };
  const token = async d => { const r = await w.form('/token', { client_id: app.client_id, ...d }); return { status: r.status, ...await r.json() }; };
  const troca = { grant_type: 'authorization_code', redirect_uri: base.redirect_uri, code_verifier: prova };
  assert.equal((await token({ ...troca, code: await pegar(), code_verifier: 'x' })).error, 'invalid_grant');
  const velho = await pegar(); agora += 61_000; assert.equal((await token({ ...troca, code: velho })).error, 'invalid_grant');
  const code = await pegar(); const um = await token({ ...troca, code }); assert.equal(um.status, 200); assert.ok(w.s.login.quem(um.access_token));
  assert.equal((await token({ ...troca, code })).error, 'invalid_grant'); assert.equal(w.s.login.quem(um.access_token), undefined, 'código copiado derruba a conexão');
  const dois = await token({ ...troca, code: await pegar() }); const renovar = r => token({ grant_type: 'refresh_token', refresh_token: r });
  assert.equal(w.s.login.quem(dois.refresh_token), undefined, 'renovação não serve de acesso');
  agora += 3_601_000; assert.equal(w.s.login.quem(dois.access_token), undefined);
  const tres = await renovar(dois.refresh_token); assert.ok(w.s.login.quem(tres.access_token)); assert.equal((await renovar(dois.refresh_token)).status, 200, 'repetição logo em seguida');
  agora += 61_000; assert.equal((await renovar(dois.refresh_token)).error, 'invalid_grant'); assert.equal(w.s.login.quem(tres.access_token), undefined, 'cópia velha derruba tudo');
  for (let i = 0; i < 25; i += 1) await w.form('/entrar', { senha: 'x' });
  assert.equal((await w.form('/entrar', { senha: SENHA })).status, 429);
});

test('painel: só com login, e as ações só a partir dele', async t => {
  const w = await mundo(t, { ligado: false }); w.sock ?? await ate(() => w.sock);
  assert.equal((await fetch(`${w.origem}/painel/estado`)).status, 401);
  const r = await w.form('/entrar', { senha: SENHA }); const cookie = r.headers.get('set-cookie').split(';')[0]; assert.match(r.headers.get('set-cookie'), /HttpOnly; SameSite=Strict/);
  w.sock.ev.emit('connection.update', { qr: 'abc' });
  assert.match((await (await fetch(`${w.origem}/painel/estado`, { headers: { cookie } })).json()).qr, /^data:image\/png/);
  const acao = origin => fetch(`${w.origem}/painel/acao`, { method: 'POST', headers: { cookie, origin, 'content-type': 'application/json' }, body: '{"acao":"desligar","id":"x"}' });
  assert.equal((await acao(w.origem)).status, 200); assert.equal((await acao('https://ruim.com')).status, 403);
  for (const nome of readdirSync(w.pasta).filter(n => n.endsWith('.sqlite'))) assert.equal(statSync(join(w.pasta, nome)).mode & 0o077, 0, nome);
});

test('número e LID viram uma conversa; edição e apagada mudam o texto; nome da agenda vale mais', async t => {
  const w = await mundo(t); const { loja } = w.s;
  w.chega('77@lid', 'primeira', { nome: 'Aninha' }); w.chega(ANA, 'segunda'); w.chega('77@lid', 'terceira', { key: { remoteJidAlt: ANA } });
  assert.equal(loja.conversas().length, 1); assert.equal(loja.ler({ conversa: '77@lid' }).length, 3);
  w.sock.ev.emit('contacts.upsert', [{ id: '77@lid', name: 'Ana Souza' }]); w.chega(ANA, 'x', { nome: 'Outro' }); assert.equal(loja.nomeDe(ANA), 'Ana Souza');
  w.sock.ev.emit('messages.update', [{ key: { id: 'm1' }, update: { message: { editedMessage: { message: { conversation: 'corrigida' } } } } }, { key: { id: 'm2' }, update: { message: null } }]);
  assert.deepEqual(loja.ler({ conversa: ANA }).slice(0, 2).map(m => m.texto), ['corrigida', '[mensagem apagada]']);
  assert.deepEqual(loja.buscar({ texto: '%' }), []);
  assert.deepEqual(lerConteudo({ imageMessage: { caption: 'nota' } }), { tipo: 'foto', texto: '[foto] nota' }); assert.equal(lerConteudo({ protocolMessage: {} }), undefined);
});

test('fora de casa sem HTTPS, ele se recusa a ligar', () => {
  assert.throws(() => criarServidor({ origem: 'http://exemplo.com', pasta: '/nao-usa' }), /HTTPS/); assert.throws(() => criarServidor({ origem: 'https://exemplo.com/', pasta: '/nao-usa' }), /barra/);
});
