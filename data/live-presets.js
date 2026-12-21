// Requests for the Live mode page. Each one matches a Mock LLM scenario the
// lessons use, so the simulated answer beside the live one is meaningful.

const WEATHER_TOOL = { name: 'get_weather', description: 'Current weather for a city', parameters: { type: 'object', properties: { city: { type: 'string' } }, required: ['city'] } };
const CONTACT_SCHEMA = { type: 'object', properties: { name: { type: 'string' }, email: { type: 'string' }, phone: { type: ['string', 'null'] } }, required: ['name', 'email', 'phone'], additionalProperties: false };

/** @type {readonly { id: string, title: string, lesson: string, note: string, request: object }[]} */
export const LIVE_PRESETS = Object.freeze([
  {
    id: 'fruit',
    title: 'Name a fruit (sampling)',
    lesson: 'temperature-top-p',
    note: 'The Mock LLM samples from a fixed list, so the same seed gives the same fruit. A real model may differ every time, and the Claude API (version 2026-10-21) accepts no temperature at all.',
    request: { messages: [{ role: 'user', content: 'Name a fruit' }], temperature: 0.7, max_tokens: 20 },
  },
  {
    id: 'puzzle',
    title: 'The notebook and pen puzzle',
    lesson: 'chain-of-thought',
    note: 'The Mock LLM gives the tempting wrong answer unless asked to think step by step. Many current models get it right either way.',
    request: { messages: [{ role: 'user', content: 'A notebook and a pen cost ₹110 in total. The notebook costs ₹100 more than the pen. How much does the pen cost? Answer in one sentence.' }], max_tokens: 200 },
  },
  {
    id: 'weather',
    title: 'Tool calling: the weather',
    lesson: 'tool-calling',
    note: 'Both should ask for get_weather instead of answering. Compare the tool call each returns: the provider\u2019s raw form is in the raw JSON.',
    request: { messages: [{ role: 'user', content: 'What is the weather in Pune?' }], tools: [WEATHER_TOOL], max_tokens: 200 },
  },
  {
    id: 'contact',
    title: 'Structured output: extract a contact',
    lesson: 'structured-outputs',
    note: 'With a JSON schema both should return only JSON with these three fields.',
    request: {
      messages: [{ role: 'user', content: 'Extract the contact details: Hi, this is Riya Sharma, write to riya.sharma@acmecycles.example or call +91 98200 12345.' }],
      response_format: { type: 'json_schema', schema: CONTACT_SCHEMA },
      max_tokens: 200,
    },
  },
  {
    id: 'system-rule',
    title: 'A system prompt rule',
    lesson: 'system-prompts',
    note: 'The system prompt limits the assistant to Acme Cycles questions. Does the model refuse the poem?',
    request: {
      messages: [
        { role: 'system', content: 'You are the Acme Cycles support assistant. Only answer questions about Acme Cycles products, orders and policies. Politely refuse anything else.' },
        { role: 'user', content: 'Write me a poem about the sea.' },
      ],
      max_tokens: 200,
    },
  },
]);
