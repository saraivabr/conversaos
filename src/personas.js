/**
 * Persona é dado, não código: nome, trilhas, legendas e frases de estado.
 * O motor não conhece nenhuma persona específica. Troque o arquivo e a conversa muda de voz.
 */
export const COPY_KEYS = ['working', 'done', 'unfinished', 'failed', 'cancelled', 'unconfirmed', 'waitingApproval', 'waitingChoice'];

const bad = message => { throw new TypeError(`persona: ${message}`); };
const line = (value, name, max = 120) => {
  if (typeof value !== 'string' || !value.trim() || Array.from(value).length > max || /[\u0000-\u001f]/.test(value)) {
    bad(`${name} precisa ser um texto de uma linha, com até ${max} caracteres.`);
  }
  return value.trim();
};
const lines = (value, name) => {
  if (!Array.isArray(value) || !value.length) bad(`${name} precisa de pelo menos uma frase.`);
  return Object.freeze(value.map((item, index) => line(item, `${name}[${index}]`)));
};

export function definePersona(input) {
  if (!input || typeof input !== 'object') bad('objeto obrigatório.');
  if (!Array.isArray(input.trails) || !input.trails.length) bad('defina ao menos uma trilha.');
  const ids = new Set();
  const trails = input.trails.map((trail, index) => {
    const id = line(trail?.id, `trails[${index}].id`, 40);
    if (ids.has(id)) bad(`trilha repetida: ${id}.`);
    ids.add(id);
    return Object.freeze({
      id,
      start: line(trail.start, `${id}.start`, 8),
      walker: line(trail.walker, `${id}.walker`, 8),
      goal: line(trail.goal, `${id}.goal`, 8),
      categories: Object.freeze((trail.categories ?? []).map(item => line(item, `${id}.categories`, 40))),
      arrivals: lines(trail.arrivals, `${id}.arrivals`),
    });
  });
  const captions = { default: ['{step}'], ...input.captions };
  const copy = input.copy ?? {};
  const stepWords = lines(input.stepWords ?? ['etapa', 'etapas'], 'stepWords');
  if (stepWords.length !== 2) bad('stepWords precisa do singular e do plural.');
  return Object.freeze({
    name: line(input.name, 'name', 40),
    stepWords,
    trails: Object.freeze(trails),
    captions: Object.freeze(Object.fromEntries(Object.entries(captions).map(([key, value]) => [key, lines(value, `captions.${key}`)]))),
    copy: Object.freeze(Object.fromEntries(COPY_KEYS.map(key => [key, line(copy[key], `copy.${key}`)]))),
  });
}

export const neutral = definePersona({
  name: 'Neutra',
  trails: [
    { id: 'entrega', start: '📦', walker: '🚚', goal: '🏠', arrivals: ['Chegou.', 'Está entregue.'] },
    { id: 'busca', start: '🗺️', walker: '🔎', goal: '📍', categories: ['search', 'read'], arrivals: ['Encontrei.', 'Está aqui.'] },
    { id: 'obra', start: '🧱', walker: '🔨', goal: '🏡', categories: ['create', 'code'], arrivals: ['Ficou de pé.', 'Obra pronta.'] },
  ],
  copy: {
    working: 'Trabalhando nisso',
    done: 'Pronto.',
    unfinished: 'Parei antes de terminar tudo.',
    failed: 'Não deu certo. Posso tentar outro caminho?',
    cancelled: 'Cancelado, como você pediu.',
    unconfirmed: 'Enviei, mas não tenho confirmação da entrega.',
    waitingApproval: 'Preciso do seu ok para continuar.',
    waitingChoice: 'Escolha uma opção para eu continuar.',
  },
});
