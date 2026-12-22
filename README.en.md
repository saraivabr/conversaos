<p align="center">
  <img src="docs/assets/conversa.gif" width="100%" alt="ConversaOS, in Portuguese: your AI said it did it, where is the receipt? Someone asks on WhatsApp to organize tomorrow's orders, picks a format, watches a loaf of bread travel to a basket while the work happens, and gets the finished file.">
</p>

<p align="center"><a href="README.md">Português</a> · English</p>

# Your AI says it's done. Where's the receipt?

**ConversaOS is the open system for AI with receipts**, built for work that happens inside WhatsApp.

In Brazil, every instant payment comes with a *comprovante*, a receipt you send to prove you paid. AI agents just say "all done!" and we take their word for it. In [a study of 12 models](https://arxiv.org/abs/2609.20812), agents skipped files they were asked to read in **67.9%** of runs, and their final answers were misleading in **80.4%** of those.

ConversaOS sits between your AI and the person. It shows the work moving, asks at the right moment, and only confirms an action when there is proof. You keep whatever model you already use.

> **No receipt, not done.** The first of seven rules in our [manifesto](MANIFESTO.md) (in Portuguese).

## The Receipt Test

Seven situations where AI tends to say "done" when it isn't: success, failure, silent failure, double tap, lost response, restart midway, and finding the proof afterwards. ConversaOS scores 7 out of 7. A naive bot we wrote as an example scores 0. Run `npm run comprovante -- ./my-system.js` to [score yours](docs/TESTE-DO-COMPROVANTE.md).

## See it work

No WhatsApp account, internet connection or API key needed. Requires Node.js 22.14+.

```bash
git clone https://github.com/saraivabr/conversaos.git
cd conversaos
npm run demo
```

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
