<p align="center">
  <img src="docs/assets/conversa.gif" width="100%" alt="ConversaOS. Someone asks on WhatsApp to organize tomorrow's orders, picks a format, watches a loaf of bread travel to a basket while the work happens, and gets the finished file.">
</p>

<p align="center"><a href="README.md">Português</a> · English</p>

# ConversaOS

**Ask. Watch it move. Get it done.** An open engine for AI that works inside WhatsApp.

Someone writes "do this for me". Your AI goes quiet for two minutes. They write "hello?". Then a "done!" arrives, and the file doesn't exist.

ConversaOS handles that middle part. It shows the work moving, asks at the right moment, and only says it's finished when it can prove it. You keep whatever AI model you already use.

## See it work

No WhatsApp account, internet connection or API key needed. Requires Node.js 22.14+.

```bash
git clone https://github.com/saraivabr/conversaos.git
cd conversaos
npm run demo
```

## When things go wrong

| What happened | What ConversaOS does |
|---|---|
| The task is quick | answers directly, with no progress bubble |
| A step failed | says it stopped, and never shows it as done |
| A message may not have arrived | doesn't send another one on top |
| Someone tapped a button twice | returns the same action without repeating it |
| The server died mid-payment | marks it "unknown" and never repeats it; you tell it to look for proof |
| The model says it's done, with no receipt | doesn't confirm it |

## The four pieces

- **Panel:** one bubble per task, edited in place.
- **Menu:** buttons or a list. A tap only carries identifiers; the action comes from your server.
- **Action:** stored in SQLite, survives a crash, and needs a receipt to be confirmed.
- **Persona:** name, lines and emoji in a JSON file.

## Use it

Not on npm yet. Install from GitHub with `npm install github:saraivabr/conversaos`.

```js
import { createProgressPanel } from 'conversaos';

const panel = createProgressPanel({
  send: async text => ({ id: await myChannel.send(text) }),
  edit: (text, { id }) => myChannel.edit(id, text),
});

panel.stepStart('read', { label: 'reading the documents' });
await readDocuments();
panel.stepEnd('read');
await panel.finish('done', { result: '3 documents ready' });
```

The built-in persona speaks Brazilian Portuguese. Write your own JSON to change the language; an English persona would be a great first contribution.

## Good to know

- The WhatsApp adapter uses Baileys, which is unofficial and can get a number banned. Read [SECURITY.md](SECURITY.md) first (in Portuguese).
- Version 0.1: the API may still change.
- It was born inside [Jesus](https://eijesus.com), created by [Fellipe Saraiva](https://saraiva.ai). It is not affiliated with other companies with similar names.

Issues in English are welcome. [MIT licensed](LICENSE).
