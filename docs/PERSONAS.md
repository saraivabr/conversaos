# Como criar uma persona

Uma persona é um arquivo JSON em `personas/`. Copie [`padaria.json`](../personas/padaria.json) e troque os textos.

- **`name`**: o nome que aparece na conversa.
- **`trails`**: as trilhas. Cada uma tem um começo (`start`), quem anda (`walker`), um destino (`goal`) e as frases de chegada (`arrivals`). Com `categories`, a trilha só aparece naquele tipo de tarefa.
- **`captions`**: frases por tipo de etapa. `{step}` vira o nome da etapa. `default` vale para o resto.
- **`copy`**: frases de estado. Todas são obrigatórias, inclusive as de falha.
- **`stepWords`**: opcional. O singular e o plural de "etapa", para outro idioma: `["step", "steps"]`.

```js
import { readFile } from 'node:fs/promises';
import { createProgressPanel, definePersona } from 'conversaos';

const persona = definePersona(JSON.parse(await readFile('minha-persona.json', 'utf8')));
const panel = createProgressPanel({ send, edit, persona });
```

## Três conselhos

1. **Diga o que está acontecendo.** Graça sem informação cansa na terceira vez. Mantenha o `{step}`.
2. **Falha não é lugar de piada.** A pessoa precisa saber o que houve e o que pode fazer.
3. **Assunto sério pede silêncio.** Em perda, prazo vencido, saúde ou dinheiro, use `createProgressPanel({ serious: true })`: sai a trilha e fica só o estado.
