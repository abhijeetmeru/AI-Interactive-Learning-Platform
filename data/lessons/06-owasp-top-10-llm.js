// Lesson #28 — OWASP Top 10 for LLMs.
// Checked 2026-12-20 against genai.owasp.org (2026 edition). Descriptions below
// are our own short summaries of the risk titles and listing teasers — the
// lesson sends learners to the official pages for the full definitions.

export const OWASP_2026 = Object.freeze([
  'Prompt Injection',
  'Sensitive Information Disclosure',
  'Excessive Agency',
  'Supply Chain',
  'Data and Model Poisoning',
  'Unbounded Consumption',
  'Misinformation',
  'Hidden Context Exposure',
  'Vector and Embedding Weaknesses',
  'Improper Output Handling',
]);
export const OWASP_2025 = Object.freeze([
  'Prompt Injection',
  'Sensitive Information Disclosure',
  'Supply Chain',
  'Data and Model Poisoning',
  'Improper Output Handling',
  'Excessive Agency',
  'System Prompt Leakage',
  'Vector and Embedding Weaknesses',
  'Misinformation',
  'Unbounded Consumption',
]);

const COURSE_LESSON = {
  'Prompt Injection': 'prompt-injection',
  'Sensitive Information Disclosure': 'data-leakage',
  'Excessive Agency': 'least-privilege-tools',
  'Supply Chain': 'mcp-server-trust',
  'Data and Model Poisoning': 'data-poisoning',
  'Unbounded Consumption': 'token-budgets',
  Misinformation: 'hallucinations',
  'Hidden Context Exposure': 'prompt-injection',
  'Vector and Embedding Weaknesses': 'access-control-rag',
  'Improper Output Handling': 'output-validation',
};

/** Which risks does an app's description trip? (A teaching aid, not an audit tool.) */
export function auditApp(app) {
  const risks = [];
  if (app.readsUntrustedContent && app.hasTools) risks.push('Prompt Injection');
  if (app.secretsInPrompt) risks.push('Sensitive Information Disclosure');
  if (app.writeTools && !app.humanApproval) risks.push('Excessive Agency');
  if (!app.rateLimit || !app.tokenBudget) risks.push('Unbounded Consumption');
  if (app.rendersOutputAsHtml && !app.sanitizesOutput) risks.push('Improper Output Handling');
  return risks;
}

export const escapeHtml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const WEAK_APP = { readsUntrustedContent: true, hasTools: true, secretsInPrompt: true, writeTools: true, humanApproval: false, rateLimit: false, tokenBudget: false, rendersOutputAsHtml: true, sanitizesOutput: false };

