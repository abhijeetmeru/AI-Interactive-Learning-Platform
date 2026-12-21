// Lesson #116 — Multi-tenant Design.

import { tenancyComparison, retrievalLeaks, cacheLeaks, tenantBill, tenantTraffic, TENANTS, SHARED_LIMITS } from '../../engine/production/tenancy.js';

const r1 = (x) => Math.round(x * 10) / 10;
const pct = (x) => Math.round(x * 1000) / 10;
const by = () => Object.fromEntries(tenancyComparison().map((r) => [r.policy, r]));

export default {
  id: 'multi-tenant-design',
  topic: 116,
  title: 'Multi-tenant Design',
  track: 'system-design',
  level: 'advanced',
  module: 19,
  minutes: 35,
  summary: 'When one AI system serves many customer companies (tenants), three things must stay separate: their data, their share of capacity and their bills. This lesson follows Acme\u2019s assistant after it is sold to two other bike shops. A catalogue import by the smallest shop, on a shared first-come-first-served queue, made the largest shop\u2019s customers wait 142 s at p95; fixed quotas protected everyone else but left the import unfinished after 15 minutes; weighted fair sharing kept every shop\u2019s chat under 2 s and still finished the import. A retrieval index or a cache that forgot the tenant answered two-thirds of return questions with another shop\u2019s policy.',
  objectives: [
    'Carry a tenant id from sign-in through every layer, and choose between shared (pooled) and separate (siloed) resources.',
    'Protect tenants from each other\u2019s load with quotas and fair scheduling, and explain the trade-off between them.',
    'Isolate data in retrieval, caches and provider calls, and meter usage per tenant for billing and limits.',
  ],
  prerequisites: ['access-control-rag', 'provider-rate-limits'],
  related: ['semantic-caching', 'prefix-caching', 'token-budgets', 'secrets-management', 'audit-logging'],
  keyTerms: [
    { term: 'tenant', definition: 'One customer organization of a shared system, with its own users, data, settings and bill.' },
    { term: 'noisy neighbour', definition: 'A tenant whose heavy use slows down or blocks the others on shared resources.' },
    { term: 'quota', definition: 'A fixed share of a resource reserved for one tenant; unused quota is not given to others.' },
    { term: 'fair sharing', definition: 'Scheduling that gives each busy tenant capacity in proportion to its weight, and shares what idle tenants leave.' },
    { term: 'tenant isolation', definition: 'Making sure one tenant can never read, change or affect another\u2019s data, beyond what the design allows.' },
  ],
  checked: [
    { subject: 'Claude API workspace limits: organization-level limits, plus user-configurable lower spend and rate limits per workspace "to protect workspaces in your organization from overuse"', version: 'platform.claude.com/docs/en/api/rate-limits', date: '2026-12-21', source: 'platform.claude.com/docs/en/api/rate-limits.md' },
  ],

  sections: {
    easyExample: [
      { type: 'p', text: 'Many customer companies share one system, but each company\u2019s data, limits and keys are kept separate.' },
      { type: 'p', text: 'A block of flats: one building, one water supply, one lift. Each flat has its own key, its own meter and its own post box, and one family moving house should not stop the lift for everyone else all afternoon.' },
    ],
    whatIsIt: [
      { type: 'p', text: 'Acme\u2019s support assistant is now a product. Velo Verde and Ridgeline Bikes (both invented) use it for their own customers. Each is a [[tenant]]. Running one shared system for all of them is cheaper than one system each, but every shared piece needs a rule:' },
      { type: 'table', head: ['Shared piece', 'What can go wrong', 'Rule'], rows: [
        ['Provider rate limit and GPUs', 'One tenant\u2019s burst slows all ([[noisy neighbour]])', 'Per-tenant quotas, fair scheduling'],
        ['Retrieval index', 'Shop B\u2019s documents answer shop A\u2019s customers', 'Filter every search by tenant_id'],
        ['Answer and prompt caches', 'A cached answer crosses tenants', 'tenant_id in every cache key; a cache salt per tenant'],
        ['API keys and secrets', 'One leak exposes everyone', 'Per-tenant keys where possible; never in prompts'],
        ['Bill', 'Who used the tokens?', 'Meter tokens per tenant on every call'],
      ] },
      { type: 'p', text: 'The tenant id must come from the signed-in session, never from the request body or the prompt, and travel with the request through every layer, the way user groups did in [Access Control for RAG](#/lesson/access-control-rag).' },
      { type: 'label', kind: 'simulated' },
      { type: 'p', text: 'The simulation: ten minutes of chat from all three shops (2 requests per second, split 60% Acme, 30% Velo, 10% Ridgeline) through one gateway in front of one provider limit (600 requests and 300,000 input tokens per minute, illustrative). At 120 s Ridgeline starts a catalogue import of 600 requests.' },
    ],
    whyNeeded: [
      { type: 'list', items: [
        '**Tenants\u2019 traffic is uneven.** The smallest shop\u2019s one-off import was more than four times its own ten minutes of chat.',
        '**Data leaks between companies end contracts.** It is the first question a business customer asks.',
        '**Costs must be attributed.** In those ten minutes Ridgeline, 10% of the chat, caused 43.1% of the token bill.',
        '**Plans differ.** A starter plan and a business plan get different limits, models and features.',
      ] },
    ],
    predict: [
      { type: 'predict', question: 'All requests go through one shared queue, first come first served. Ridgeline\u2019s 600 import requests arrive at once. How long do Acme\u2019s chat customers wait (p95) before their requests are sent?', checkId: 'fifo', options: [
        { text: 'About 142 seconds', correct: true, explain: 'Every chat request that arrives after the import waits behind all 600 import requests, for every shop.' },
        { text: 'Under a second, Acme is the biggest customer', explain: 'A FIFO queue does not know who is who.' },
        { text: 'Only Ridgeline\u2019s customers wait', explain: 'Everyone behind the import waits.' },
      ] },
    ],
    underTheHood: [
      { type: 'table', caption: 'Chat wait before sending (p95), three scheduling policies (simulated).', head: ['Scheduling', 'Acme', 'Velo Verde', 'Ridgeline', 'Import finished'], rows: [
        ['One shared queue (FIFO)', '142.4 s', '134.0 s', '134.8 s', 'at 279 s'],
        ['Fixed [[quota]]s (60/30/10%)', '0.0 s', '0.0 s', '5.3 s', 'not within 15 min (264 of 600)'],
        ['Weighted [[fair sharing]], chat first within a tenant', '0.9 s', '0.4 s', '1.6 s', 'at 444 s'],
      ] },
      { type: 'p', text: '**Quotas** give each shop a fixed slice of the limit by plan weight (6 : 3 : 1). Nobody else is affected by Ridgeline\u2019s import, but Ridgeline\u2019s 10% slice made the import crawl, its own chat waited behind it (25 of its 138 chat requests were still not sent after 15 minutes), and the other shops\u2019 unused share sat idle.' },
      { type: 'p', text: '**Fair sharing** gives the next slot to the busy tenant that has used the least relative to its weight, and within a tenant sends chat before bulk work. When Acme and Velo are quiet, Ridgeline\u2019s import gets their spare capacity; when they need it, they get it first. All chat stayed under 2 s, and the import finished at 444 s instead of 279 s: it paid for fairness with a few minutes.' },
      { type: 'worked', title: 'Data isolation checks (300 questions each)', checkId: 'isolation', steps: [
        { text: 'Retrieval over all three shops\u2019 return policies, no tenant filter: answered from another shop\u2019s policy', value: '202' },
        { text: 'The same with a tenant_id filter', value: '0' },
        { text: 'Answer cache keyed by the question only: answers served to the wrong shop', value: '206 of 299 hits' },
        { text: 'Cache keyed by tenant and question', value: '0' },
      ], result: 'Three shops\u2019 return policies are equally relevant to "Can I return my bike?"; without a filter, which one wins is luck. Only the tenant id tells them apart.' },
      { type: 'p', text: '**[[tenant isolation]] beyond data.** A shared prefix cache can leak through timing ([Prefix Caching](#/lesson/prefix-caching): one cache salt per tenant), a semantic cache through shared entries ([Semantic Caching](#/lesson/semantic-caching): tenant in the key), logs and traces through shared dashboards, and fine-tuned models through training on several tenants\u2019 data. Decide for each piece whether it is pooled (shared, separated by tenant_id) or siloed (one per tenant): siloing costs more and isolates more.' },
      { type: 'p', text: '**Meter per tenant.** Record input and output tokens with the tenant id on every call. In the ten simulated minutes the bill was $3.65: Acme 38.8%, Velo 18.1%, Ridgeline 43.1% (chat alone: 60.8%, 28.4%, 10.8%). Per-tenant meters drive invoices, per-tenant budgets ([Token Budgets](#/lesson/token-budgets)) and alerts when one tenant\u2019s use jumps.' },
      { type: 'callout', kind: 'reality', title: 'In reality', text: 'Large tenants often ask for their own provider keys (so usage, limits and data agreements are theirs), their own regions, or their own deployment. Providers offer per-workspace limits for the same reason: the Claude API lets an organization give each workspace its own lower rate and spend limits, which is a quota at the provider. Test isolation like security, with a suite that signs in as tenant A and tries to see tenant B\u2019s documents, cache entries, traces and files.' },
    ],
    visual: [
      { type: 'p', text: 'The three scheduling policies on the same ten minutes, then the isolation checks.' },
      { type: 'viz', id: 'multi-tenant-design' },
    ],
    code: [
      { type: 'p', text: '`ai.runTenancy({ policy })`, `ai.tenancyComparison()`, `ai.retrievalLeaks({ filter })`, `ai.cacheLeaks({ tenantInKey })` and `ai.tenantBill()` are in the playground; `ai.production.tenants` and `ai.production.tenantDocs` hold the shops and their policies.' },
      { type: 'playground', examples: [
        { id: 'mt-policies', title: 'Scheduling', description: 'Each shop\u2019s chat wait under three policies.', code: `for (const r of ai.tenancyComparison()) {
  const w = Object.entries(r.chat).map(([t, s]) => t + ' ' + s.p95.toFixed(1) + 's').join(', ');
  console.log(r.policy.padEnd(6), w, '| import done', r.importDoneAt ? Math.round(r.importDoneAt) + 's' : 'not yet');
}
` },
        { id: 'mt-isolation', title: 'Isolation', description: 'Filters and cache keys.', code: `const show = (label, r) => console.log(label, JSON.stringify(r));
show('retrieval, no filter', ai.retrievalLeaks({ filter: false }));
show('retrieval, filter   ', ai.retrievalLeaks({ filter: true }));
show('cache, question key ', ai.cacheLeaks({ tenantInKey: false }));
show('cache, tenant key   ', ai.cacheLeaks({ tenantInKey: true }));
` },
        { id: 'mt-bill', title: 'The bill', description: 'Tokens and cost per tenant.', code: `const { bill, total } = ai.tenantBill();
for (const [t, b] of Object.entries(bill)) console.log(t.padEnd(10), b.requests, 'requests', '$' + b.cost.toFixed(2), (b.share * 100).toFixed(1) + '%');
console.log('total $' + total.toFixed(2));
` },
      ] },
      { type: 'code', lang: 'js', readOnly: 'The tenant id travels with every call (illustrative)', code: `async function answer(session, question) {
  const tenantId = session.tenantId;                       // from sign-in, never from the request body
  const settings = await tenants.settings(tenantId);       // model, limits, prompt
  await budgets.reserve(tenantId, estimate(question));
  const cached = await cache.get(\`\${tenantId}:\${hash(question)}\`);
  if (cached) return cached;
  const docs = await search(question, { filter: { tenantId } });
  const reply = await gateway.call(tenantId, buildPrompt(settings, docs, question), { cacheSalt: tenantId });
  await meter.record(tenantId, reply.usage);
  return reply;
}`, notes: [{ line: 2, text: 'The one source of truth for which tenant this is.' }, { line: 5, text: 'Every cache key starts with the tenant.' }, { line: 7, text: 'Every search is filtered, before ranking.' }, { line: 8, text: 'The gateway applies per-tenant quotas and fair scheduling; a salt keeps prefix caches apart.' }] },
    ],
    tradeoffs: [
      { type: 'table', head: ['Design', 'Gain', 'Cost'], rows: [
        ['Pooled (shared, filtered by tenant_id)', 'Cheapest; one system to run', 'Isolation depends on every filter being right'],
        ['Siloed (one index, cache or deployment per tenant)', 'Strong isolation; per-tenant tuning', 'More cost and more systems'],
        ['Shared FIFO queue', 'Simple', 'Any tenant\u2019s burst delays all'],
        ['Fixed quotas', 'Strict protection; predictable', 'Idle capacity; a tenant\u2019s own work crawls'],
        ['Fair sharing + priorities', 'Protection and full use of capacity', 'More complex scheduler'],
      ] },
    ],
    mistakes: [
      { type: 'list', items: [
        '**Taking the tenant id from the request.** A user can change it; take it from the session.',
        '**One cache, one index, one log view for all tenants** without the tenant in every key and filter.',
        '**No per-tenant limits.** The smallest customer can take the whole platform down.',
        '**Billing from the provider invoice.** It has no idea which of your customers used what; meter yourself.',
        '**Never testing cross-tenant access.** Isolation bugs are found by customers otherwise.',
      ] },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      { type: 'list', items: [
        'Carry tenant_id from sign-in through every cache, index, call, log and meter.',
        'A shared FIFO queue let one import push every shop\u2019s p95 chat wait over 2 minutes.',
        'Quotas protected others but left capacity idle; fair sharing kept chat under 2 s and still finished the import.',
        'Without tenant filters and keys, 202 of 300 retrieval answers and 206 cache hits crossed shops.',
        'Meter tokens per tenant: Ridgeline was 10% of chat but 43.1% of the bill that day.',
      ] },
    ],
  },

  exercises: [
    {
      id: 'mt-easy-source',
      type: 'predict',
      difficulty: 'easy',
      title: 'Where does tenant_id come from?',
      task: 'Where should the assistant take the tenant id from?',
      expected: 'One option.',
      options: [
        { text: 'The signed-in session (the server-side record of who signed in)', correct: true, why: 'Users cannot change it.' },
        { text: 'A field in the request body', why: 'Anyone can send another tenant\u2019s id.' },
        { text: 'The system prompt', why: 'The model is not an access-control system.' },
      ],
      hints: ['Who can edit each of these?'],
      solution: { explanation: '**The session.** Everything else is user input.' },
    },
    {
      id: 'mt-easy-share',
      type: 'calculate',
      difficulty: 'easy',
      title: 'Weights to shares',
      task: 'Quotas follow plan weights 6 : 3 : 1. What percentage of the limit does the weight-1 tenant get?',
      expected: 'Percent.',
      answer: 10,
      tolerance: 1e-9,
      verify: () => (TENANTS.ridgeline.weight / Object.values(TENANTS).reduce((s, t) => s + t.weight, 0)) * 100,
      hints: ['1 ÷ (6 + 3 + 1).'],
      solution: { explanation: '**10%**, which is why Ridgeline\u2019s 600-request import could not finish in 15 minutes under quotas.' },
    },
    {
      id: 'mt-medium-policy',
      type: 'design',
      difficulty: 'medium',
      title: 'Pick a scheduler',
      task: 'Acme\u2019s rule: no shop\u2019s chat customers may wait more than 2 s (p95) because of another shop, and bulk jobs should finish as soon as capacity allows. Which policy?',
      expected: 'One option.',
      options: [
        { text: 'Weighted fair sharing with chat first', correct: true, why: 'All chat under 2 s, and the import used every spare slot.' },
        { text: 'Fixed quotas', why: 'Chat is protected but the import does not finish in 15 minutes.' },
        { text: 'One shared FIFO queue', why: 'Chat waited over 2 minutes.' },
      ],
      verify: () => { const f = by().fair; return Object.values(f.chat).every((s) => s.p95 < 2) && f.importDoneAt ? 'Weighted fair sharing with chat first' : 'Fixed quotas'; },
      hints: ['Check both rules for each.'],
      solution: { explanation: '**Fair sharing.** It protects like quotas when everyone is busy and uses capacity like FIFO when others are idle.' },
    },
    {
      id: 'mt-medium-leaks',
      type: 'calculate',
      difficulty: 'medium',
      title: 'Leaks without a filter',
      task: 'Retrieval without a tenant filter answered 202 of 300 return questions from another shop\u2019s policy. What percentage is that?',
      expected: 'Percent.',
      answer: 67.3,
      tolerance: 0.05,
      verify: () => { const r = retrievalLeaks({ filter: false }); return pct(r.leaks / r.questions); },
      hints: ['202 ÷ 300.'],
      solution: { explanation: '**67.3%**: about two in three, as you would expect when three equally relevant documents compete and only one is right.' },
    },
    {
      id: 'mt-medium-bill',
      type: 'calculate',
      difficulty: 'medium',
      title: 'Who pays?',
      task: 'In the ten minutes the bill was $3.65 and Ridgeline\u2019s share was 43.1%. How many dollars is that? (Two decimals.)',
      expected: 'Dollars.',
      answer: 1.57,
      tolerance: 0.005,
      verify: () => Math.round(tenantBill().bill.ridgeline.cost * 100) / 100,
      hints: ['Read it from the meter, or 3.65 × 0.431.'],
      solution: { explanation: '**$1.57**, mostly the import. Per-tenant meters make that visible and billable.' },
    },
    {
      id: 'mt-build-fair',
      type: 'build',
      difficulty: 'hard',
      title: 'Weighted fair pick',
      task: 'Write `pickTenant(waiting, used, weights)`: waiting is a list of tenant ids with queued work, used maps tenant → tokens used so far, weights maps tenant → weight. Return the waiting tenant with the smallest used ÷ weight; break ties by name (alphabetical).',
      expected: 'used { acme: 600, ridgeline: 50 }, weights { acme: 6, ridgeline: 1 } → ridgeline (50 < 100).',
      starter: `function pickTenant(waiting, used, weights) {
  return [...waiting].sort((a, b) => used[a] - used[b])[0];
}
`,
      checkCode: `ai.checkEqual('per unit of weight', pickTenant(['acme', 'ridgeline'], { acme: 600, ridgeline: 120 }, { acme: 6, ridgeline: 1 }), 'acme');
ai.checkEqual('small tenant first when behind', pickTenant(['acme', 'ridgeline'], { acme: 600, ridgeline: 50 }, { acme: 6, ridgeline: 1 }), 'ridgeline');
ai.checkEqual('ties by name', pickTenant(['velo', 'acme'], { acme: 60, velo: 30 }, { acme: 6, velo: 3 }), 'acme');
ai.checkEqual('only waiting tenants', pickTenant(['velo'], { acme: 0, velo: 999 }, { acme: 6, velo: 3 }), 'velo');`,
      hints: ['Compare used[t] / weights[t].', 'Then a.localeCompare(b).'],
      solution: {
        code: `function pickTenant(waiting, used, weights) {
  return [...waiting].sort((a, b) => used[a] / weights[a] - used[b] / weights[b] || a.localeCompare(b))[0];
}
`,
        explanation: 'This is the heart of the fair scheduler in the simulation; idle tenants are simply not in the waiting list, so their share goes to whoever is busy.',
      },
    },
    {
      id: 'mt-fix-cache',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'Cache key per tenant',
      task: '`cacheKey(session, question)` builds the answer-cache key from the normalized question only, so shops share answers. Include the tenant from the session (not from the question), as "tenant:question".',
      expected: 'Same question, two tenants → two different keys.',
      starter: `function cacheKey(session, question) {
  return question.trim().toLowerCase();
}
`,
      checkCode: `const q = 'Can I return my bike?';
ai.check('tenants differ', cacheKey({ tenantId: 'acme' }, q) !== cacheKey({ tenantId: 'velo' }, q));
ai.checkEqual('format', cacheKey({ tenantId: 'acme' }, '  Can I return my bike? '), 'acme:can i return my bike?');
ai.check('same tenant shares', cacheKey({ tenantId: 'acme' }, q) === cacheKey({ tenantId: 'acme' }, 'can i return my bike?'));`,
      hints: ['Prefix the key with session.tenantId.'],
      solution: {
        code: `function cacheKey(session, question) {
  return session.tenantId + ':' + question.trim().toLowerCase();
}
`,
        explanation: 'Without it, the simulated cache served 206 answers to the wrong shop. Put the tenant first so it is impossible to forget in a prefix scan or a cache flush.',
      },
    },
  ],

  quiz: [
    {
      question: 'What made Acme\u2019s customers wait 142 s in the FIFO run?',
      options: [
        { text: 'Ridgeline\u2019s 600 import requests were ahead of them in one shared queue', correct: true, explain: 'A noisy neighbour on a shared resource.' },
        { text: 'Acme exceeded its own limit', explain: 'Acme\u2019s traffic did not change.' },
        { text: 'The provider was down', explain: 'Capacity was fine; the queue order was the problem.' },
      ],
    },
    {
      question: 'Why did fixed quotas leave the import unfinished after 15 minutes?',
      options: [
        { text: 'Ridgeline\u2019s 10% slice was all it could use, even while the others left capacity idle', correct: true, explain: 'Quotas do not lend unused capacity.' },
        { text: 'Quotas block bulk work entirely', explain: '264 of 600 were sent.' },
        { text: 'The import had errors', explain: 'It was only slow.' },
      ],
    },
    {
      question: 'Which of these keeps two tenants\u2019 data apart in retrieval?',
      options: [
        { text: 'A tenant_id filter on every search, from the session', correct: true, explain: '202 leaks without, 0 with.' },
        { text: 'Telling the model to answer only about the current shop', explain: 'Module 12 measured prompt-only rules leaking.' },
        { text: 'Better embeddings', explain: 'The policies are all equally relevant.' },
      ],
    },
    {
      question: 'Why meter tokens per tenant in your own system?',
      options: [
        { text: 'The provider bills your whole account; only your meter knows which tenant used what', correct: true, explain: 'It drives invoices, budgets and alerts per tenant.' },
        { text: 'Providers require it', explain: 'It is for your own billing and limits.' },
        { text: 'It makes calls cheaper', explain: 'It makes them attributable.' },
      ],
    },
  ],

  checks: [
    { id: 'fifo', compute: () => r1(by().fifo.chat.acme.p95), expected: 142.4 },
    { id: 'table', compute: () => ['fifo', 'quota', 'fair'].map((k) => { const r = by()[k]; return [r1(r.chat.acme.p95), r1(r.chat.velo.p95), r1(r.chat.ridgeline.p95), r.importDoneAt === null ? null : Math.round(r.importDoneAt)]; }), expected: [[142.4, 134, 134.8, 279], [0, 0, 5.3, null], [0.9, 0.4, 1.6, 444]] },
    { id: 'quota-import', compute: () => [by().quota.importSent, 138 - by().quota.chat.ridgeline.n, by().fair.chat.ridgeline.n], expected: [264, 25, 138] },
    { id: 'fair-under-2', compute: () => Object.values(by().fair.chat).every((s) => s.p95 < 2), expected: true },
    { id: 'isolation', compute: () => [retrievalLeaks({ filter: false }).leaks, retrievalLeaks({ filter: true }).leaks, cacheLeaks({ tenantInKey: false }).leaks, cacheLeaks({ tenantInKey: false }).hits, cacheLeaks({ tenantInKey: true }).leaks], expected: [202, 0, 206, 299, 0] },
    { id: 'bill', compute: () => { const b = tenantBill(); return [Math.round(b.total * 100) / 100, pct(b.bill.acme.share), pct(b.bill.velo.share), pct(b.bill.ridgeline.share)]; }, expected: [3.65, 38.8, 18.1, 43.1] },
    { id: 'chat-bill', compute: () => { const b = tenantBill(tenantTraffic().filter((r) => r.kind === 'chat')); return [pct(b.bill.acme.share), pct(b.bill.velo.share), pct(b.bill.ridgeline.share)]; }, expected: [60.8, 28.4, 10.8] },
    { id: 'setup', compute: () => [TENANTS.acme.chatShare, TENANTS.velo.chatShare, TENANTS.ridgeline.chatShare, SHARED_LIMITS.rpm, SHARED_LIMITS.itpm, tenantTraffic().filter((r) => r.kind === 'bulk').length], expected: [0.6, 0.3, 0.1, 600, 300000, 600] },
    { id: 'import-vs-chat', compute: () => { const t = tenantTraffic(); return t.filter((r) => r.kind === 'bulk').length / t.filter((r) => r.kind === 'chat' && r.tenant === 'ridgeline').length > 4; }, expected: true },
  ],
};
