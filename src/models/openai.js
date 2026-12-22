/**
 * Liga o núcleo a qualquer serviço que fale o formato "chat completions": OpenAI, OpenRouter, Ollama, 9router e outros.
 * A chave é sua e só vai para o baseUrl que você escolher.
 */
const join = (baseUrl, path) => `${String(baseUrl).replace(/\/+$/, '')}${path}`;

async function request(fetcher, url, options) {
  const response = await fetcher(url, options);
  if (!response.ok) throw new Error(`o modelo respondeu ${response.status}`); // Sem o corpo: ele pode repetir dados da conversa.
  return response.json();
}

/** Alguns modelos escrevem o raciocínio no meio da resposta, às vezes só com o fechamento. A pessoa não deve ver isso. */
const withoutThinking = text => text.replace(/^[\s\S]*<\/think>/, '').replace(/<think>[\s\S]*$/, '').trim();

export function toChatMessages(system, messages) {
  return [{ role: 'system', content: system }, ...messages.map(message => {
    if (message.role === 'tool') return { role: 'tool', tool_call_id: message.callId, content: JSON.stringify(message.result) };
    if (message.calls?.length) return { role: 'assistant', content: message.text || null, tool_calls: message.calls.map(call => ({ id: call.id, type: 'function', function: { name: call.name, arguments: JSON.stringify(call.args ?? {}) } })) };
    return { role: message.role, content: message.text };
  })];
}

export function createChatModel({ baseUrl, apiKey, model, fetch: fetcher = fetch, options = {} }) {
  if (!baseUrl || !model) throw new TypeError('baseUrl e model são obrigatórios.');
  return async ({ system, messages, tools, signal }) => {
    const body = { ...options, model, stream: false, messages: toChatMessages(system, messages) };
    if (tools.length) body.tools = tools.map(tool => ({ type: 'function', function: tool }));
    const data = await request(fetcher, join(baseUrl, '/chat/completions'), { method: 'POST', signal, headers: { 'content-type': 'application/json', ...(apiKey ? { authorization: `Bearer ${apiKey}` } : {}) }, body: JSON.stringify(body) });
    const message = data?.choices?.[0]?.message;
    const calls = (message?.tool_calls ?? []).map(call => {
      let args; try { args = JSON.parse(call.function.arguments || '{}'); } catch { /* O núcleo recusa e o modelo corrige. */ }
      return { name: call.function?.name, args };
    });
    return { text: typeof message?.content === 'string' ? withoutThinking(message.content) : '', calls };
  };
}

/** Transcreve áudio em um serviço compatível com /audio/transcriptions. */
export function createTranscriber({ baseUrl, apiKey, model, language = 'pt', fetch: fetcher = fetch }) {
  if (!baseUrl || !model) throw new TypeError('baseUrl e model são obrigatórios.');
  return async ({ read, mime = 'audio/ogg' }) => {
    const form = new FormData();
    form.set('model', model); form.set('language', language);
    form.set('file', new Blob([await read()], { type: mime }), 'audio.ogg');
    const { text } = await request(fetcher, join(baseUrl, '/audio/transcriptions'), { method: 'POST', signal: AbortSignal.timeout(120_000), headers: apiKey ? { authorization: `Bearer ${apiKey}` } : {}, body: form });
    if (typeof text !== 'string' || !text.trim()) throw new Error('transcrição vazia');
    return text.trim();
  };
}
