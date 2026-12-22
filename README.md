<p align="center">
  <img src="docs/assets/conversa.gif" width="100%" alt="ConversaOS. O futuro da tecnologia não é um app. É conversar. Uma pessoa pede no WhatsApp para organizar os pedidos de amanhã, escolhe o formato, vê um pão andar até a cesta enquanto o trabalho acontece e recebe o arquivo com o comprovante.">
</p>

<p align="center">
  <a href="https://github.com/saraivabr/conversaos/actions/workflows/test.yml"><img src="https://github.com/saraivabr/conversaos/actions/workflows/test.yml/badge.svg" alt="Testes"></a>
  <img src="https://img.shields.io/badge/licen%C3%A7a-MIT-1E6FEF" alt="Licença MIT">
  <img src="https://img.shields.io/badge/node-%E2%89%A5%2022.14-061240" alt="Node.js 22.14 ou mais novo">
  <img src="https://img.shields.io/badge/depend%C3%AAncias-zero-1E6FEF" alt="Zero dependências">
</p>

<p align="center">
  <a href="MANIFESTO.md"><b>Manifesto</b></a> ·
  <a href="docs/SISTEMA.md"><b>O sistema por dentro</b></a> ·
  <a href="#dá-para-confiar">O teste</a> ·
  <a href="#veja-funcionando">Veja funcionando</a> ·
  <a href="#como-funciona">Como funciona</a> ·
  <a href="#ponha-no-seu-projeto">Ponha no seu projeto</a> ·
  <a href="#crie-a-sua-voz">Crie a sua voz</a> ·
  <a href="README.en.md">English</a>
</p>

---

# O futuro da tecnologia não é um app. É conversar.

**Conheça o ConversaOS, um sistema operacional conversacional.**

Primeiro, a gente decorou comandos. Depois, aprendeu a clicar. Depois, a tocar na tela e a baixar um app para cada coisa: um para pedir, um para pagar, um para agendar, um para reclamar dos outros.

Em cada um, a mesma história: criar conta, lembrar a senha, achar o botão. **Por décadas, foi a gente que aprendeu a língua da máquina.**

Agora é a vez dela.

Conversar é a única interface que ninguém precisa aprender. Sua avó já sabe usar. Seu cliente já está com ela aberta. Você só diz o que quer.

## Mas conversa sozinha não faz nada

Um chat responde. Um sistema operacional **faz acontecer**: recebe o pedido, põe para rodar, mostra o andamento, pede permissão e entrega.

O ConversaOS traz isso para dentro da conversa:

| No computador | No ConversaOS |
|---|---|
| A tela | a conversa, no WhatsApp que a pessoa já usa |
| Os menus | botões e listas que aparecem na hora da escolha |
| A barra de progresso | um balão que anda enquanto o trabalho acontece |
| "Deseja permitir?" | a pessoa aprova antes, na própria conversa |
| Os programas | as ações que você conecta: criar, enviar, agendar, cobrar |
| O tema | a persona, com o nome, o jeito e os emojis que você escolher |
| O registro do sistema | o comprovante do que foi feito |

O cérebro é o modelo de IA que você já usa. O ConversaOS é o que transforma a fala dele em trabalho feito.

> ### Menos apps. Mais conversa. Tudo feito.
> Leia o [manifesto](MANIFESTO.md).

## Dá para confiar?

Se a conversa vai ser o sistema, "pronto" precisa ser verdade. Por isso o ConversaOS só confirma uma ação com comprovante, e a régua é pública:

| Situação | [Robô ingênuo](examples/teste/robo-ingenuo.js) | ConversaOS |
|---|:---:|:---:|
| Deu certo: mostra o comprovante | ❌ | ✅ |
| Deu errado: diz que falhou | ❌ | ✅ |
| Falhou calado: não diz "pronto" | ❌ | ✅ |
| Toque duplo: faz uma vez só | ❌ | ✅ |
| A resposta se perdeu: não repete | ❌ | ✅ |
| Reiniciou no meio: volta sem repetir | ❌ | ✅ |
| Achar a prova: procura antes de confirmar | ❌ | ✅ |
| **Nota** | **0 de 7** | **7 de 7** |

O robô ingênuo é um exemplo nosso, com os erros mais fáceis de cometer. Rode o mesmo teste no seu sistema:

```bash
npm run comprovante -- ./meu-sistema.js
```

[Como testar a sua, e o que a nota não mede](docs/TESTE-DO-COMPROVANTE.md).

