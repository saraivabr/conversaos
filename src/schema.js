/** Confere os argumentos que o modelo mandou. Cobre o que as ferramentas usam do JSON Schema. */
export function checkArgs(schema, value, path = 'argumentos') {
  if (!schema) return undefined;
  const type = Array.isArray(value) ? 'array' : value === null ? 'null' : typeof value;
  if (schema.type === 'integer' ? !Number.isSafeInteger(value) : schema.type && schema.type !== type) return `${path}: esperava ${schema.type}.`;
  if (type === 'number' && !Number.isFinite(value)) return `${path}: número inválido.`;
  if (schema.enum && !schema.enum.includes(value)) return `${path}: use ${schema.enum.join(', ')}.`;
  if (type === 'string' && (value.length < (schema.minLength ?? 0) || value.length > (schema.maxLength ?? 8000))) return `${path}: tamanho inválido.`;
  if (type === 'number' && (value < (schema.minimum ?? -Infinity) || value > (schema.maximum ?? Infinity))) return `${path}: fora do limite.`;
  if (type === 'array') {
    if (value.length < (schema.minItems ?? 0) || value.length > (schema.maxItems ?? 500)) return `${path}: quantidade inválida.`;
    for (const [index, item] of value.entries()) { const problem = checkArgs(schema.items, item, `${path}[${index}]`); if (problem) return problem; }
  }
  if (type === 'object') {
    for (const key of schema.required ?? []) if (!Object.hasOwn(value, key)) return `${path}: falta ${key}.`;
    for (const [key, item] of Object.entries(value)) {
      const known = Object.hasOwn(schema.properties ?? {}, key);
      if (!known) return `${path}: campo desconhecido ${key}.`;
      const problem = checkArgs(schema.properties[key], item, `${path}.${key}`);
      if (problem) return problem;
    }
  }
  return undefined;
}
