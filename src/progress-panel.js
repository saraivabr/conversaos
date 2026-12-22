import { neutral } from './personas.js';

const BLANK = '\u2800'; // O WhatsApp junta espaços comuns; este ele preserva.
const TRACK = 14;
const OUTCOMES = new Set(['done', 'failed', 'cancelled', 'unconfirmed', 'waitingApproval', 'waitingChoice']);
const STEP_STATES = new Set(['pending', 'active', 'done', 'failed']);
const TRANSIENT = new Set(['ETIMEDOUT', 'ECONNRESET', 'ECONNREFUSED', 'EAI_AGAIN']);

function clean(value, max = 100) {
  if (typeof value !== 'string') return '';
  const text = value.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, ' ').replace(/[*_~`]/g, '').replace(/\s+/g, ' ').trim();
  const letters = Array.from(text);
  return letters.length <= max ? text : `${letters.slice(0, max - 1).join('').trimEnd()}…`;
}

function transient(error) {
  const status = Number(error?.statusCode ?? error?.status ?? error?.output?.statusCode);
  return status === 408 || status === 429 || (status >= 500 && status < 600) || TRANSIENT.has(error?.code);
}

export function renderTrail(trail, fraction, arrived = false) {
  // Em andamento, o personagem nunca encosta no destino.
  const left = arrived ? TRACK : Math.min(TRACK - 1, Math.max(1, Math.round(fraction * TRACK)));
  return trail.start + BLANK.repeat(left) + trail.walker + BLANK.repeat(TRACK - left) + trail.goal;
}

/**
 * Um balão de progresso por tarefa, sempre o mesmo, editado no lugar.
 *
 * send(text, { signal }) devolve a chave da mensagem criada (ou { key }).
 * edit(text, key, { signal }) edita essa mesma mensagem.
 * Erro lançado, `false` ou `{ success: false }` contam como falha.
 *
 * Garantias:
 * - tarefa rápida não cria balão;
 * - envio de resultado incerto nunca é seguido de um segundo balão;
 * - o personagem só chega ao destino em finish('done') sem etapa em aberto.
 *
 * Passe só textos públicos: rótulo de etapa aparece para a pessoa.
 */
export function createProgressPanel({
  send, edit, persona = neutral, serious = false,
  startDelayMs = 1500, throttleMs = 3000, operationTimeoutMs = 10_000,
  retryDelayMs = 1000, maxEditRetries = 1, editWindowMs = 840_000,
  now = Date.now, random = Math.random, onEvent = () => {},
  setTimeout: setTimer = globalThis.setTimeout, clearTimeout: clearTimer = globalThis.clearTimeout,
} = {}) {
  if (typeof send !== 'function' || typeof edit !== 'function') throw new TypeError('send e edit são obrigatórios.');

  let phase = 'active'; // active → finishing → finished; handoff e disposed também encerram
  let steps = new Map();
  let planned = false;
  let waiting;
  let current;
  let outcome;
  let result = '';
  let startedAt;
  let createdAt;
  let editedAt;
  let key;
  let lastText;
  let stopped;
  let dirty = false;
  let timer;
  let busy;
  let finishing;
  let handing;
  let abort;
  let best = 0;
  let trail;
  let arrival;
  const chosen = new Map();

  const pick = list => list[Math.min(list.length - 1, Math.floor(Math.max(0, Number(random()) || 0) * list.length))];
  const emit = (event, fields = {}) => { try { onEvent({ event, ...fields }); } catch { /* métrica nunca derruba a conversa */ } };
  const clear = () => { if (timer !== undefined) { clearTimer(timer); timer = undefined; } };
  const stop = reason => { stopped ??= reason; dirty = false; clear(); emit('stopped', { reason: stopped }); };
  const count = status => [...steps.values()].filter(step => step.status === status).length;
  const unfinished = () => [...steps.values()].some(step => step.status !== 'done');
  const snapshot = () => ({ phase, outcome, created: Boolean(key), stopped, steps: steps.size, done: count('done') });

  function fraction() {
    const done = count('done');
    // Sem plano, o total é desconhecido: avança a cada etapa e nunca promete quanto falta.
    best = Math.max(best, planned && steps.size ? done / steps.size : done / (done + 3));
    return best;
  }

  function summary() {
    const done = count('done');
    const seconds = Math.max(1, Math.round((now() - (startedAt ?? now())) / 1000));
    const time = seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min${seconds % 60 ? ` ${seconds % 60} s` : ''}`;
    return [...(done ? [`${done} ${persona.stepWords[done === 1 ? 0 : 1]}`] : []), time].join(' · ');
  }

  function caption() {
    if (waiting) return persona.copy[waiting];
    // Com etapas em paralelo, mostra uma que ainda está andando.
    const id = steps.get(current)?.status === 'active' ? current : [...steps].findLast(([, step]) => step.status === 'active')?.[0] ?? current;
    const step = steps.get(id);
    if (!step) return persona.copy.working;
    if (serious) return step.label;
    if (!chosen.has(id)) chosen.set(id, pick(persona.captions[step.category] ?? persona.captions.default));
    return clean(chosen.get(id).replaceAll('{step}', step.label), 120);
  }

  function render() {
    const ended = phase === 'finishing' || phase === 'finished';
    const complete = outcome === 'done' && !unfinished();
    if (!serious) trail ??= chooseTrail();
    let text;
    if (!ended) text = caption();
    else if (!complete) text = persona.copy[outcome === 'done' ? 'unfinished' : outcome];
    else {
      arrival ??= serious ? persona.copy.done : pick(trail.arrivals);
      text = `${(result || arrival).replace(/\.$/, '')} · ${summary()}`;
    }
    if (serious) return text;
    return `${renderTrail(trail, fraction(), ended && complete)}\n> ${text}`;
  }

  function chooseTrail() {
    const category = [...steps.values()].find(step => step.category)?.category;
    const matching = persona.trails.filter(item => item.categories.includes(category));
    const general = persona.trails.filter(item => !item.categories.length);
    return pick(matching.length ? matching : general.length ? general : persona.trails);
  }

  async function perform(callback) {
    const controller = new AbortController();
    abort = controller;
    let timeout;
    const limit = new Promise((_, reject) => {
      timeout = setTimer(() => { reject(Object.assign(new Error('timeout'), { code: 'PANEL_TIMEOUT' })); controller.abort(); }, operationTimeoutMs);
    });
    const cancelled = new Promise((_, reject) => {
      controller.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { code: 'PANEL_ABORTED' })), { once: true });
    });
    try {
      const response = await Promise.race([Promise.resolve().then(() => callback(controller.signal)), limit, cancelled]);
      if (response === false || response?.success === false) {
        throw Object.assign(new Error('rejected'), { code: 'PANEL_REJECTED', statusCode: response?.error?.statusCode ?? response?.statusCode });
      }
      return response;
    } finally {
      clearTimer(timeout);
      if (abort === controller) abort = undefined;
    }
  }

  async function write() {
    if (stopped || !dirty || phase === 'disposed') return;
    if (createdAt !== undefined && now() - createdAt >= editWindowMs) { stop('edit_window_expired'); return; }
    const text = render();
    dirty = false;
    if (text === lastText) return;
    if (!key) {
      if (phase !== 'active') return;
      createdAt = now();
      try {
        const sent = await perform(signal => send(text, { signal }));
        const id = sent?.key ?? sent;
        if (!id?.id) { stop('missing_message_key'); return; }
        key = id;
        lastText = text;
        editedAt = now();
        emit('created');
      } catch (error) {
        // Pode ter chegado mesmo com erro. Outro balão seria duplicidade.
        if (phase !== 'disposed') stop(error.code === 'PANEL_TIMEOUT' ? 'create_uncertain' : 'create_failed');
      }
      return;
    }
    for (let attempt = 0; ; attempt += 1) {
      try {
        await perform(signal => edit(text, key, { signal }));
        lastText = text;
        editedAt = now();
        emit('edited');
        return;
      } catch (error) {
        if (phase === 'disposed') return;
        if (error.code === 'PANEL_TIMEOUT' || attempt >= maxEditRetries || !transient(error)) { stop('edit_failed'); return; }
        await new Promise(resolve => { setTimer(resolve, retryDelayMs); });
        if (phase === 'disposed') return;
      }
    }
  }

  function push() {
    clear();
    busy ??= write().finally(() => { busy = undefined; schedule(); });
    return busy;
  }

  function schedule() {
    if (timer !== undefined || busy || stopped || !dirty || phase !== 'active') return;
    const due = key ? editedAt + throttleMs : startedAt + startDelayMs;
    timer = setTimer(() => { timer = undefined; void push(); }, Math.max(0, due - now()));
    timer?.unref?.();
  }

  function changed() {
    startedAt ??= now();
    dirty = !stopped;
    schedule();
    return true;
  }

  const panel = {
    /** Plano completo: [{ id?, label, status?, category? }]. Com ele, a trilha mede a fração concluída. */
    setPlan(plan) {
      if (phase !== 'active' || !Array.isArray(plan) || !plan.length || plan.length > 50) return false;
      const next = new Map();
      for (const [index, item] of plan.entries()) {
        const label = clean(item?.label);
        const status = item?.status ?? 'pending';
        const id = String(item?.id ?? index);
        if (!label || !STEP_STATES.has(status) || next.has(id)) return false;
        next.set(id, { label, status, category: item.category });
      }
      steps = next;
      planned = true;
      waiting = undefined;
      current = [...next].find(([, step]) => step.status === 'active')?.[0] ?? [...next].find(([, step]) => step.status === 'pending')?.[0];
      return changed();
    },
    stepStart(id, { label, category } = {}) {
      const known = steps.get(String(id));
      const name = clean(label) || known?.label;
      if (phase !== 'active' || !name || ['active', 'done'].includes(known?.status)) return false;
      steps.set(String(id), { label: name, status: 'active', category: category ?? known?.category });
      current = String(id);
      waiting = undefined;
      return changed();
    },
    stepEnd(id, { error = false } = {}) {
      const step = steps.get(String(id));
      if (phase !== 'active' || step?.status !== 'active') return false;
      step.status = error ? 'failed' : 'done';
      return changed();
    },
    /** Mostra que falta a pessoa: 'approval' ou 'choice'. Some na próxima etapa. */
    waitFor(reason) {
      if (phase !== 'active' || !['approval', 'choice'].includes(reason)) return false;
      waiting = reason === 'approval' ? 'waitingApproval' : 'waitingChoice';
      return changed();
    },
    /** Escreve já, sem esperar startDelayMs nem throttleMs. */
    flush: () => push().then(snapshot),
    /** outcome: done, failed, cancelled, unconfirmed, waitingApproval ou waitingChoice. result: o que a pessoa recebeu. */
    finish(value = 'done', { result: received } = {}) {
      if (finishing) return finishing;
      if (phase === 'disposed' || phase === 'finished') return Promise.resolve(snapshot());
      if (!OUTCOMES.has(value)) return Promise.reject(new TypeError(`Desfecho desconhecido: ${value}`));
      finishing = (async () => {
        if (handing) await handing;
        if (phase !== 'active') return snapshot();
        outcome = value;
        result = clean(received);
        phase = 'finishing';
        clear();
        if (busy) await busy;
        if (key && !stopped && phase === 'finishing') { dirty = true; await push(); }
        if (phase === 'finishing') phase = 'finished';
        emit('finished', { outcome });
        return snapshot();
      })();
      return finishing;
    },
    /**
     * Transforma o balão na própria resposta. Devolve:
     * 'delivered' (editou), 'skipped' (não havia balão: mande a resposta normalmente),
     * 'failed' (recusado: pode mandar) ou 'unknown' (confira antes de reenviar).
     */
    handoff(text) {
      handing ??= (async () => {
        if (phase !== 'active' || typeof text !== 'string' || !text.trim()) return 'skipped';
        phase = 'handoff';
        dirty = false;
        clear();
        if (busy) await busy;
        if (phase === 'disposed') return 'skipped';
        const expired = createdAt !== undefined && now() - createdAt >= editWindowMs;
        if (!key || stopped || expired) { phase = 'active'; return 'skipped'; }
        try {
          await perform(signal => edit(text, key, { signal }));
          phase = 'finished';
          outcome = 'delivered';
          emit('handoff');
          return 'delivered';
        } catch (error) {
          if (phase === 'handoff') phase = 'active';
          stop('handoff_failed'); // Uma edição atrasada não pode apagar a resposta.
          return error.code === 'PANEL_REJECTED' ? 'failed' : 'unknown';
        }
      })().finally(() => { handing = undefined; });
      return handing;
    },
    dispose() { phase = 'disposed'; dirty = false; clear(); abort?.abort(); return snapshot(); },
    snapshot,
  };
  return panel;
}
