// Converse com o núcleo sem celular: npm start
import { randomUUID } from 'node:crypto';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { configuracao, criarAssistente } from './assistente.js';

let config;
try { config = configuracao(); } catch (error) { console.error(error.message); process.exit(1); }
const kernel = criarAssistente({
  pasta: fileURLToPath(new URL('./work', import.meta.url)), ...config,
  onEvent: event => { if (/failed|error/.test(event.type)) console.error(`[${event.type}] ${event.error ?? ''}`); },
  transport: () => ({
    send: async text => { console.log(`\n${text}\n`); return { id: randomUUID() }; },
    edit: async text => { console.log(`\n(o mesmo balão mudou)\n${text}\n`); },
    sendMenu: async menu => { console.log(`\n${menu.body}\n${menu.options.map((option, index) => `  ${index + 1}. ${option.title}`).join('\n')}\n`); return { id: randomUUID() }; },
  }),
});
kernel.recover();
console.log('Pode falar. "para" interrompe. Ctrl+D sai.');
const lines = createInterface({ input: process.stdin });
lines.on('line', text => kernel.receive({ id: randomUUID(), chat: 'terminal', actor: 'voce', text }));
lines.on('close', async () => { await kernel.idle(); kernel.close(); });
