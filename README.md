# ConversaOS

**Motor aberto para quem trabalha dentro da conversa.** Você pede no WhatsApp, vê o trabalho andar e recebe com comprovante.

[English below](#english)

```text
você: organiza o pedido de amanhã pra mim

🌾⠀⠀⠀⠀⠀🥖⠀⠀⠀⠀⠀⠀⠀⠀⠀🧺
> Sovando: montar a lista

🌾⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀🥖🧺
> Lista com 3 itens pronta · 3 etapas · 2 s
```

O pão só encosta na cesta quando o trabalho terminou de verdade.

## Por que existe

Modelo de IA que responde já tem de sobra. O que falta é a parte entre o pedido e a entrega: mostrar que está andando, pedir o seu ok na hora certa e não dizer "pronto" sem estar pronto.

O ConversaOS cuida dessa parte. Ele não escolhe o modelo, não guarda sua chave e não decide por você.

## O que tem dentro

| Peça | O que faz |
|---|---|
| **Painel de progresso** | Um balão só por tarefa, editado no lugar. Tarefa rápida nem cria balão. |
| **Menus** | Botões ou lista, conforme as opções. A escolha volta como identificador, nunca como comando. |
| **Ações com comprovante** | Só fica como confirmada com prova. Se o resultado é incerto, ela não se repete sozinha. |
| **Personas** | Nome, falas e trilhas em um arquivo JSON. Troque o arquivo e a conversa muda de voz. |
| **Ligação com o Baileys** | Usa a conexão de WhatsApp que você já tem. |

O motor não tem dependências. Precisa só do Node.js 22.14 ou mais novo.

## Veja funcionando

Sem WhatsApp, sem internet e sem chave:

```bash
git clone https://github.com/saraivabr/conversaos.git
cd conversaos
npm run demo
```

A demonstração cria um arquivo de verdade no seu computador e mostra onde ele está.

Para ver no celular, com um número de teste, siga a [validação no WhatsApp](examples/whatsapp/README.md): são nove testes, um por peça.

## Use no seu projeto

Ainda não está no npm. Instale pelo GitHub:

```bash
npm install github:saraivabr/conversaos
```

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
// ... seu trabalho ...
panel.stepEnd('ler');

panel.stepStart('montar');
// ... seu trabalho ...
panel.stepEnd('montar');

await panel.finish('done', { result: 'Planilha com 80 linhas pronta' });
```

Se você chamar `finish('done')` com uma etapa aberta, o painel diz que parou antes de terminar. É de propósito.

Mais detalhes: [como criar uma persona](docs/PERSONAS.md) · [menus, ações e comprovantes](docs/CONTRATO.md) · [segurança](SECURITY.md)

## De onde veio

O ConversaOS nasceu dentro do [Jesus](https://eijesus.com), criado por [Fellipe Saraiva](https://saraiva.ai), que trabalha pelo WhatsApp com esse mesmo modelo. Este repositório é o motor, reescrito para não depender dele. A persona, as falas e os dados do Jesus não estão aqui.

O projeto não tem relação com outras empresas de nome parecido.

## Em que pé está

Versão 0.1. A interface ainda pode mudar.

- [x] Painel, menus, ações, personas e ligação com o Baileys
- [ ] Plugin pronto para o OpenClaw
- [ ] Ligação com a API oficial do WhatsApp
- [ ] Voz

A aparência de botões e listas muda conforme o aparelho e a versão do WhatsApp. Teste no seu antes de depender deles.

Quer ajudar? Comece pelo [CONTRIBUTING.md](CONTRIBUTING.md). Uma persona nova é uma boa primeira contribuição.

## English

ConversaOS is an open engine for assistants that work inside a chat. It handles what happens between the request and the delivery: a single progress bubble that only reaches its goal when the work is really done, native WhatsApp menus, and durable actions that need a receipt before they count as confirmed. Uncertain results are never retried on their own.

It has no runtime dependencies and needs Node.js 22.14+. Run `npm run demo` to see a full conversation in your terminal, with no WhatsApp account or API key. Docs are in Brazilian Portuguese; issues in English are welcome.

## Licença

[MIT](LICENSE).
