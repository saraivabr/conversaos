import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';

function digest(text) { return createHash('sha256').update(text).digest('hex'); }
function render(action) {
  const { title, items } = action.args;
  if (typeof title !== 'string' || !title.trim() || title.length > 200 ||
      !Array.isArray(items) || items.length < 1 || items.length > 100 ||
      items.some(item => typeof item !== 'string' || !item.trim() || item.length > 2000)) {
    throw new TypeError('Esperados title e items (1 a 100 textos) sintéticos.');
  }
  const prefix = action.type === 'local.checklist' ? '- [ ] ' : '- ';
  return `# ${title}\n\n${items.map(item => `${prefix}${item}`).join('\n')}\n`;
}

/** An actual local file writer, not an AI summary or provider simulation.
 * The host chooses the output directory. Action arguments cannot choose file paths.
 */
export function createLocalFileAdapters({ outputDirectory }) {
  if (typeof outputDirectory !== 'string' || !outputDirectory.trim()) throw new TypeError('outputDirectory obrigatório.');
  const root = resolve(outputDirectory);
  function location(action) {
    const scopedId = JSON.stringify([['tenantId', 'profileId', 'accountId', 'actorId'].map(key => action.scope[key]), action.id]);
    return join(root, `${digest(scopedId)}.md`);
  }
  async function receipt(action, content) {
    return { kind: 'local-file', path: location(action), sha256: digest(content), bytes: Buffer.byteLength(content) };
  }
  const adapter = {
    async execute({ action }) {
      let content;
      try { content = render(action); }
      catch (error) { return { status: 'failed', error: { code: 'INVALID_ARGUMENTS', message: error.message } }; }
      await mkdir(root, { recursive: true, mode: 0o700 });
      try { await writeFile(location(action), content, { flag: 'wx', mode: 0o600 }); }
      catch (error) { if (error.code !== 'EEXIST') throw error; }
      const stored = await readFile(location(action), 'utf8');
      if (stored !== content) return { status: 'unknown', error: { code: 'CONTENT_MISMATCH', message: 'Arquivo existente não corresponde ao pedido.' } };
      return { status: 'confirmed', receipt: await receipt(action, stored) };
    },
    async reconcile({ action }) {
      let stored;
      try { stored = await readFile(location(action), 'utf8'); }
      catch (error) {
        if (error.code === 'ENOENT') return { status: 'unknown', error: { code: 'NO_EVIDENCE', message: 'Arquivo ainda não encontrado; não reexecutado.' } };
        throw error;
      }
      if (stored !== render(action)) return { status: 'unknown', error: { code: 'CONTENT_MISMATCH', message: 'Evidência divergente.' } };
      return { status: 'confirmed', receipt: await receipt(action, stored) };
    }
  };
  return { 'local.summary': adapter, 'local.checklist': adapter };
}
