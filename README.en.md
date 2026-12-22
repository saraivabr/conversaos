<p align="center">
  <img src="docs/assets/conversa.gif" width="100%" alt="ConversaOS, in Portuguese: your AI said it did it, where is the receipt? Someone asks on WhatsApp to organize tomorrow's orders, picks a format, watches a loaf of bread travel to a basket while the work happens, and gets the finished file.">
</p>

<p align="center"><a href="README.md">Português</a> · English</p>

# You didn't want an AI. You wanted to stop checking.

You already know **Prontinho**. That's Brazilian for "all done!", and it's what your AI says two seconds after you ask, whether it did the work or not. The next day your client writes: "where is it?" Prontinho isn't embarrassed. You are. So you start checking everything, and the assistant you hired to save time has turned you into its supervisor.

Brazil solved this once. Nobody accepts "I already paid". You send the *comprovante*, the payment receipt, and the conversation is over. A receipt isn't about distrust. **It's what lets you forget.**

**ConversaOS is the open system for AI with receipts.** It sits between the model you already use and the person on WhatsApp. It shows the work moving, asks when the decision is theirs, and only confirms an action when there is proof. When there isn't, it says what Prontinho never does: "I don't know."

This isn't just a hunch. In [a study of 12 models](https://arxiv.org/abs/2609.20812), agents skipped files they were asked to read in **67.9%** of runs, and their final answers were misleading in **80.4%** of those.

> **No receipt, not done.** The first of seven rules in our [manifesto](MANIFESTO.md) (in Portuguese).

## The Receipt Test

Seven situations where AI tends to say "done" when it isn't: success, failure, silent failure, double tap, lost response, restart midway, and finding the proof afterwards. ConversaOS scores 7 out of 7. Prontinho, a naive bot we wrote as an example, scores 0. Run `npm run comprovante -- ./my-system.js` to [score yours](docs/TESTE-DO-COMPROVANTE.md).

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
