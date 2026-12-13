import { Validator, type Schema } from '@cfworker/json-schema';
import meta from 'ajv/dist/refs/json-schema-draft-07.json';
import { serve } from './text-worker-utils';
const checkSchema = new Validator(meta as Schema, '7');
function parse(value:string, label:string) {
  let nodes = 0;
  try {
    const parsed = JSON.parse(value, (_, item) => {
      nodes++;
      if (typeof item === 'number' && (!Number.isFinite(item) || Number.isInteger(item) && !Number.isSafeInteger(item))) throw new RangeError();
      return item;
    });
    return { parsed, nodes };
  } catch (error) {
    if (error instanceof RangeError) throw new Error(label + ' contains a number outside the supported safe range.');
    throw new Error(label + ' must be valid JSON.');
  }
}
serve((_, values) => {
  const { parsed: schema } = parse(values.schema, 'The schema');
  const { parsed: data, nodes } = parse(values.input, 'The instance');
  if (schema && typeof schema === 'object' && schema.$schema !== undefined &&
    (typeof schema.$schema !== 'string' || !/^https?:\/\/json-schema\.org\/draft-07\/schema#?$/.test(schema.$schema)))
    throw new Error('Choose a draft-07 schema.');
  const structural = checkSchema.validate(schema);
  if (!structural.valid) throw new Error('Invalid schema at ' + structural.errors[0].instanceLocation + ': ' + structural.errors[0].error);
  const stack = [schema];
  while (stack.length) {
    const s = stack.pop();
    if (typeof s !== 'object' || !s) continue;
    if (typeof s.$ref === 'string' && !s.$ref.startsWith('#')) throw new Error('Use local fragment references. External schema references are disabled.');
    for (const key of ['not','if','then','else','contains','additionalProperties','additionalItems','propertyNames','items']) {
      const child = s[key];
      if (child && !Array.isArray(child)) stack.push(child);
    }
    for (const key of ['anyOf','oneOf','allOf','items']) if (Array.isArray(s[key])) for (const child of s[key]) stack.push(child);
    for (const key of ['properties','patternProperties','definitions','dependencies'])
      if (s[key]) for (const child of Object.values(s[key])) if (!Array.isArray(child)) stack.push(child);
  }
  let result;
  // The validator allocates its full error list before we can truncate it.
  // Avoid millions of simultaneous entries for large invalid collections.
  const shortCircuit = nodes > 50_000;
  try { result = new Validator(schema, '7', shortCircuit).validate(data); }
  catch { throw new Error('Could not validate this schema. Check its patterns, nesting and local references.'); }
  if (result.valid) return 'Valid. The instance matches the schema.';
  const lines = new Set<string>();
  for (const e of result.errors) lines.add(e.instanceLocation + ' — ' + e.error);
  const shown = [...lines].slice(0, 200);
  if (shortCircuit) shown.push('…');
  else if (lines.size > shown.length) shown.push('… and ' + (lines.size - shown.length) + ' more.');
  return 'Invalid instance.\n' + shown.join('\n');
});
