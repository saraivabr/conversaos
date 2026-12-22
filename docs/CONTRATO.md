# Menus, ações e comprovantes

Estas funções são para o seu servidor. Não as exponha direto na internet: quem autentica a pessoa é você.

## O caminho de um toque

1. `MenuWorkflow.create` guarda o menu e a ação de cada opção.
2. `createBaileysTransport(...).sendMenu(menu)` envia. Dentro da mensagem vão só identificadores.
3. A pessoa toca. `readSelection(evento)` devolve `{ menuId, optionId }`.
4. Você acrescenta a conta e o autor **que autenticou** e chama `MenuWorkflow.choose`.
5. A ação sai do menu guardado, nunca do que veio na mensagem.

Um menu aceita uma escolha. Tocar de novo devolve a mesma ação, sem refazer nada. Por padrão ele vence em 15 minutos.

## `scope`

Todo pedido leva quatro identificadores: `tenantId`, `profileId`, `accountId` e `actorId`. Eles vêm da sua autenticação. Nunca aceite esses valores do modelo de IA nem do texto da mensagem.

## Estados de uma ação

| Estado | Significa |
|---|---|
| `ready` | preparada, ainda não executada |
| `dispatching` | em execução |
| `accepted` | o serviço aceitou, sem prova de que terminou |
| `confirmed` | terminou, com comprovante |
| `failed` | não aconteceu |
| `unknown` | não dá para saber |
| `cancelled` | cancelada antes de começar |

`unknown` existe porque uma queda no meio não prova que nada aconteceu. Quando ela ocorre, chame `reconcile` para procurar a evidência. O motor não executa de novo sozinho, para não cobrar, publicar ou enviar duas vezes.

## Escreva um adaptador

```js
const adapters = {
  'nota.criar': {
    async execute({ action, idempotencyKey }) {
      const nota = await criarNota(action.args, { idempotencyKey });
      return { status: 'confirmed', receipt: { id: nota.id } };
    },
    async reconcile({ idempotencyKey }) {
      const nota = await buscarNota(idempotencyKey);
      return nota ? { status: 'confirmed', receipt: { id: nota.id } } : { status: 'unknown' };
    },
  },
};
```

- Devolva `failed` só quando tiver certeza de que nada aconteceu.
- Erro lançado vira `unknown`.
- Se a ação publica, cobra ou fala com outra pessoa, confira a aprovação dentro do `execute`.

## `handoff` do painel

`panel.handoff(texto)` transforma o balão de progresso na própria resposta e devolve:

- `delivered`: a edição foi aceita;
- `skipped`: não havia balão, então mande a resposta normalmente;
- `failed`: a edição foi recusada, então pode mandar;
- `unknown`: confira a conversa antes de reenviar.