Por que isso importa: em [um estudo com 12 modelos](https://arxiv.org/abs/2609.20812), os agentes pularam arquivos que deveriam ler em **67,9%** das execuções. Nessas, a resposta final passou a impressão errada em **80,4%** das vezes.

## Veja funcionando

Sem WhatsApp, sem internet e sem chave de API:

```bash
git clone https://github.com/saraivabr/conversaos.git
cd conversaos
npm run demo
```

Uma conversa inteira roda no terminal e cria um arquivo de verdade no seu computador.

Quer ver no celular? O [roteiro no WhatsApp](examples/whatsapp/README.md) mostra cada peça em nove testes, com um número de teste.

## Ligue o seu WhatsApp ao ChatGPT, ao Claude e ao Codex

Coloque o ConversaOS no seu servidor, leia o QR code e cole um endereço na sua IA. Ele fica online: nada precisa estar ligado no seu computador.

```bash
git clone https://github.com/saraivabr/conversaos.git
cd conversaos/servidor
echo "DOMINIO=zap.seudominio.com" > .env
docker compose up -d --build
```

Depois é só pedir: *"o que a Ana me perguntou hoje? Responde que sim."* A mensagem só sai quando você aprova, no seu próprio WhatsApp. [Guia completo](servidor/README.md).

A ligação não é a oficial da Meta e pode levar ao bloqueio do número: comece com um número de teste.

## Converse com ele

O núcleo é nosso, sem depender de outro sistema de agentes. Escolha uma IA no formato da OpenAI que saiba usar ferramentas e converse pelo terminal. Com um modelo local no Ollama:

```bash
CONVERSAOS_URL=http://localhost:11434/v1 CONVERSAOS_MODELO=qwen3 npm start
```

Mande três mensagens seguidas, mude de ideia no meio, diga "para". Ele junta, corrige e para. Antes de agir, pede licença. [Como o núcleo funciona](docs/NUCLEO.md).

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

São cinco peças, testadas a cada mudança, inclusive com quedas, recusas e toques repetidos em ordem aleatória. Use todas ou só a que faltar no seu projeto:

- **Núcleo:** conversa, usa as ferramentas, aceita correção no meio e volta de uma queda.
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

O ConversaOS nasceu dentro do [Jesus](https://eijesus.com), criado por [Fellipe Saraiva](https://saraiva.ai): você pede no WhatsApp, o Jesus resolve. Ali ficou claro que ninguém sentia falta de mais um app. As pessoas queriam falar e ver resolvido.

Aqui está o motor, reescrito para funcionar com qualquer persona. A voz e os dados do Jesus não fazem parte do repositório. O projeto também não tem relação com outras empresas de nome parecido.

## Em que pé está

Versão 0.1. Ele não substitui o Android nem o Windows: é a camada que faz a conversa funcionar como sistema. Já funciona, mas a interface de programação ainda pode mudar.

O foco do estágio 1 é um só: **fazer do WhatsApp um sistema completo**. O [mapa do sistema](docs/SISTEMA.md) mostra as 11 áreas e os 72 recursos, com o que já existe e o que falta:

- [x] **0.1 · Peças:** painel, menus, ações, personas e comprovante
- [ ] **0.2 · Conversa:** o núcleo já conversa e age; faltam foto, áudio testado e a prova no celular
- [ ] **0.3 · Trabalho:** várias tarefas, memória, limites e "desfazer"
- [ ] **0.4 · Mundo:** agenda, Pix, grupos e iniciativa

> **Ainda não testado em celular de verdade:** botões, listas e áudio passam nos testes automáticos, mas ainda não foram validados em um WhatsApp real. A aparência muda conforme o celular e a versão do aplicativo. Teste com um número separado antes de depender deles.

## Construa o futuro conversando

Criar uma persona é o jeito mais fácil de começar: é só um JSON e não precisa saber programar. Uma pizzaria? Um escritório de contabilidade? Uma oficina?

Veja o [guia de contribuição](CONTRIBUTING.md) ou [abra uma issue](https://github.com/saraivabr/conversaos/issues) com a nota do seu sistema no Teste do Comprovante. Nota baixa também vale: é assim que a régua melhora.

---

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/logo-escuro.svg">
    <img src="docs/assets/logo.svg" width="180" alt="conversaOS">
  </picture>
</p>

<p align="center"><a href="LICENSE">Licença MIT</a> · Feito no Brasil 🇧🇷</p>
