// Lesson #54 — API Key Rotation.

import { nextReload, minimumOverlap, simulateRotation, safeRevokeMinute, keyReview } from '../../engine/tools/rotation.js';
import { ROTATION_CLIENTS, ROTATION_DEFAULTS } from '../../data/tools/rotation.js';

const sim = (o) => simulateRotation(o);

export default {
  id: 'api-key-rotation',
  topic: 54,
  title: 'API Key Rotation',
  track: 'security',
  level: 'intermediate',
  module: 10,
  minutes: 25,
  summary: 'Rotating a key means replacing it with a new one and retiring the old one. Routine rotation limits how long a key that leaked without anyone noticing stays useful; emergency rotation shuts out someone who has it. To rotate without breaking anything, publish the new key, keep the old one valid until every service has switched (an overlap at least as long as the slowest service takes to reload), confirm nothing uses the old key, then revoke it. After a leak, revoke at once and accept the brief failures, which is why services should reload secrets quickly.',
  objectives: [
    'Describe the rotation sequence: publish, switch, confirm, revoke.',
    'Compute the failures a hard cut causes and the shortest overlap that causes none.',
    'Decide between overlap and immediate revocation when a key has leaked.',
    'Review a key inventory for keys that are too old or unused, and design services so rotation is cheap.',
  ],
  prerequisites: ['secrets-management'],
  related: ['least-privilege-tools', 'mcp-server-trust', 'audit-logging', 'provider-rate-limits', 'authorization-for-agents'],
  keyTerms: [
    { term: 'key rotation', definition: 'Replacing a credential with a new one and retiring the old one, on a schedule or after a suspected leak.' },
    { term: 'overlap window', definition: 'The time during which both the old and the new key are valid, so services can switch without failing.' },
    { term: 'hard cut', definition: 'Revoking the old key at the same moment the new one is published, with no overlap.' },
    { term: 'revocation', definition: 'Making a key permanently invalid at the provider, so requests with it are refused.' },
    { term: 'reload interval', definition: 'How often a service re-reads its configuration or secrets, and so how long it can keep using an old key.' },
  ],

  sections: {
    easyExample: [
      { type: 'p', text: 'Replace keys regularly, and immediately after a leak, with a short overlap so nothing breaks.' },
      { type: 'p', text: 'When a shop changes its locks, it hands out the new keys first and changes the lock after every employee has one. Changing the lock first locks the night shift out; never changing it means the former employee who kept a copy can still walk in.' },
    ],
    whatIsIt: [
      {
        type: 'flow',
        steps: [
          { label: 'Publish the new key', detail: 'in the secrets store; both valid' },
          { label: 'Services switch', detail: 'at their next reload' },
          { label: 'Confirm', detail: 'nothing uses the old key' },
          { label: 'Revoke the old key', detail: 'requests with it now fail' },
        ],
      },
      { type: 'p', text: '[[Key rotation]] comes in two kinds. **Routine** rotation happens on a schedule your team chooses (for example every 90 days), so a key that leaked unnoticed stops working eventually, and so the procedure is practised. **Emergency** rotation happens the moment you suspect a leak.' },
      { type: 'p', text: 'The course example: three Acme services share one API key and read it from the secrets store on a schedule. `web-api` reloads every 5 minutes (20 requests a minute), `order-worker` every 15 (6 a minute), `nightly-report` every 30 (2 a minute). A new key is published at minute 10, and the simulation counts every request minute by minute for an hour.' },
      { type: 'label', kind: 'simulated' },
      { type: 'p', text: 'Services, request rates and the attacker are invented; the numbers are computed by the engine, not estimated.' },
    ],
    whyNeeded: [
      {
        type: 'list',
        items: [
          '**Leaks are often silent.** A key in an old log or a laptop backup can be used for months before anyone notices.',
          '**People and vendors change.** Someone who had access leaves; a contractor\u2019s laptop is lost.',
          '**A practised procedure is fast.** If rotation is routine, an emergency rotation takes minutes instead of a nervous afternoon.',
          '**Rotation done wrong is an outage.** Revoke too early and your own services fail.',
        ],
      },
    ],
    predict: [
      {
        type: 'predict',
        question: 'At minute 10 the new key is published and the old one revoked at the same moment (a hard cut). Each service switches at its next reload. How many requests fail in the hour?',
        checkId: 'hard',
        options: [
          { text: '132', correct: true, explain: '40 from web-api, 72 from order-worker, 20 from nightly-report.' },
          { text: '0', explain: 'That needs the old key to stay valid until every service has reloaded.' },
          { text: '40', explain: 'That is only web-api; the slower services fail for longer.' },
        ],
      },
    ],
    underTheHood: [
      { type: 'p', text: '**1. Who fails in a [[hard cut]].** A service uses the old key until its next reload after minute 10:' },
      {
        type: 'table',
        caption: 'Hard cut at minute 10 (simulated by the engine).',
        head: ['Service', 'Reloads at', 'Uses the new key from', 'Minutes failing', 'Failed requests'],
        rows: [
          ['web-api', 'every 5 min from minute 2', 'minute 12', '2', '40'],
          ['order-worker', 'every 15 min from minute 7', 'minute 22', '12', '72'],
          ['nightly-report', 'every 30 min from minute 20', 'minute 20', '10', '20'],
          ['total', '', '', '', '132'],
        ],
      },
      { type: 'p', text: '**2. The shortest safe [[overlap window]].** Keep the old key valid until the slowest service has switched. Each service\u2019s next reload after the publish time t is:' },
      { type: 'math', formula: 'next reload = offset + ⌈(t − offset) / interval⌉ × interval', explain: 'Round up to the next reload after t. The minimum overlap is the largest (next reload − t) over all services.' },
      {
        type: 'worked',
        title: 'Minimum overlap for a publish at minute 10',
        checkId: 'overlap',
        steps: [
          { text: 'web-api: 2 + ⌈8 / 5⌉ × 5 = 12', value: '2 minutes after' },
          { text: 'order-worker: 7 + ⌈3 / 15⌉ × 15 = 22', value: '12 minutes after' },
          { text: 'nightly-report: 20 (its first reload)', value: '10 minutes after' },
        ],
        result: 'The largest is 12 minutes: an overlap of 12 gives 0 failed requests; 10 minutes still fails 12 of order-worker\u2019s requests.',
      },
      { type: 'p', text: 'The exact minimum depends on where each service is in its cycle, which you rarely know. The longest [[reload interval]] (30 minutes here) is enough whatever the timing; add a margin for services that are slow to start.' },
      { type: 'p', text: '**3. Confirm with data, not hope.** Watch which key each request uses (many providers show when each key was last used). In the simulation with a 30-minute overlap, the old key is last used at minute 21. Revoking after 5 quiet minutes means minute 27, three minutes earlier than the 30-minute plan and based on evidence.' },
      { type: 'p', text: '**4. When the old key has leaked.** Suppose an attacker has had the old key since minute 5 (30 requests a minute) and you rotate at minute 10. Now the overlap that protects your services also protects the attacker:' },
      {
        type: 'table',
        caption: 'Leak at minute 5, rotation at minute 10 (simulated).',
        head: ['Old key revoked', 'Your failed requests', 'Attacker requests that worked'],
        rows: [
          ['at once (hard cut)', '132', '150'],
          ['after 12 minutes', '0', '510'],
          ['after 30 minutes', '0', '1,050'],
        ],
      },
      { type: 'p', text: 'After a real leak, [[revocation]] comes first: revoke immediately and accept a short outage, or if the provider allows, cut the leaked key\u2019s permissions at once. The lasting fix is making services reload secrets quickly (on a push from the secrets store, or every minute), so that even a hard cut costs almost nothing.' },
      { type: 'p', text: '**5. Review the inventory.** Rotation policies are only useful if someone checks them. A review on 2026-12-21 with a 90-day maximum age and a 30-day "unused" rule:' },
      {
        type: 'table',
        caption: 'Key review (engine/tools/rotation.js; ids and dates invented).',
        head: ['Key', 'Age', 'Last used', 'Action'],
        rows: [
          ['key-web-2026-10', '81 days', 'today', 'ok'],
          ['key-worker-2026-06', '189 days', 'today', 'rotate (too old)'],
          ['key-report-2025-12', '384 days', 'yesterday', 'rotate (too old)'],
          ['key-hackathon-2026-03', '287 days', '286 days ago', 'delete (unused)'],
        ],
      },
      { type: 'p', text: '**6. Design for easy rotation.** One key per service (so you can rotate one service at a time, and logs show which service used a key); keys read from the secrets store at run time, never built into images or code; support for two valid keys at once; and the whole procedure automated and run on schedule.' },
      {
        type: 'callout',
        kind: 'reality',
        title: 'In reality',
        text: 'Providers differ: some allow two active keys per account, some let you set an expiry date on a key, and some do not support overlap at all. Short-lived credentials (OAuth access tokens that expire within hours, or credentials issued by a cloud platform to a running service) avoid much of the problem, because they rotate themselves. Signing keys (for tokens your own service issues) are rotated with key IDs, so verifiers accept both keys during the overlap. The 90-day figure here is an example of a team policy, not a standard.',
      },
    ],
    visual: [
      { type: 'p', text: 'Choose how long the old key stays valid, and whether it has leaked. Each cell is a 5-minute window: ✓ requests that worked, ✗ requests that failed, ● the service has switched.' },
      { type: 'viz', id: 'key-rotation' },
    ],
    code: [
      { type: 'p', text: '`ai.simulateRotation({ overlapMin, leakAt, rotateAt })` runs the hour; `ai.minimumOverlap(clients, t)`, `ai.nextReload(client, t)`, `ai.safeRevokeMinute(sim, quiet)` and `ai.keyReview(keys, options)` are the helpers from this lesson. `ai.rotationClients` holds the three services.' },
      {
        type: 'playground',
        examples: [
          {
            id: 'kr-overlap',
            title: 'Find the safe overlap',
            description: 'Failures for overlaps from 0 to 30 minutes, and the computed minimum.',
            code: `console.log('minimum overlap:', ai.minimumOverlap(ai.rotationClients, 10), 'minutes');
for (const overlapMin of [0, 5, 10, 12, 15, 30]) {
  const s = ai.simulateRotation({ overlapMin });
  console.log(String(overlapMin).padStart(2), 'min overlap → failed requests:', s.totals.failed);
}
`,
          },
          {
            id: 'kr-leak',
            title: 'A leaked key',
            description: 'Your failures against the attacker\u2019s successes, and a key review.',
            code: `for (const overlapMin of [0, 12, 30]) {
  const s = ai.simulateRotation({ overlapMin, leakAt: 5 });
  console.log('revoke after', overlapMin, 'min | yours failed:', s.totals.failed, '| attacker succeeded:', s.totals.attackerOk);
}
console.table(ai.keyReview(ai.keyInventory, { today: '2026-12-21', maxAgeDays: 90 }).map((k) => ({ key: k.id, age: k.ageDays, idle: k.idleDays, action: k.action })));
`,
          },
        ],
      },
    ],
    tradeoffs: [
      {
        type: 'table',
        head: ['Approach', 'Your service', 'An attacker with the old key'],
        rows: [
          ['Hard cut', 'Fails until each service reloads (132 requests here)', 'Stopped at once'],
          ['Fixed overlap (≥ the longest reload interval)', 'No failures', 'Keeps access for the whole overlap'],
          ['Overlap, revoke when the old key goes quiet', 'No failures, shortest overlap', 'Keeps access until your services switch'],
          ['Fast reload (push or every minute) + hard cut', 'At most about a minute of failures', 'Stopped at once'],
          ['Short-lived tokens', 'Rotation is automatic', 'A stolen token expires soon'],
        ],
      },
      { type: 'p', text: 'Routine rotation is about not breaking anything, so use an overlap. Emergency rotation is about shutting someone out, so revoke now. Fast reloads make the two the same.' },
    ],
    mistakes: [
      {
        type: 'list',
        items: [
          '**Revoking first, then deploying the new key.** Every service fails until it reloads.',
          '**Keys baked into container images or code**, so rotating means rebuilding and redeploying everything.',
          '**One key shared by all services**, so one rotation touches everything and logs cannot tell who used it.',
          '**Long overlaps after a leak**, which keep the attacker in.',
          '**Never deleting unused keys**: the forgotten hackathon key is the one nobody watches.',
          '**Assuming "rotated" means "revoked"**: confirm the old key is refused.',
        ],
      },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      {
        type: 'list',
        items: [
          'Rotate in order: publish the new key, let services switch, confirm, revoke the old one.',
          'A hard cut failed 132 requests; an overlap of 12 minutes (the slowest service\u2019s next reload) failed none.',
          'Use usage data to revoke when the old key goes quiet, not on a guess.',
          'After a leak, revoke immediately: every minute of overlap is a minute of access for the attacker (510 requests at 12 minutes).',
          'One key per service, read at run time, reloaded quickly: then rotation is cheap and routine.',
        ],
      },
    ],
  },

  exercises: [
    {
      id: 'kr-thirty',
      type: 'predict',
      difficulty: 'easy',
      title: 'A generous overlap',
      task: 'The old key stays valid for 30 minutes after the new key is published at minute 10. How many requests fail?',
      expected: 'A count.',
      verify: () => (sim({ overlapMin: 30 }).totals.failed === 0 ? 'None' : 'Some'),
      options: [
        { text: 'None', correct: true, why: 'Every service reloads within 30 minutes, so all switch while the old key still works.' },
        { text: 'Some', why: 'The slowest service switches at minute 22, before minute 40.' },
        { text: '132, the same as a hard cut', why: 'The overlap is exactly what prevents those.' },
      ],
      hints: ['When does the slowest service switch?'],
      solution: { explanation: '**None.** 30 minutes is the longest reload interval, which covers any timing. It is longer than needed here (12 would do), which matters if the old key has leaked.' },
    },
    {
      id: 'kr-hard',
      type: 'calculate',
      difficulty: 'easy',
      title: 'Cost of a hard cut',
      task: 'How many requests from order-worker fail in a hard cut at minute 10? It makes 6 requests a minute and switches at minute 22.',
      expected: 'A whole number.',
      answer: 72,
      tolerance: 0,
      verify: () => sim({ overlapMin: 0 }).perClient.find((c) => c.name === 'order-worker').failed,
      hints: ['Minutes 10 to 21 fail.'],
      solution: { explanation: '12 minutes × 6 = **72** requests: the largest share of the 132, because order-worker reloads only every 15 minutes.' },
    },
    {
      id: 'kr-min',
      type: 'calculate',
      difficulty: 'medium',
      title: 'The shortest safe overlap',
      task: 'The new key is published at minute 10. Using each service\u2019s reload schedule, what is the shortest overlap (in minutes) with no failed requests?',
      expected: 'Minutes.',
      answer: 12,
      tolerance: 0,
      verify: () => minimumOverlap(ROTATION_CLIENTS, 10),
      hints: ['Find each service\u2019s next reload at or after minute 10; take the latest; subtract 10.'],
      solution: { explanation: 'web-api 12, order-worker 22, nightly-report 20: the latest is 22, so **12 minutes**.' },
    },
    {
      id: 'kr-attacker',
      type: 'calculate',
      difficulty: 'medium',
      title: 'What the overlap gives the attacker',
      task: 'An attacker has had the old key since minute 5 (30 requests a minute). You publish the new key at minute 10 with a 12-minute overlap. How many attacker requests work?',
      expected: 'A whole number.',
      answer: 510,
      tolerance: 0,
      verify: () => sim({ overlapMin: 12, leakAt: 5 }).totals.attackerOk,
      hints: ['The old key works from minute 5 until it is revoked at minute 22.'],
      solution: { explanation: 'Minutes 5 to 21: 17 × 30 = **510**. A hard cut would have allowed 150 (minutes 5 to 9).' },
    },
    {
      id: 'kr-leak',
      type: 'design',
      difficulty: 'medium',
      title: 'The key is on a public paste site',
      task: 'You discover the live key on a public paste site. Your services reload every 5–30 minutes. What do you do first?',
      expected: 'The first action.',
      options: [
        { text: 'Publish a new key and revoke the leaked one at once, accepting a few minutes of failures', correct: true, why: 'Every minute of overlap is a minute the attacker can use it.' },
        { text: 'Publish a new key with a 30-minute overlap so nothing breaks', why: 'That gives the attacker 30 more minutes.' },
        { text: 'Delete the paste and keep the key', why: 'Copies may already exist.' },
      ],
      hints: ['Who benefits from the overlap?'],
      solution: { explanation: 'Revoke now. Then check the provider\u2019s usage logs for misuse, and make services reload faster so the next emergency costs less.' },
    },
    {
      id: 'kr-build',
      type: 'build',
      difficulty: 'hard',
      title: 'Compute the minimum overlap',
      task: 'Write `nextReload(client, t)` (the first reload at or after minute t, for a client with `offset` and `refreshEveryMin`) and `minimumOverlap(clients, t)` (the largest `nextReload − t`, or 0).',
      expected: 'The same values as the engine for the three services.',
      starter: `function nextReload(client, t) {
  return t; // your code here
}
function minimumOverlap(clients, t) {
  return 0; // your code here
}

console.log(ai.rotationClients.map((c) => nextReload(c, 10)), minimumOverlap(ai.rotationClients, 10));
`,
      checkCode: `const cs = ai.rotationClients;
ai.checkEqual('reloads after minute 10', cs.map((c) => nextReload(c, 10)), [12, 22, 20]);
ai.checkEqual('a reload exactly at t counts', nextReload({ offset: 7, refreshEveryMin: 15 }, 22), 22);
ai.checkEqual('before the first reload', nextReload({ offset: 20, refreshEveryMin: 30 }, 3), 20);
ai.checkEqual('minimum overlap at minute 10', minimumOverlap(cs, 10), 12);
ai.checkEqual('matches the engine at minute 33', minimumOverlap(cs, 33), ai.minimumOverlap(cs, 33));
ai.checkEqual('the simulation agrees: no failures', ai.simulateRotation({ overlapMin: minimumOverlap(cs, 10) }).totals.failed, 0);`,
      hints: ['If t ≤ offset, the answer is offset.', 'Otherwise offset + Math.ceil((t − offset) / interval) × interval.'],
      solution: {
        code: `function nextReload(client, t) {
  if (t <= client.offset) return client.offset;
  return client.offset + Math.ceil((t - client.offset) / client.refreshEveryMin) * client.refreshEveryMin;
}
function minimumOverlap(clients, t) {
  return Math.max(0, ...clients.map((c) => nextReload(c, t) - t));
}

console.log(ai.rotationClients.map((c) => nextReload(c, 10)), minimumOverlap(ai.rotationClients, 10));
`,
        explanation: 'This is only exact when you know every schedule; in practice you add a margin or watch usage. The longest interval (30 minutes) is the safe upper bound.',
      },
    },
    {
      id: 'kr-fix',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'A rotation script that revokes too early',
      task: '`planRevoke({ rotateAt, clients })` returns the minute to revoke the old key, but it returns `rotateAt`: a hard cut every time. Fix it to return `rotateAt` plus the shortest overlap with no failures (use `ai.minimumOverlap`), plus a `margin` in minutes (default 2).',
      expected: 'No failed requests, and revocation no later than the longest reload interval plus the margin.',
      starter: `function planRevoke({ rotateAt, clients, margin = 2 }) {
  return rotateAt;
}

const revokeAt = planRevoke({ rotateAt: 10, clients: ai.rotationClients });
console.log('revoke at minute', revokeAt, '→ failed:', ai.simulateRotation({ rotateAt: 10, overlapMin: revokeAt - 10 }).totals.failed);
`,
      checkCode: `const at = planRevoke({ rotateAt: 10, clients: ai.rotationClients });
ai.checkEqual('revokes at minute 24 (12 + 2 margin)', at, 24);
ai.checkEqual('no failed requests', ai.simulateRotation({ rotateAt: 10, overlapMin: at - 10 }).totals.failed, 0);
const at2 = planRevoke({ rotateAt: 33, clients: ai.rotationClients, margin: 0 });
ai.checkEqual('works for another start time', ai.simulateRotation({ rotateAt: 33, overlapMin: at2 - 33 }).totals.failed, 0);
ai.check('never longer than the longest interval plus margin', at - 10 <= 30 + 2, 'Overlap ' + (at - 10));`,
      hints: ['return rotateAt + ai.minimumOverlap(clients, rotateAt) + margin;'],
      solution: {
        code: `function planRevoke({ rotateAt, clients, margin = 2 }) {
  return rotateAt + ai.minimumOverlap(clients, rotateAt) + margin;
}

const revokeAt = planRevoke({ rotateAt: 10, clients: ai.rotationClients });
console.log('revoke at minute', revokeAt, '→ failed:', ai.simulateRotation({ rotateAt: 10, overlapMin: revokeAt - 10 }).totals.failed);
`,
        explanation: 'The plan follows the services\u2019 real schedules plus a small margin. For an emergency rotation you would call it with no overlap at all, on purpose.',
      },
    },
  ],

  quiz: [
    {
      question: 'What is the right order for a routine rotation?',
      options: [
        { text: 'Publish the new key, let services switch, confirm the old key is unused, revoke it', correct: true, explain: 'Nothing fails, and you know nothing still depends on the old key.' },
        { text: 'Revoke the old key, then publish the new one', explain: 'Every service fails in between.' },
        { text: 'Publish the new key and never revoke the old one', explain: 'Then a leaked old key keeps working.' },
      ],
    },
    {
      question: 'How long should the overlap be for a routine rotation?',
      options: [
        { text: 'At least until the slowest service has reloaded; the longest reload interval is always enough', correct: true, explain: '12 minutes was enough here; 30 covers any timing.' },
        { text: 'Zero: overlaps are unsafe', explain: 'Zero is a hard cut: 132 failed requests here.' },
        { text: 'A week, to be safe', explain: 'Longer than needed keeps a leaked key alive.' },
      ],
    },
    {
      question: 'A key has leaked. Why not use the usual overlap?',
      options: [
        { text: 'The overlap keeps the leaked key working for the attacker', correct: true, explain: '510 attacker requests with 12 minutes vs 150 with a hard cut, in the example.' },
        { text: 'Overlaps are slower to set up', explain: 'Speed of set-up is not the issue.' },
        { text: 'Providers forbid overlaps after a leak', explain: 'It is your decision, and the safe one is to revoke.' },
      ],
    },
    {
      question: 'Which design makes rotation cheapest?',
      options: [
        { text: 'One key per service, read from a secrets store at run time and reloaded quickly', correct: true, explain: 'You can rotate one service at a time, without rebuilding anything.' },
        { text: 'One shared key compiled into every service', explain: 'Rotation means rebuilding and redeploying all of them at once.' },
        { text: 'Keys stored in the repository so everyone has the latest', explain: 'That is a leak, not a distribution method.' },
      ],
    },
  ],

  checks: [
    { id: 'hard', compute: () => { const s = sim({ overlapMin: 0 }); return [s.totals.failed, s.perClient.map((c) => c.failed), s.perClient.map((c) => c.switchedAt)]; }, expected: [132, [40, 72, 20], [12, 22, 20]] },
    { id: 'overlap', compute: () => [ROTATION_CLIENTS.map((c) => nextReload(c, 10)), minimumOverlap(ROTATION_CLIENTS, 10), sim({ overlapMin: 12 }).totals.failed, sim({ overlapMin: 10 }).totals.failed, sim({ overlapMin: 30 }).totals.failed], expected: [[12, 22, 20], 12, 0, 12, 0] },
    { id: 'quiet', compute: () => { const s = sim({ overlapMin: 30 }); return [s.oldLastUsed, safeRevokeMinute(s, 5)]; }, expected: [21, 27] },
    { id: 'leak', compute: () => [0, 12, 30].map((o) => [sim({ overlapMin: o, leakAt: 5 }).totals.failed, sim({ overlapMin: o, leakAt: 5 }).totals.attackerOk]), expected: [[132, 150], [0, 510], [0, 1050]] },
    { id: 'review', compute: () => keyReview(undefined, { today: '2026-12-21', maxAgeDays: 90, unusedDays: 30 }).map((k) => [k.ageDays, k.idleDays, k.action]), expected: [[81, 0, 'ok'], [189, 0, 'rotate (too old)'], [384, 1, 'rotate (too old)'], [287, 286, 'delete (unused)']] },
    { id: 'setup', compute: () => [ROTATION_CLIENTS.map((c) => [c.refreshEveryMin, c.rpm]), ROTATION_DEFAULTS.rotateAt, ROTATION_DEFAULTS.attackerRpm], expected: [[[5, 20], [15, 6], [30, 2]], 10, 30] },
  ],
};
