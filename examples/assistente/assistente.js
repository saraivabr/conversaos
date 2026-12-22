// O assistente de exemplo: o mesmo nas duas portas, terminal e WhatsApp.
import { createKernel } from '../../src/index.js';
import { createLocalFileAdapters } from '../../src/adapters/local-files.js';
import { createChatModel, createTranscriber } from '../../src/models/openai.js';

export function configuracao(env = process.env) {
  const { CONVERSAOS_URL: baseUrl, CONVERSAOS_MODELO: model, CONVERSAOS_CHAVE: apiKey, CONVERSAOS_MODELO_AUDIO: audio } = env;
  if (!baseUrl || !model) {
    throw new Error(`Falta dizer qual IA usar. Exemplo com o Ollama, grátis, na sua máquina:

  CONVERSAOS_URL=http://localhost:11434/v1 CONVERSAOS_MODELO=qwen3 npm start

Vale qualquer serviço no formato da OpenAI. Se ele pedir chave, use CONVERSAOS_CHAVE.`);
  }
  return { model: createChatModel({ baseUrl, model, apiKey }), ears: audio ? { audio: createTranscriber({ baseUrl, apiKey, model: audio }) } : {} };
}

/** Uma ferramenta de verdade: cria o arquivo, relê e devolve a prova. Troque pelas suas. */
export function ferramentas(pasta) {
  const local = createLocalFileAdapters({ outputDirectory: pasta })['local.checklist'];
  const como = metodo => ({ action }) => local[metodo]({ action: { ...action, type: 'local.checklist', args: { title: action.args.titulo, items: action.args.itens } } });
  return [{
    name: 'criar_lista', description: 'Cria um arquivo com uma lista de tarefas para marcar.', label: args => `criar a lista ${args.titulo}`,
    parameters: { type: 'object', additionalProperties: false, required: ['titulo', 'itens'], properties: { titulo: { type: 'string', minLength: 1, maxLength: 100 }, itens: { type: 'array', minItems: 1, maxItems: 30, items: { type: 'string', minLength: 1, maxLength: 200 } } } },
    execute: como('execute'), reconcile: como('reconcile'),
  }];
}

export function criarAssistente({ pasta, ...opcoes }) {
  return createKernel({ databasePath: `${pasta}/conversas.sqlite`, tools: ferramentas(`${pasta}/listas`), ...opcoes });
}
