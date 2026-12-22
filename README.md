<p align="center">
  <img src="docs/assets/conversa.gif" width="100%" alt="ConversaOS. Pediu. Viu andar. Chegou pronto. Uma pessoa pede no WhatsApp para organizar os pedidos de amanhã, escolhe o formato, vê um pão andar até a cesta enquanto o trabalho acontece e recebe o arquivo pronto.">
</p>

<p align="center">
  <a href="https://github.com/saraivabr/conversaos/actions/workflows/test.yml"><img src="https://github.com/saraivabr/conversaos/actions/workflows/test.yml/badge.svg" alt="Testes"></a>
  <img src="https://img.shields.io/badge/licen%C3%A7a-MIT-1F6BFF" alt="Licença MIT">
  <img src="https://img.shields.io/badge/node-%E2%89%A5%2022.14-0B1F4B" alt="Node.js 22.14 ou mais novo">
  <img src="https://img.shields.io/badge/depend%C3%AAncias-zero-1F6BFF" alt="Zero dependências">
</p>

<p align="center">
  <a href="#veja-funcionando">Veja funcionando</a> ·
  <a href="#como-funciona">Como funciona</a> ·
  <a href="#ponha-no-seu-projeto">Ponha no seu projeto</a> ·
  <a href="#crie-a-sua-voz">Crie a sua voz</a> ·
  <a href="README.en.md">English</a>
</p>

---

A pessoa manda "faz isso pra mim". Sua IA some por dois minutos. A pessoa manda "oi?". Aí chega um "pronto!", e o arquivo não existe.

**O ConversaOS cuida desse meio do caminho.** Ele mostra o trabalho andando, pergunta na hora certa e só diz que terminou quando tem como provar. O cérebro continua sendo o modelo de IA que você já usa.

## Veja funcionando

Sem WhatsApp, sem internet e sem chave de API:

```bash
git clone https://github.com/saraivabr/conversaos.git
cd conversaos
npm run demo
```

Uma conversa inteira roda no terminal e cria um arquivo de verdade no seu computador.

Quer ver no celular? O [roteiro no WhatsApp](examples/whatsapp/README.md) mostra cada peça em nove testes, com um número de teste.

## O que ele faz quando dá errado

Quando tudo dá certo, qualquer bot parece bom. A diferença aparece aqui:

| Aconteceu isto | O ConversaOS |
|---|---|
| A tarefa é rápida | responde direto, sem balão de progresso |
| Uma etapa falhou | avisa que parou e nunca mostra como concluída |
| A mensagem pode não ter chegado | não manda outra por cima |
| A pessoa tocou duas vezes no botão | devolve a mesma ação, sem repetir |
| O servidor caiu no meio de um pagamento | marca como "não sei" e não repete; você manda procurar a prova |
| O modelo diz que terminou, mas não há comprovante | não confirma |

Essas regras são testadas a cada mudança, inclusive com 1.000 tarefas aleatórias cheias de queda, recusa e trava.

## Como funciona

```mermaid
flowchart LR
  A["💬 Pedido"] --> B["🧠 Sua IA"]
  B --> C["☑️ Menu<br/>a pessoa escolhe"]
  C --> D["⚙️ Ação<br/>executa uma vez"]
  D --> E{"Tem<br/>comprovante?"}
  E -->|sim| F["🏠 Chegou"]
  E -->|não sei| G["🔎 Procura a prova"]
  G --> E
  D -.-> P["📦 Painel<br/>mostra andando"]
```

São quatro peças. Use todas ou só a que faltar no seu projeto:

- **Painel:** um balão por tarefa, sempre o mesmo, editado no lugar.
- **Menu:** botões ou lista. O toque volta só com identificadores, e a ação sai do seu servidor.
- **Ação:** fica salva em SQLite, sobrevive a uma queda e só se confirma com comprovante.
- **Persona:** o nome, as falas e os emojis, em um arquivo JSON.

## Ponha no seu projeto

Ainda não está no npm. Instale pelo GitHub:

```bash
npm install github:saraivabr/conversaos
```

### Mostre o trabalho andando

