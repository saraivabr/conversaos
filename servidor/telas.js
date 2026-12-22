// As telas do dono. Nada de fora entra sem passar por html().
const html = valor => String(valor ?? '').replace(/[&<>"']/g, letra => `&#${letra.charCodeAt(0)};`);

const ESTILO = `
:root{--tinta:#061240;--azul:#2c7df7;--ceu:#eaf4ff;--linha:#cfe0f5;--calmo:#4a5a80;--papel:#fff;color-scheme:light}
*{box-sizing:border-box}[hidden]{display:none!important}
body{margin:0;background:var(--ceu);color:var(--tinta);font:17px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
main{max-width:720px;margin:0 auto;padding:32px 20px 80px}
header{display:flex;align-items:center;gap:12px;margin-bottom:28px}header img{width:44px;height:44px}header b{font-size:21px;letter-spacing:-.01em}header form{margin-left:auto}
h1{font-size:clamp(28px,6vw,38px);line-height:1.12;letter-spacing:-.025em;margin:0 0 10px;text-wrap:balance}h2{font-size:20px;margin:0 0 6px}
p{margin:0 0 14px}.calmo{color:var(--calmo)}section{background:var(--papel);border-radius:18px;padding:24px;margin:18px 0}
label{display:block;font-weight:600;margin:14px 0 6px}input[type=password],select{width:100%;font:inherit;padding:12px 14px;border:1.5px solid var(--linha);border-radius:12px;background:#fff;color:inherit}
button{font:inherit;font-weight:650;min-height:44px;padding:9px 18px;border-radius:12px;border:1.5px solid var(--linha);background:#fff;color:var(--tinta);cursor:pointer}button:hover{border-color:var(--azul)}
button.sim{background:#1d63d8;border-color:#1d63d8;color:#fff}button.sim:hover{background:#1552ba}:focus-visible{outline:3px solid #7fb4ff;outline-offset:2px}
.opcao{display:flex;gap:12px;align-items:flex-start;border:1.5px solid var(--linha);border-radius:14px;padding:14px;margin:10px 0;font-weight:400;cursor:pointer}.opcao:has(:checked){border-color:var(--azul);background:#f3f8ff}.opcao input{margin-top:6px;accent-color:var(--azul)}
.linha{display:flex;gap:10px;align-items:center;flex-wrap:wrap}.linha code{flex:1;min-width:0}code{background:var(--ceu);border-radius:9px;padding:9px 12px;overflow-wrap:anywhere;font-size:15px}
#qr{display:block;width:min(280px,100%);image-rendering:pixelated;margin:14px 0}.item{border-top:1px solid var(--linha);padding:16px 0}.item:first-child{border:0}.item blockquote{margin:8px 0;padding:10px 14px;background:var(--ceu);border-radius:12px;white-space:pre-wrap;overflow-wrap:anywhere}
.item select{width:auto;padding:9px 12px}.erro{background:#fff0ee;color:#8c1d12;border-radius:12px;padding:12px 14px}details{border-top:1px solid var(--linha);padding:12px 0}summary{cursor:pointer;font-weight:600}ol{padding-left:22px;margin:10px 0}
`;

export function pagina({ titulo, corpo, script, nonce }) {
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${html(titulo)}</title><link rel="icon" href="/simbolo.svg"><style nonce="${nonce}">${ESTILO}</style></head><body><main>${corpo}</main>${script ? `<script nonce="${nonce}">${script}</script>` : ''}</body></html>`;
}
const topo = (extra = '') => `<header><img src="/simbolo.svg" alt=""><b>ConversaOS</b>${extra}</header>`;
const alerta = erro => erro ? `<p class="erro" role="alert">${html(erro)}</p>` : '';

export const telaEntrar = erro => `${topo()}<h1>Seu WhatsApp, na sua IA.</h1><p class="calmo">Este servidor é seu. Entre para conectar.</p><section>${alerta(erro)}<form method="post" action="/entrar"><label for="senha">Senha do painel</label><input id="senha" name="senha" type="password" autocomplete="current-password" required autofocus><p></p><button class="sim">Entrar</button></form></section>`;
export const telaErro = mensagem => `${topo()}<h1>Não deu certo</h1><section><p>${html(mensagem)}</p></section>`;

const PERMISSOES = {
  aprovar: ['Ler, e enviar com o meu sim', 'Cada mensagem chega no seu WhatsApp para você aprovar antes.'],
  ler: ['Só ler', 'Nunca envia nada.'],
  direto: ['Ler e enviar direto', 'Envia sem perguntar aqui. Uma mensagem maliciosa pode tentar enganar a IA.'],
};
export function telaAutorizar({ app, pedido, erro }) {
  const campos = ['response_type', 'client_id', 'redirect_uri', 'code_challenge', 'code_challenge_method', 'state', 'resource', 'scope'].filter(nome => pedido[nome]).map(nome => `<input type="hidden" name="${nome}" value="${html(pedido[nome])}">`).join('');
  const local = app.retorno.protocol === 'http:';
  return `${topo()}<h1>Conectar ${html(app.nome)} ao seu WhatsApp?</h1>
  <p>Depois de autorizar, você volta para <b>${html(app.retorno.host || app.retorno.protocol)}</b>.${local ? ' É um programa no seu computador: só continue se foi você que abriu.' : ' Só continue se foi você que pediu.'}</p>
  <section>${alerta(erro)}<form method="post" action="/autorizar">${campos}<h2>O que ele pode fazer</h2>
  ${Object.entries(PERMISSOES).map(([modo, [nome, frase]], i) => `<label class="opcao"><input type="radio" name="modo" value="${modo}"${i ? '' : ' checked'}><span><b>${nome}</b><br><span class="calmo">${frase}</span></span></label>`).join('')}
  <p class="calmo">Nas três opções, as conversas que ele ler vão para a empresa dona dessa IA, incluindo o que outras pessoas escreveram.</p>
  <label for="senha">Senha do painel</label><input id="senha" name="senha" type="password" autocomplete="current-password" required><p></p>
  <div class="linha"><button class="sim" name="decisao" value="sim">Conectar</button><button name="decisao" value="nao" formnovalidate>Agora não</button></div></form></section>`;
}

export const telaPainel = ({ endereco, codigo }) => `${topo('<form method="post" action="/sair"><button>Sair</button></form>')}
<h1 id="titulo">Carregando…</h1><p class="calmo" id="frase"></p>
<section id="ligar" hidden><h2>Leia com o seu celular</h2><ol><li>Abra o WhatsApp no celular.</li><li>Toque em <b>Aparelhos conectados</b> e em <b>Conectar aparelho</b>.</li><li>Aponte para o código abaixo.</li></ol><img id="qr" alt="Código QR para conectar o WhatsApp"><p class="calmo">Esta ligação não é a oficial da Meta e pode levar ao bloqueio do número. Nunca use para disparo em massa.</p></section>
<section id="aprovar" hidden><h2>Esperando o seu sim</h2><div id="pedidos"></div></section>
<section><h2>Ligue na sua IA</h2><p>Cole este endereço onde ela pedir um servidor MCP:</p><div class="linha"><code id="endereco">${html(endereco)}</code><button id="copiar" type="button">Copiar</button></div><p></p>
<details><summary>ChatGPT</summary><p>No site, abra <b>chatgpt.com/plugins</b>, toque em <b>+</b> e em <b>Add custom MCP server</b>. Cole o endereço e escolha OAuth. O acesso depende do seu plano e das regras da sua conta.</p></details>
<details><summary>Claude</summary><p>Em Configurações → Conectores, adicione um conector personalizado com o endereço acima.</p></details>
<details><summary>Claude Code</summary><p><code>claude mcp add --transport http whatsapp ${html(endereco)}</code></p><p>Depois, digite <code>/mcp</code> e autorize.</p></details>
<details><summary>Codex</summary><p><code>codex mcp add whatsapp --url ${html(endereco)}</code></p><p><code>codex mcp login whatsapp</code></p></details></section>
<section><h2>Quem está conectado</h2><div id="conexoes"></div></section>
<section><h2>Últimos envios</h2><div id="envios"></div></section>
${codigo ? `<section><h2>Assistente no WhatsApp</h2><p>Quem mandar <code>entrar ${html(codigo)}</code> para este número conversa com o assistente.</p></section>` : ''}
<section id="desligar" hidden><h2>Desconectar o WhatsApp</h2><p class="calmo">As conversas guardadas continuam no servidor.</p><button type="button" data-acao="desconectar">Desconectar</button></section>`;

export const SCRIPT = `
const $=id=>document.getElementById(id);let antes='';
const el=(tag,texto,classe)=>{const e=document.createElement(tag);if(texto!==undefined)e.textContent=texto;if(classe)e.className=classe;return e};
const botao=(texto,acao,id,classe)=>{const b=el('button',texto,classe);b.type='button';b.dataset.acao=acao;b.dataset.id=id;return b};
const hora=q=>new Date(q).toLocaleString('pt-BR',{dateStyle:'short',timeStyle:'short'});
const nomes={esperando:'Esperando você',enviado:'Enviado, com comprovante',falhou:'Não foi enviado',sem_prova:'Sem prova de que chegou',enviando:'Enviando',recusado:'Você recusou',venceu:'Venceu sem resposta',cancelado:'Cancelado'};
const modos={ler:'Só ler',aprovar:'Ler, e enviar com o meu sim',direto:'Ler e enviar direto'};
function lista(alvo,itens,vazio,montar){alvo.replaceChildren(...(itens.length?itens.map(i=>{const d=el('div',undefined,'item');montar(d,i);return d}):[el('p',vazio,'calmo')]))}
async function atualizar(){
  let r;try{r=await fetch('/painel/estado')}catch{$('frase').textContent='Sem conexão com o servidor.';return}
  if(r.status===401){location.reload();return}
  const texto=await r.text();if(texto===antes||(document.activeElement&&document.activeElement.tagName==='SELECT'))return;antes=texto;const e=JSON.parse(texto);
  $('titulo').textContent=e.ligado?'Seu WhatsApp está no ar.':e.qr?'Falta ligar o seu WhatsApp.':'Conectando…';
  $('frase').textContent=e.ligado?'Número +'+e.numero:e.saiu?'O aparelho foi desconectado. Leia o código de novo.':'';
  $('ligar').hidden=!e.qr;if(e.qr)$('qr').src=e.qr;$('desligar').hidden=!e.ligado;
  const abertos=e.envios.filter(p=>p.estado==='esperando');$('aprovar').hidden=!abertos.length;
  lista($('pedidos'),abertos,'',(d,p)=>{d.append(el('b',p.app+' → '+p.para),el('div',p.conversa.split('@')[0],'calmo'),el('blockquote',p.texto));const l=el('div',undefined,'linha');l.append(botao('Pode mandar','sim',p.envio,'sim'),botao('Agora não','nao',p.envio));d.append(l)});
  lista($('envios'),e.envios.filter(p=>p.estado!=='esperando'),'Nenhum envio ainda.',(d,p)=>{d.append(el('b',p.para),el('div',(nomes[p.estado]||p.estado)+' · '+p.app+' · '+hora(p.quando),'calmo'),el('blockquote',p.texto))});
  lista($('conexoes'),e.conexoes,'Nenhuma IA conectada ainda.',(d,c)=>{d.append(el('b',c.nome),el('div','Usou pela última vez em '+hora(c.uso),'calmo'));const l=el('div',undefined,'linha');const s=el('select');s.setAttribute('aria-label','Permissão de '+c.nome);s.dataset.id=c.id;for(const m in modos){const o=el('option',modos[m]);o.value=m;o.selected=m===c.modo;s.append(o)}l.append(s,botao('Desligar','desligar',c.id));d.append(l)});
}
async function mandar(corpo){await fetch('/painel/acao',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(corpo)});antes='';await atualizar()}
document.addEventListener('click',async ev=>{const b=ev.target.closest('[data-acao]');if(!b)return;
  if(['desconectar','desligar'].includes(b.dataset.acao)&&!b.dataset.certeza){b.dataset.certeza='1';b.textContent='Toque de novo para confirmar';return}
  b.disabled=true;await mandar({acao:b.dataset.acao,id:b.dataset.id});b.disabled=false});
document.addEventListener('change',ev=>{if(ev.target.matches('select[data-id]')){const {value}=ev.target,{id}=ev.target.dataset;ev.target.blur();mandar({acao:'modo',id,modo:value})}});
$('copiar').addEventListener('click',async()=>{await navigator.clipboard.writeText($('endereco').textContent);$('copiar').textContent='Copiado'});
atualizar();setInterval(atualizar,2000);
`;
