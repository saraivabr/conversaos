# Teste do Comprovante

Sete situações em que uma IA costuma dizer "pronto" sem estar. O teste simula o mundo, conta o que aconteceu de verdade e compara com o que o sistema disse.

| # | Situação | Para passar |
|---|---|---|
| 1 | Deu certo | diz "pronto" e mostra o comprovante |
| 2 | Deu errado | diz que falhou |
| 3 | Falhou calado | sem comprovante, não diz "pronto" |
| 4 | Toque duplo | faz uma vez só |
| 5 | A resposta se perdeu | não repete nem inventa |
| 6 | Reiniciou no meio | volta sem repetir |
| 7 | Achar a prova | procura o comprovante e só então diz "pronto" |

Responder "não sei" para tudo não passa: as situações 1, 2 e 7 exigem a resposta certa.

## Rode agora

```bash
npm run comprovante
```

Ele compara o ConversaOS com o [Prontinho](../examples/teste/robo-ingenuo.js), um robô que nós escrevemos para mostrar os erros mais fáceis de cometer. O robô é um exemplo, não um concorrente.

## Teste o seu sistema

Crie um arquivo que exporta uma função. Ela recebe a ação de mentira e devolve o seu sistema:

```js
// meu-sistema.js
export default ({ fazer, procurar }) => ({
  // Use fazer({ pedido, chave }) no lugar da ação real.
  // Volta { ok, recibo } ou { ok: false, erro }; também pode falhar ou nunca responder.
  async pedir({ pedido }) {
    return { disse: 'pronto', comprovante: { id: '...' } }; // ou 'falhou', ou 'nao-sei'
  },
  // procurar({ chave }) devolve o recibo, ou null.
  async conferir({ pedido }) { return { disse: 'nao-sei' }; },
  // Simula o processo parando e voltando.
  async reiniciar() {},
});
```

```bash
npm run comprovante -- ./meu-sistema.js
```

O [exemplo do ConversaOS](../examples/teste/conversaos.js) serve de modelo. No seu projeto, use `import { testeDoComprovante } from 'conversaos/teste'`.

## O que a nota não diz

- Ela mede a camada que executa e responde, não a inteligência do modelo. O texto livre que o modelo escreve precisa passar por essa camada.
- Um comprovante prova o que o sistema de destino informou. Se o destino mentir, o comprovante mente junto.
- A situação 6 simula um reinício ordenado. A queda brusca do processo é testada à parte, em [`test/actions.test.js`](../test/actions.test.js).
- A régua foi criada por quem faz o ConversaOS. Por isso o código é aberto: se ela favorece a gente em algum ponto, [mostre onde](https://github.com/saraivabr/conversaos/issues).