`sock` é a sua conexão do [Baileys](https://github.com/WhiskeySockets/Baileys) e `chat` é a conversa.

```js
import { createProgressPanel } from 'conversaos';
import { createBaileysTransport } from 'conversaos/baileys';

const { send, edit } = createBaileysTransport({ sock, chat });
const panel = createProgressPanel({ send, edit });

panel.setPlan([
  { id: 'ler', label: 'ler os documentos' },
  { id: 'montar', label: 'montar a planilha', category: 'create' },
]);

panel.stepStart('ler');
await lerDocumentos();
panel.stepEnd('ler');

panel.stepStart('montar');
await montarPlanilha();
panel.stepEnd('montar');

await panel.finish('done', { result: 'Planilha com 80 linhas pronta' });
```

Usa outro canal? Basta uma função que envia e uma que edita:

```js
const panel = createProgressPanel({
  send: async texto => ({ id: await meuCanal.enviar(texto) }),
  edit: (texto, { id }) => meuCanal.editar(id, texto),
});
```

### Faça uma vez só, com prova

```js
import { ActionService } from 'conversaos';

const actions = new ActionService({
  databasePath: 'dados/acoes.sqlite',
  adapters: {
    'nota.criar': {
      async execute({ action, idempotencyKey }) {
        const nota = await criarNota(action.args, idempotencyKey);
        return { status: 'confirmed', receipt: { id: nota.id } };
      },
    },
  },
});

// Estes quatro vêm do seu login, nunca do modelo nem da mensagem.
const scope = {
  tenantId: 'loja-1', profileId: 'vendas',
  accountId: 'whatsapp', actorId: 'cliente-7',
};

const pronta = actions.prepare({
  scope, taskId: 'pedido-42', stepId: 'nota',
  type: 'nota.criar', args: { valor: 120 },
});
const feita = await actions.execute({
  scope, actionId: pronta.id, expectedRevision: pronta.revision,
});

console.log(feita.status, feita.receipt); // confirmed { id: ... }
```

Devolveu `confirmed` sem comprovante? Vira `unknown`. O [guia de menus e ações](docs/CONTRATO.md) mostra o caminho completo, do toque à prova.

## Crie a sua voz

A mesma tarefa, em três jeitos de falar:

<p align="center">
  <img src="docs/assets/vozes.png" width="100%" alt="A mesma tarefa em três vozes. Neutra: um martelo anda até a casa. Dona Farinha: um pão anda até a cesta. Modo sério: só o texto, sem emoji.">
</p>

A persona é um JSON. Copie a [padaria](personas/padaria.json), troque os emojis e as frases, e pronto: [como criar uma persona](docs/PERSONAS.md).

## Quando não usar

- **Para disparo em massa.** Não é para isso, e ainda queima o seu número.
- **Se você só responde perguntas.** Sem tarefa demorada, ele não tem o que mostrar.
- **Se você precisa da API oficial do WhatsApp hoje.** A ligação pronta usa o Baileys, que não é oficial e pode levar a bloqueio. Leia [SECURITY.md](SECURITY.md) antes.

## De onde veio

O ConversaOS nasceu dentro do [Jesus](https://eijesus.com), criado por [Fellipe Saraiva](https://saraiva.ai): você pede no WhatsApp, o Jesus resolve. Foi ali que apareceram os problemas que este motor trata.

Aqui está o motor, reescrito para funcionar com qualquer persona. A voz e os dados do Jesus não fazem parte do repositório. O projeto também não tem relação com outras empresas de nome parecido.

## Em que pé está

Versão 0.1: funciona, mas a interface ainda pode mudar.

- [x] Painel, menus, ações, personas e ligação com o Baileys
- [ ] Plugin para o OpenClaw
- [ ] API oficial do WhatsApp
- [ ] Voz

A aparência dos botões e das listas muda conforme o celular e a versão do WhatsApp. Teste no seu antes de depender deles.

## Venha junto

Criar uma persona é o jeito mais fácil de começar: é só um JSON e não precisa saber programar. Uma pizzaria? Um escritório de contabilidade? Uma oficina?

Veja o [guia de contribuição](CONTRIBUTING.md) ou [abra uma issue](https://github.com/saraivabr/conversaos/issues) contando onde a sua IA some no meio da conversa.

---

<p align="center"><a href="LICENSE">Licença MIT</a> · Feito no Brasil 🇧🇷</p>
