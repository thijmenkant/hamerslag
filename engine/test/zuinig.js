// Zuinig denken: elke AI-aanroep stuurt effort 'low' mee, en weigert de API dat, dan gaat het zonder door.
import assert from 'node:assert';
process.env.ANTHROPIC_API_KEY = 'test';
const { vraagJson, verbruik } = await import('../llm.js');
const verzonden = [];
let weiger = false;
globalThis.fetch = async (url, opts) => {
  const body = JSON.parse(opts.body); verzonden.push(body);
  if (weiger && body.output_config) return { ok: false, status: 400, json: async () => ({ error: { message: 'output_config.effort: not supported' } }) };
  return { ok: true, status: 200, json: async () => ({ content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: '{"ok":1}' }], usage: { input_tokens: 100, output_tokens: 20 }, stop_reason: 'end_turn' }) };
};
assert.deepEqual(await vraagJson('x'), { ok: 1 });
assert.equal(verzonden[0].output_config.effort, 'low', 'standaard kort nadenken');
await vraagJson('x', { effort: 'medium' });
assert.equal(verzonden[1].output_config.effort, 'medium');
weiger = true; verzonden.length = 0;
assert.deepEqual(await vraagJson('x'), { ok: 1 }, 'vangnet: zonder effort opnieuw');
assert.equal(verzonden.length, 2); assert.equal(verzonden[1].output_config, undefined);
assert.ok(verbruik.calls >= 3);
console.log('✓ zuinig denken: effort low, medium voor de voorspelling, vangnet werkt');
