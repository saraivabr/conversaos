
const DAY = 86_400_000;
const string = (description, maxLength = 500) => ({ type: 'string', description, minLength: 1, maxLength });
const object = (properties, required = Object.keys(properties)) => ({ type: 'object', properties, required, additionalProperties: false });

/** Mesma pessoa, mesma chave, em qualquer ordem de campos. */
export const scopeId = scope => JSON.stringify(['tenantId', 'profileId', 'accountId', 'actorId'].map(key => scope[key]));

/** Lembretes guardados em disco. Se o sistema estava desligado na hora, dispara uma vez ao voltar. */
export function createSchedule({ db, clock, fire }) {
  db.exec('CREATE TABLE IF NOT EXISTS kernel_schedule (id TEXT PRIMARY KEY, scope TEXT NOT NULL, chat TEXT NOT NULL, actor TEXT NOT NULL, text TEXT NOT NULL, due INTEGER NOT NULL, every INTEGER NOT NULL);');
  let timer;
  function tick() {
    clearTimeout(timer);
    const now = clock();
    for (const row of db.prepare('SELECT * FROM kernel_schedule WHERE due<=? ORDER BY due').all(now)) {
      // O id leva o horário: se cair entre disparar e remarcar, a fila reconhece a repetição.
      fire({ id: `lembrete:${row.id}:${row.due}`, chat: row.chat, actor: row.actor, text: row.text });
      if (row.every) db.prepare('UPDATE kernel_schedule SET due=? WHERE id=?').run(row.due + row.every * (Math.floor((now - row.due) / row.every) + 1), row.id);
      else db.prepare('DELETE FROM kernel_schedule WHERE id=?').run(row.id);
    }
    const next = db.prepare('SELECT min(due) AS due FROM kernel_schedule').get().due;
    if (next !== null) { timer = setTimeout(tick, Math.min(Math.max(next - clock(), 0), DAY)); timer.unref?.(); }
  }
  let started = false;
  return {
    start() { started = true; tick(); },
    stop() { clearTimeout(timer); started = false; },
    changed() { if (started) tick(); },
  };
}

export function createBuiltins({ db, clock, schedule, reconcile }) {
  db.exec('CREATE TABLE IF NOT EXISTS kernel_facts (id INTEGER PRIMARY KEY AUTOINCREMENT, scope TEXT NOT NULL, fact TEXT NOT NULL, key TEXT NOT NULL UNIQUE);');
  const own = scopeId;
  return [
    { name: 'perguntar', kind: 'question', description: 'Mostra opções para a pessoa tocar. Use quando houver de 2 a 10 caminhos claros.',
      parameters: object({ pergunta: string('A pergunta, curta.'), opcoes: { type: 'array', minItems: 2, maxItems: 10, items: string('Uma opção, até 24 letras.', 24) } }) },
    { name: 'lembrar', approval: false, description: 'Guarda um fato ou preferência que a pessoa pediu para lembrar.', label: () => 'guardar na memória',
      parameters: object({ fato: string('O fato, em uma frase.') }),
      async execute({ args, scope, idempotencyKey }) {
        db.prepare('INSERT OR IGNORE INTO kernel_facts (scope, fact, key) VALUES (?,?,?)').run(own(scope), args.fato, idempotencyKey);
        return { status: 'confirmed', receipt: { memoria: db.prepare('SELECT id FROM kernel_facts WHERE key=?').get(idempotencyKey).id } };
      } },
    { name: 'esquecer', approval: false, description: 'Apaga um fato da memória pelo número entre colchetes.', label: () => 'apagar da memória',
      parameters: object({ memoria: { type: 'integer', description: 'Número do fato.' } }),
      async execute({ args, scope }) {
        const { changes } = db.prepare('DELETE FROM kernel_facts WHERE id=? AND scope=?').run(args.memoria, own(scope));
        return changes ? { status: 'confirmed', receipt: { apagada: args.memoria } } : { status: 'failed', error: { message: 'Esse fato não existe.' } };
      } },
    { name: 'agendar', approval: false, description: 'Marca um lembrete ou uma tarefa para o futuro. Na hora, o pedido volta para você fazer.', label: args => `agendar: ${args.pedido}`,
      parameters: object({ pedido: string('O que fazer na hora.'), quando: string('Data e hora ISO 8601 com fuso, como 2027-01-05T08:00:00-03:00.', 40), repetir: { type: 'string', enum: ['nunca', 'todo_dia', 'toda_semana'] } }, ['pedido', 'quando']),
      async execute({ args, scope, idempotencyKey, action }) {
        const due = Date.parse(args.quando);
        if (!Number.isFinite(due) || !/(Z|[+-]\d\d:\d\d)$/.test(args.quando)) return { status: 'failed', error: { message: 'Data inválida: use ISO 8601 com fuso.' } };
        if (due <= clock()) return { status: 'failed', error: { message: 'Esse horário já passou.' } };
        const chat = JSON.parse(action.taskId.slice('conversa:'.length))[0];
        db.prepare('INSERT OR IGNORE INTO kernel_schedule VALUES (?,?,?,?,?,?,?)').run(idempotencyKey, own(scope), chat, scope.actorId, args.pedido, due, { todo_dia: DAY, toda_semana: 7 * DAY }[args.repetir] ?? 0);
        schedule.changed();
        return { status: 'confirmed', receipt: { lembrete: idempotencyKey, quando: new Date(due).toISOString() } };
      } },
    { name: 'ver_agendados', read: true, description: 'Lista os lembretes marcados.', label: () => 'ver os lembretes', parameters: object({}),
      execute: async ({ scope }) => db.prepare('SELECT id, text, due, every FROM kernel_schedule WHERE scope=? ORDER BY due').all(own(scope)).map(row => ({ lembrete: row.id, pedido: row.text, quando: new Date(row.due).toISOString(), repete: row.every > 0 })) },
    { name: 'desmarcar', approval: false, description: 'Cancela um lembrete.', label: () => 'cancelar o lembrete', parameters: object({ lembrete: string('Identificador vindo de ver_agendados.') }),
      async execute({ args, scope }) {
        const { changes } = db.prepare('DELETE FROM kernel_schedule WHERE id=? AND scope=?').run(args.lembrete, own(scope));
        return changes ? { status: 'confirmed', receipt: { cancelado: args.lembrete } } : { status: 'failed', error: { message: 'Esse lembrete não existe.' } };
      } },
    { name: 'conferir_acao', read: true, description: 'Procura a prova de uma ação com resultado "unknown". Não executa de novo.', label: () => 'procurar a prova',
      parameters: object({ acao: string('O campo acao do resultado.') }), execute: ({ args, scope }) => reconcile({ scope, actionId: args.acao }) },
  ];
}
