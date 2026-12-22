# O núcleo

É a parte que conversa: recebe a mensagem, entende, usa ferramentas, pede licença, responde e volta de uma queda. É código próprio, sem dependências, em [`src/kernel.js`](../src/kernel.js).

## Converse agora, sem celular

Você precisa de uma IA no formato da OpenAI que saiba usar ferramentas. Exemplo com um modelo local no Ollama:

```bash
CONVERSAOS_URL=http://localhost:11434/v1 CONVERSAOS_MODELO=qwen3 npm start
```

Se o serviço pedir chave, use `CONVERSAOS_CHAVE`. No WhatsApp, siga o [guia do assistente](../examples/whatsapp/README.md#converse-com-o-assistente).

## Ligue no seu sistema

```js
import { createKernel } from 'conversaos';
import { createChatModel } from 'conversaos/openai';

const kernel = createKernel({
  databasePath: 'dados/conversas.sqlite',
  model: createChatModel({ baseUrl: process.env.IA_URL, apiKey: process.env.IA_CHAVE, model: process.env.IA_MODELO }),
  transport: chat => ({
    send: async texto => ({ id: await meuCanal.enviar(chat, texto) }),
    edit: (texto, { id }) => meuCanal.editar(chat, id, texto),
    sendMenu: menu => meuCanal.enviarMenu(chat, menu),
  }),
  tools: [{
    name: 'pagar',
    description: 'Paga um fornecedor.',
    label: ({ nome, valor }) => `pagar R$ ${valor} para ${nome}`,
    parameters: {
      type: 'object', required: ['nome', 'valor'],
      properties: { nome: { type: 'string' }, valor: { type: 'number', minimum: 0.01 } },
    },
    approval: ({ valor }) => valor > 100,
    async execute({ args, idempotencyKey }) {
      const pagamento = await banco.pagar(args, idempotencyKey);
      return { status: 'confirmed', receipt: { id: pagamento.id } };
    },
    async reconcile({ idempotencyKey }) {
      const pagamento = await banco.buscar(idempotencyKey);
      return pagamento
        ? { status: 'confirmed', receipt: { id: pagamento.id } }
        : { status: 'unknown', error: { message: 'Pagamento não encontrado.' } };
    },
  }],
});

kernel.recover(); // uma vez, depois de conectar
kernel.receive({ id: 'msg-1', chat: 'conversa-1', actor: 'pessoa-1', text: 'paga a Ana' });
```

`id`, `chat` e `actor` vêm da sua conexão, nunca do texto nem do modelo.

## As regras

| Situação | O que o núcleo faz |
|---|---|
| Cinco mensagens seguidas | espera 1,2 segundo de silêncio e trata tudo junto |
| Mudança de ideia no meio | não começa o que ainda não começou e mostra a correção ao modelo |
| "Para" | interrompe na hora, limpa a fila e conta o que já tinha começado |
| Ferramenta que age | pede aprovação, a menos que você diga `approval: false` ou crie uma regra |
| Ferramenta que só consulta | marque `read: true`: roda sem pedir e sem comprovante |
| Botão que não aparece | responder "sim", "2" ou o nome da opção também vale |
| Ação sem prova | procura a prova com `reconcile`; se não achar, avisa a pessoa, mesmo que o modelo diga que deu certo |
| Queda | retoma do ponto em que parou e nunca repete uma ação que pode ter acontecido |
| Grupo | só responde quando chamado, e só quem pediu aprova |

Já vêm prontas: `perguntar`, `lembrar`, `esquecer`, `agendar`, `ver_agendados`, `desmarcar` e `conferir_acao`.

## Ouvir áudio, foto e documento

`ears` recebe uma função por tipo, que devolve texto:

```js
import { createTranscriber } from 'conversaos/openai';

ears: { audio: createTranscriber({ baseUrl, apiKey, model: 'whisper-1' }) }
```

Sem a função, o modelo fica sabendo que chegou um arquivo que ele não consegue abrir.

## Já testado com uma IA de verdade

Em 22/12/2026, com o Qwen3 4B rodando em um Mac: juntou três mensagens, pediu licença, criou o arquivo, lembrou de um fato depois de reiniciar, agendou e aceitou uma correção no meio do pedido. É uma conversa só, com texto, no terminal: não mede a qualidade do modelo nem prova o WhatsApp.

## Limites de hoje

- **Um processo por banco.** Dois núcleos no mesmo arquivo atenderiam a mesma pessoa duas vezes.
- **A última resposta pode se perder.** Se o servidor cair no instante do envio, o núcleo não repete, porque não sabe se ela chegou.
- **O modelo ainda pode entender errado.** O núcleo garante licença e prova, não que a interpretação esteja certa.
- **"Esquecer" apaga o fato da memória**, mas a conversa em que ele foi dito continua no banco.
- **As conversas ficam no seu disco sem criptografia** e vão para a IA que você escolher.
