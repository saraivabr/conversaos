import { resolve } from 'node:path';
import { criarServidor } from './app.js';

const { DOMINIO, PORTA = '8080', DADOS = './dados', CONVERSAOS_SENHA } = process.env;
const origem = DOMINIO ? `https://${DOMINIO}` : `http://localhost:${PORTA}`;
const servidor = criarServidor({ origem, pasta: resolve(DADOS), senha: CONVERSAOS_SENHA });
servidor.http.listen(Number(PORTA), process.env.ESCUTAR ?? '127.0.0.1', () => { console.log(`Painel: ${origem}\nMCP:    ${origem}/mcp`); servidor.zap.ligar(); });
for (const sinal of ['SIGINT', 'SIGTERM']) process.on(sinal, () => { servidor.fechar().finally(() => process.exit(0)); });