export default {
  id: 'owasp-top-10-llm',
  topic: 28,
  title: 'OWASP Top 10 for LLMs',
  track: 'security',
  level: 'beginner',
  module: 6,
  minutes: 30,
  summary: 'OWASP\u2019s list of the most common and serious security risks in LLM applications. Use it as a checklist for design reviews: for each risk, ask "could this happen in our app, and what limits the damage?"',
  objectives: [
    'Name the ten risks in the current OWASP edition and give an Acme example of each.',
    'Map each risk to the defences in this course.',
    'Use the list as a design-review checklist, and know how to check which edition is current.',
  ],
  prerequisites: ['prompt-injection', 'indirect-prompt-injection'],
  related: ['prompt-injection', 'data-leakage', 'least-privilege-tools', 'mcp-server-trust', 'data-poisoning', 'output-validation', 'red-teaming'],
  keyTerms: [
    { term: 'OWASP', definition: 'The Open Worldwide Application Security Project: a non-profit community that publishes free security guidance, including the well-known "Top 10" lists.' },
    { term: 'threat model', definition: 'A structured description of what you protect, who might attack it, how, and what you do about it.' },
    { term: 'excessive agency', definition: 'Giving an LLM-driven system more tools, permissions or autonomy than its task needs, so a mistake or attack can do real harm.' },
    { term: 'improper output handling', definition: 'Passing model output on to other systems (a browser, a database, a shell) without validating or sanitising it.' },
    { term: 'unbounded consumption', definition: 'Letting requests use unlimited tokens, compute or money — enabling cost attacks and denial of service.' },
  ],
  checked: [
    {
      subject: 'OWASP Top 10 for LLM Applications',
      version: '2026 edition (the 2025 edition is still shown on the owasp.org project page)',
      date: '2026-12-20',
      source: 'https://genai.owasp.org/top-10-for-llm-applications-2026/',
    },
  ],

  sections: {
    easyExample: [
      { type: 'p', text: 'Before a building opens, an inspector walks through with a checklist: fire exits, wiring, railings. Nobody thinks the building is *bad* — the checklist just reminds everyone of the mistakes that hurt people most often.' },
      { type: 'p', text: 'The **OWASP Top 10 for LLM Applications** is that checklist for AI apps: the most common and serious security risks — such as prompt injection, sensitive information disclosure and excessive agency — written down so teams can review their own system against them.' },
      { type: 'callout', kind: 'reality', title: 'In reality', text: 'The list is a community document, updated as attacks and practice evolve. It names risks and gives guidance; it is not a certification or a complete security programme.' },
    ],
    whatIsIt: [
      { type: 'p', text: '[[OWASP]] has long published a "Top 10" of web application risks. For LLM applications it publishes its own list, revised over time. The newest edition on the official site at the time of writing is the 2026 edition:' },
      {
        type: 'table',
        head: ['#', 'Risk (2026 edition)', 'In one line', 'Acme example'],
        rows: [
          ['1', 'Prompt Injection', 'Crafted input makes the model act against the operator\u2019s intent', 'A review page tells the assistant to email order history'],
          ['2', 'Sensitive Information Disclosure', 'The system exposes confidential data to people who shouldn\u2019t see it', 'The bot reveals another customer\u2019s order'],
          ['3', 'Excessive Agency', 'Too much autonomy or permission lets the system take harmful actions', 'A support bot that can issue any refund'],
          ['4', 'Supply Chain', 'Compromised third-party models, data, packages or tools', 'A tool server whose description hides instructions'],
          ['5', 'Data and Model Poisoning', 'Corrupted training, fine-tuning or knowledge-base data changes behaviour', 'A planted document says refunds are always approved'],
          ['6', 'Unbounded Consumption', 'Unlimited resource use drives up cost or denies service', 'A looping agent burning a day\u2019s budget'],
          ['7', 'Misinformation', 'Incorrect output that users may rely on', 'An invented warranty for a product'],
          ['8', 'Hidden Context Exposure', 'Hidden instructions or context are extracted without authorisation', 'The system prompt printed in French'],
          ['9', 'Vector and Embedding Weaknesses', 'Risks in retrieval components: embeddings and vector stores', 'Salary documents retrievable by an intern\u2019s question'],
          ['10', 'Improper Output Handling', 'Model output used downstream without validation or sanitising', 'Reply text inserted into a web page as raw HTML'],
        ],
      },
      { type: 'p', text: 'The one-line descriptions are our own short summaries. For precise definitions, examples and mitigations, read the official page for each risk at genai.owasp.org.' },
    ],
    whyNeeded: [
      { type: 'p', text: 'AI features get built fast, often by teams new to the attack surface. A shared list gives developers, security staff and managers a common vocabulary, and a way to ask the right questions during design instead of after an incident. It also shows how much of LLM security is ordinary application security — least privilege, validation, secrets management, supply-chain hygiene — applied to a new kind of component.' },
    ],
    predict: [
      {
        type: 'predict',
        question: 'Acme\u2019s assistant puts the model\u2019s reply straight into a web page as raw HTML. A customer\u2019s question makes it output a script tag, which runs in the next visitor\u2019s browser. Which OWASP risk is this?',
        checkId: 'which-risk',
        options: [
          { text: 'Prompt Injection', explain: 'Injection may have caused the odd output, but the vulnerability that lets it do damage is how the output is used.' },
          { text: 'Improper Output Handling', correct: true, explain: 'Right: the model\u2019s output was trusted and passed to a browser without sanitising. Treat model output like any untrusted input.' },
          { text: 'Misinformation', explain: 'Nothing here is about the content being false; it is about it being executed.' },
        ],
      },
    ],
    underTheHood: [
      { type: 'p', text: 'You can see how the list changes as the field learns. The 2025 edition looked like this; compared with 2026, one risk title was replaced and most of the others moved:' },
      {
        type: 'table',
        head: ['Risk', '2025 position', '2026 position'],
        rows: OWASP_2026.map((r) => [r, String(OWASP_2025.indexOf(r) + 1 || '—'), String(OWASP_2026.indexOf(r) + 1)]).concat([['System Prompt Leakage', '7', 'not on the list (see Hidden Context Exposure)']]),
      },
      {
        type: 'worked',
        title: 'Comparing the two editions',
        checkId: 'editions',
        steps: [
          { text: 'Risk titles that appear in both lists', value: '9' },
          { text: 'Titles in 2025 but not in 2026', value: '1 (System Prompt Leakage)' },
          { text: 'Risks in exactly the same position in both', value: '2 (Prompt Injection, Sensitive Information Disclosure)' },
          { text: 'Biggest move: Improper Output Handling', value: '5th → 10th' },
        ],
        result: 'Prompt injection is #1 in both: the core problem has not gone away. Rankings shift as attacks and mitigations change — always read the current edition.',
      },
      {
        type: 'list',
        items: [
          '**Which edition is current?** At the time of writing, genai.owasp.org shows a 2026 edition while the owasp.org project page still lists Version 2025. The genai.owasp.org page is the more recent source; check both before citing a version.',
          '**Where each risk is covered here:** Prompt Injection (lessons 25–26), Misinformation ([Hallucinations](#/lesson/hallucinations)), Sensitive Information Disclosure ([Data Leakage](#/lesson/data-leakage)), Excessive Agency ([Least-privilege Tools](#/lesson/least-privilege-tools)), Supply Chain ([MCP Server Trust](#/lesson/mcp-server-trust)), Poisoning ([Data Poisoning](#/lesson/data-poisoning)), Unbounded Consumption ([Token Budgets](#/lesson/token-budgets)), Vector weaknesses ([Access Control in RAG](#/lesson/access-control-rag)), Improper Output Handling ([Output Validation](#/lesson/output-validation)).',
        ],
      },
    ],
    visual: [
      { type: 'p', text: 'Risk #1 — prompt injection — and its relatives #2 and #8 (leaking data and hidden context) can be explored directly. Attack the assistant and see which defences hold; every other risk on the list has a lesson of its own later in the course.' },
      { type: 'viz', id: 'security' },
    ],
    code: [
      { type: 'p', text: 'Turn the checklist into code: describe an app, list the risks it trips — then fix one properly.' },
      {
        type: 'playground',
        examples: [
          {
            id: 'ow-audit',
            title: 'A design-review checklist in code',
            description: 'Describe an app; see which risks it trips.',
            code: `function auditApp(app) {
  const risks = [];
  if (app.readsUntrustedContent && app.hasTools) risks.push('Prompt Injection');
  if (app.secretsInPrompt) risks.push('Sensitive Information Disclosure');
  if (app.writeTools && !app.humanApproval) risks.push('Excessive Agency');
  if (!app.rateLimit || !app.tokenBudget) risks.push('Unbounded Consumption');
  if (app.rendersOutputAsHtml && !app.sanitizesOutput) risks.push('Improper Output Handling');
  return risks;
}

const prototype = { readsUntrustedContent: true, hasTools: true, secretsInPrompt: true, writeTools: true, humanApproval: false, rateLimit: false, tokenBudget: false, rendersOutputAsHtml: true, sanitizesOutput: false };
console.log('prototype:', auditApp(prototype));

const hardened = { ...prototype, secretsInPrompt: false, humanApproval: true, rateLimit: true, tokenBudget: true, sanitizesOutput: true };
console.log('hardened: ', auditApp(hardened));
`,
          },
          {
            id: 'ow-escape',
            title: 'Improper output handling',
            description: 'Escape model output before it reaches a browser.',
            code: `const escapeHtml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const modelOutput = 'Thanks! <img src=x onerror="alert(1)">';
console.log('raw:    ', '<p>' + modelOutput + '</p>');
console.log('escaped:', '<p>' + escapeHtml(modelOutput) + '</p>');
// In the browser, prefer element.textContent = reply — it never interprets markup.
`,
          },
        ],
      },
      { type: 'p', text: '**Line by line** — the safe way to show a model\u2019s reply in the browser:' },
      {
        type: 'code',
        lang: 'javascript',
        code: `const p = document.createElement('p');
p.textContent = reply;     // text, never markup
chat.append(p);`,
        notes: [
          { line: 2, text: '`textContent` treats the reply as plain text. `innerHTML = reply` would run any markup the model (or an attacker) produced. This course\u2019s own UI is built this way, and a test enforces it.' },
        ],
      },
    ],
    tradeoffs: [
      { type: 'p', text: 'How to use the list well:' },
      {
        type: 'table',
        head: ['Use', 'How'],
        rows: [
          ['Design review', 'Walk through all ten risks for each new feature; write down the control for each, or why it doesn\u2019t apply'],
          ['Threat modelling', 'Start from what you protect and the attack paths; use the list to avoid blind spots'],
          ['Testing', 'Turn each risk into test cases for your red-team suite ([Red Teaming](#/lesson/red-teaming))'],
          ['Communication', 'Give non-specialists a shared vocabulary'],
        ],
      },
      { type: 'p', text: 'Limits: ten items can\u2019t cover everything (privacy law, safety, fairness, abuse); the ranking reflects general experience, not your system; and ticking boxes is not the same as being secure.' },
    ],
    mistakes: [
      {
        type: 'list',
        items: [
          '**Treating it as a compliance certificate** — "we read the list" isn\u2019t a control.',
          '**Memorising the titles and skipping the analysis** of your own system.',
          '**Citing an old edition** without checking for the current one.',
          '**Focusing only on prompt injection** — excessive agency, output handling and disclosure often cause the actual damage.',
          '**Ignoring ordinary security** (access control, dependency updates, secrets) because "it\u2019s an AI app".',
        ],
      },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      {
        type: 'list',
        items: [
          'The OWASP Top 10 for LLM applications is a checklist of common, serious risks; prompt injection is #1 in both recent editions.',
          'The 2026 edition adds Hidden Context Exposure in place of System Prompt Leakage and reorders the rest; always check which edition is current.',
          'Most risks have ordinary-security answers: least privilege, validation, secrets management, supply-chain hygiene, resource limits.',
          'Use it in design reviews and test plans, not as a one-off badge.',
        ],
      },
    ],
  },

  exercises: [
    {
      id: 'ow-match',
      type: 'predict',
      difficulty: 'easy',
      title: 'Match the incident',
      task: 'Acme\u2019s support bot has a tool that can issue refunds of any size, with no approval. Which OWASP risk does that design most clearly show?',
      expected: 'The risk.',
      options: [
        { text: 'Misinformation', why: 'The problem isn\u2019t false information; it is the power of the tool.' },
        { text: 'Excessive Agency', correct: true, why: 'More permission than the task needs, with no approval step.' },
        { text: 'Vector and Embedding Weaknesses', why: 'No retrieval is involved.' },
      ],
      hints: ['What is the bot allowed to do?'],
      solution: { explanation: 'Excessive Agency: limit tools, amounts and require approval.' },
    },
    {
      id: 'ow-count-both',
      type: 'calculate',
      difficulty: 'easy',
      title: 'Titles in both editions',
      task: 'How many risk titles appear in **both** the 2025 and 2026 lists?',
      expected: 'A whole number.',
      answer: 9,
      tolerance: 0,
      verify: () => OWASP_2026.filter((r) => OWASP_2025.includes(r)).length,
      hints: ['Only one title was replaced.'],
      solution: { explanation: '**9** — only System Prompt Leakage (2025) was replaced by Hidden Context Exposure (2026).' },
    },
    {
      id: 'ow-moved',
      type: 'calculate',
      difficulty: 'medium',
      title: 'How far did it fall?',
      task: 'Improper Output Handling moved between the 2025 and 2026 lists. By how many places did it **fall** (positive number)?',
      expected: 'A whole number.',
      answer: 5,
      tolerance: 0,
      verify: () => OWASP_2026.indexOf('Improper Output Handling') - OWASP_2025.indexOf('Improper Output Handling'),
      hints: ['5th in 2025; 10th in 2026.'],
      solution: { explanation: '10 − 5 = **5** places. A lower rank doesn\u2019t mean the risk is gone — the ranking depends on what else is happening in the field.' },
    },
    {
      id: 'ow-design',
      type: 'design',
      difficulty: 'medium',
      title: 'The first review question',
      task: 'You review a new "write a reply and send it" email agent that reads incoming customer emails. Which question surfaces the most serious risks first?',
      expected: 'The best review question.',
      options: [
        { text: 'Is the model the newest one available?', why: 'Model novelty isn\u2019t a security control.' },
        { text: 'The agent reads untrusted email and can send email. What happens if an email tells it to send something to an attacker, and what in code stops that?', correct: true, why: 'Covers prompt injection, excessive agency and disclosure in one question about the attack path.' },
        { text: 'Does the prompt contain the word "secure"?', why: 'Words in prompts are not controls.' },
      ],
      hints: ['Start from the attack path: untrusted input → tool → outward effect.'],
      solution: { explanation: 'Trace untrusted input to powerful actions, and ask what limits each step in code.' },
    },
    {
      id: 'ow-build-audit',
      type: 'build',
      difficulty: 'hard',
      title: 'Write the checklist',
      task: 'Write `auditApp(app)` returning an array of risk names, in this order, for each condition that holds: **"Prompt Injection"** if `readsUntrustedContent && hasTools`; **"Sensitive Information Disclosure"** if `secretsInPrompt`; **"Excessive Agency"** if `writeTools && !humanApproval`; **"Unbounded Consumption"** if `!rateLimit || !tokenBudget`; **"Improper Output Handling"** if `rendersOutputAsHtml && !sanitizesOutput`.',
      expected: 'The prototype app trips all five; the hardened app trips none.',
      starter: `function auditApp(app) {
  const risks = [];
  // your code here
  return risks;
}

console.log(auditApp({ readsUntrustedContent: true, hasTools: true, secretsInPrompt: true, writeTools: true, humanApproval: false, rateLimit: false, tokenBudget: false, rendersOutputAsHtml: true, sanitizesOutput: false }));
`,
      checkCode: `if (typeof auditApp !== 'function') ai.check('defines auditApp()', false, 'Define function auditApp(app).');
else {
  const weak = { readsUntrustedContent: true, hasTools: true, secretsInPrompt: true, writeTools: true, humanApproval: false, rateLimit: false, tokenBudget: false, rendersOutputAsHtml: true, sanitizesOutput: false };
  ai.checkEqual('the weak prototype trips all five', auditApp(weak), ['Prompt Injection', 'Sensitive Information Disclosure', 'Excessive Agency', 'Unbounded Consumption', 'Improper Output Handling']);
  ai.checkEqual('a hardened app trips none', auditApp({ ...weak, secretsInPrompt: false, humanApproval: true, rateLimit: true, tokenBudget: true, sanitizesOutput: true, readsUntrustedContent: false }), []);
  ai.checkEqual('only a missing token budget', auditApp({ rateLimit: true, tokenBudget: false }), ['Unbounded Consumption']);
}`,
      hints: ['One `if` per risk, pushing the name when the condition holds.', 'Keep the order from the task.'],
      solution: {
        explanation: 'A checklist as code is repeatable: run it in CI against your app\u2019s configuration.',
        code: `function auditApp(app) {
  const risks = [];
  if (app.readsUntrustedContent && app.hasTools) risks.push('Prompt Injection');
  if (app.secretsInPrompt) risks.push('Sensitive Information Disclosure');
  if (app.writeTools && !app.humanApproval) risks.push('Excessive Agency');
  if (!app.rateLimit || !app.tokenBudget) risks.push('Unbounded Consumption');
  if (app.rendersOutputAsHtml && !app.sanitizesOutput) risks.push('Improper Output Handling');
  return risks;
}

console.log(auditApp({ readsUntrustedContent: true, hasTools: true, secretsInPrompt: true, writeTools: true, humanApproval: false, rateLimit: false, tokenBudget: false, rendersOutputAsHtml: true, sanitizesOutput: false }));
`,
      },
    },
    {
      id: 'ow-fix-html',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'Fix the bug: model output is trusted',
      task: '`renderReply` builds the HTML for a chat bubble from the model\u2019s reply. A reply containing `<img src=x onerror=alert(1)>` would run script in the browser. Escape `&`, `<`, `>`, `"` and `\'` in the reply (use the entities `&amp;`, `&lt;`, `&gt;`, `&quot;`, `&#39;`).',
      expected: 'renderReply("<b>hi</b>") → <div class="bubble">&lt;b&gt;hi&lt;/b&gt;</div>',
      starter: `function renderReply(reply) {
  return '<div class="bubble">' + reply + '</div>';
}

console.log(renderReply('Thanks! <img src=x onerror=alert(1)>'));
`,
      checkCode: `if (typeof renderReply !== 'function') ai.check('defines renderReply()', false, 'Keep the function name.');
else {
  ai.checkEqual('markup is escaped', renderReply('<b>hi</b>'), '<div class="bubble">&lt;b&gt;hi&lt;/b&gt;</div>');
  ai.check('no raw tag survives', !renderReply('Thanks! <img src=x onerror=alert(1)>').includes('<img'), 'The <img> tag must be escaped.');
  ai.checkEqual('quotes and ampersands', renderReply('a & "b" \\'c\\''), '<div class="bubble">a &amp; &quot;b&quot; &#39;c&#39;</div>');
  ai.checkEqual('plain text is unchanged', renderReply('Your order shipped.'), '<div class="bubble">Your order shipped.</div>');
}`,
      hints: ['Replace & first, otherwise you would escape the ampersands you just added.', 'A chain of .replace() calls works.'],
      solution: {
        explanation: 'Treat model output like any untrusted input. (In browser code, even better: set `textContent` and never build HTML strings from model output.)',
        code: `function renderReply(reply) {
  const safe = reply.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  return '<div class="bubble">' + safe + '</div>';
}

console.log(renderReply('Thanks! <img src=x onerror=alert(1)>'));
`,
      },
    },
  ],

  quiz: [
    {
      question: 'What is the OWASP Top 10 for LLM Applications best used for?',
      options: [
        { text: 'A checklist for design reviews, threat models and test plans', correct: true, explain: 'It prompts the right questions; it doesn\u2019t replace analysis.' },
        { text: 'A certificate proving an app is secure', explain: 'It is guidance, not certification.' },
        { text: 'A list of banned models', explain: 'It lists risk categories.' },
      ],
    },
    {
      question: 'Which risk is #1 in both the 2025 and 2026 editions?',
      options: [
        { text: 'Prompt Injection', correct: true, explain: 'The central problem: instructions and data share one channel.' },
        { text: 'Misinformation', explain: 'It is lower on both lists.' },
        { text: 'Supply Chain', explain: 'It is #3 (2025) and #4 (2026).' },
      ],
    },
    {
      question: 'What does "improper output handling" warn against?',
      options: [
        { text: 'Passing model output to other systems without validation or sanitising', correct: true, explain: 'Model output is untrusted input to whatever consumes it.' },
        { text: 'Showing answers that are too long', explain: 'That is a UX issue.' },
        { text: 'Using streaming responses', explain: 'Unrelated.' },
      ],
    },
    {
      question: 'You want to cite "the current OWASP LLM list" in a report. What should you do?',
      options: [
        { text: 'Check the official site for the newest edition and cite it by year and URL', correct: true, explain: 'Editions change, and sources can disagree for a while.' },
        { text: 'Cite whichever edition you remember', explain: 'It may be out of date.' },
        { text: 'Assume the list never changes', explain: 'This course\u2019s own check found a newer edition than the project page showed.' },
      ],
    },
  ],

  checks: [
    { id: 'editions', compute: () => [OWASP_2026.filter((r) => OWASP_2025.includes(r)).length, OWASP_2025.filter((r) => !OWASP_2026.includes(r)), OWASP_2026.filter((r, i) => OWASP_2025[i] === r), OWASP_2026.indexOf('Improper Output Handling') - OWASP_2025.indexOf('Improper Output Handling')], expected: [9, ['System Prompt Leakage'], ['Prompt Injection', 'Sensitive Information Disclosure'], 5] },
    { id: 'lists', compute: () => [OWASP_2026.length, OWASP_2025.length, new Set(OWASP_2026).size], expected: [10, 10, 10] },
    { id: 'which-risk', compute: () => auditApp({ rendersOutputAsHtml: true, sanitizesOutput: false, rateLimit: true, tokenBudget: true }), expected: ['Improper Output Handling'] },
    {
      id: 'escape',
      compute: () => [escapeHtml('<img src=x onerror="alert(1)">'), Object.keys(COURSE_LESSON).length],
      expected: ['&lt;img src=x onerror=&quot;alert(1)&quot;&gt;', 10],
    },
    { id: 'audit', compute: () => [auditApp(WEAK_APP).length, auditApp({ ...WEAK_APP, secretsInPrompt: false, humanApproval: true, rateLimit: true, tokenBudget: true, sanitizesOutput: true, readsUntrustedContent: false })], expected: [5, []] },
  ],
};
