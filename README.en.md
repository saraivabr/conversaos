<p align="center">
  <img src="docs/assets/conversa.gif" width="100%" alt="ConversaOS, in Portuguese: the future of technology is not an app, it is conversation. Someone asks on WhatsApp to organize tomorrow's orders, picks a format, watches a loaf of bread travel to a basket while the work happens, and gets the finished file.">
</p>

<p align="center"><a href="README.md">Português</a> · English</p>

# The future of technology isn't an app. It's conversation.

**Meet ConversaOS, a conversational operating system.**

First we memorized commands. Then we learned to click. Then to tap, and to download an app for everything. For decades, people learned to speak the machine's language. Now it's the machine's turn.

Conversation is the only interface nobody has to learn. But chat alone just answers. An operating system **gets things done**: it takes a request, runs it, shows progress, asks for permission and delivers. ConversaOS brings that into the conversation:

| On a computer | In ConversaOS |
|---|---|
| The screen | the conversation, in the WhatsApp people already use |
| Menus | buttons and lists that show up when there's a choice |
| Progress bar | one bubble that moves while the work happens |
| "Allow this?" | the person approves it, right in the chat |
| Programs | the actions you plug in: create, send, schedule, charge |
| Theme | the persona: its name, voice and emoji |
| System log | the receipt for what was done |

The brain is whatever AI model you already use. ConversaOS doesn't replace Android or Windows: it's the layer that makes a conversation work like a system.

> **Fewer apps. More conversation. Everything done.** Read the [manifesto](MANIFESTO.md) (in Portuguese).

## The Receipt Test

Seven situations where AI tends to say "done" when it isn't: success, failure, silent failure, double tap, lost response, restart midway, and finding the proof afterwards. ConversaOS scores 7 out of 7. A naive bot we wrote as an example scores 0. Run `npm run comprovante -- ./my-system.js` to [score yours](docs/TESTE-DO-COMPROVANTE.md).

## See it work

No WhatsApp account, internet connection or API key needed. Requires Node.js 22.14+.

```bash
git clone https://github.com/saraivabr/conversaos.git
cd conversaos
npm run demo
```

## Connect your WhatsApp to ChatGPT, Claude and Codex

Run ConversaOS on your own server with Docker, scan the QR code and paste one MCP address into your AI. Nothing runs on your computer. By default, every message waits for your approval in your own WhatsApp chat. It uses Baileys, not Meta's official API, so start with a test number. [Guide, in Portuguese](servidor/README.md).

## The five pieces

- **Kernel:** our own agent loop. It joins split messages, uses tools, accepts corrections midway, asks before acting and resumes after a crash. Try it with `CONVERSAOS_URL=http://localhost:11434/v1 CONVERSAOS_MODELO=qwen3 npm start` ([docs, in Portuguese](docs/NUCLEO.md)).
- **Panel:** one bubble per task, edited in place.
- **Menu:** buttons or a list. A tap only carries identifiers; the action comes from your server.
- **Action:** stored in SQLite, survives a crash, and needs a receipt to be confirmed.
- **Persona:** name, lines and emoji in a JSON file.

> **Not yet tested on a real phone:** buttons, lists and audio pass the automated tests but have not been validated on a real WhatsApp. Try them with a separate number before relying on them.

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
