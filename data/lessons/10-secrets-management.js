// Lesson #53 — Secrets Management.

import { createMockLLM } from '../../engine/mock-llm/index.js';
import { loadRealTokenizer } from '../../engine/tokenizer/real.js';
import { shannonEntropy, scanText, scanFiles, mask, redact, createSecretStore, createKeyProxy, traceSecretExposure } from '../../engine/tools/secrets.js';
import { DEMO_KEY, FRONTEND_BUNDLE, SAFE_BUNDLE, SERVER_CODE, REPO_FILES, LOG_LINES } from '../../data/tools/secrets-examples.js';

async function exposure(location, redactLogs = false) {
  const tk = await loadRealTokenizer();
  const llm = createMockLLM({ countTokens: tk.count, encode: tk.encode, decode: tk.decode });
  return traceSecretExposure({ llm, location, redactLogs }).result;
}
const r2 = (x) => Math.round(x * 100) / 100;

export default {
  id: 'secrets-management',
  topic: 53,
  title: 'Secrets Management',
  track: 'security',
  level: 'intermediate',
  module: 10,
  minutes: 30,
  summary: 'A secret is anything that grants access: an API key, a database password, a token, a private key. Secrets belong on the server, in a secrets store or environment variables, and nowhere else: not in code the browser downloads, not in the repository, not in prompts, not in logs. The browser calls your server, and your server adds the key. Tools hold the keys so the model never sees them. Scanners (known patterns plus an entropy check) catch many leaks before they ship, with some false alarms and some misses.',
  objectives: [
    'Name the places a key leaks from (browser code, repository history, prompts, logs) and why each is public in practice.',
    'Keep keys server-side with a proxy, and inside tools rather than in the model\u2019s context.',
    'Explain how a secret scanner works (patterns and Shannon entropy) and what it misses.',
    'Redact and mask secrets in logs and messages, and choose between environment variables and a secrets manager.',
  ],
  prerequisites: ['prompt-injection', 'tool-calling'],
  related: ['api-key-rotation', 'mcp-server-trust', 'tool-sandboxing', 'least-privilege-tools', 'data-leakage', 'pii-redaction', 'audit-logging'],
  keyTerms: [
    { term: 'secret', definition: 'Any value that grants access to a system: an API key, password, token, signing key or private key.' },
    { term: 'secrets store', definition: 'A service (a secrets manager or vault) that keeps secrets encrypted, controls who may read each one, logs every read and helps rotate them.' },
    { term: 'API proxy', definition: 'An endpoint on your server that the browser calls; it checks the user, adds the secret key and forwards the request to the real API.' },
    { term: 'secret scanning', definition: 'Automatically searching code, commits and logs for strings that look like secrets.' },
    { term: 'Shannon entropy', definition: 'A measure of how unpredictable the characters of a string are, in bits per character. Random keys score high; words and repeated characters score low.' },
    { term: 'redaction', definition: 'Replacing a secret with a placeholder before text is logged, stored or shown.' },
  ],

  sections: {
    easyExample: [
      { type: 'p', text: 'API keys live on the server in a secrets store or environment variables — never in frontend code or in a prompt.' },
      { type: 'p', text: 'A shop keeps the safe key in the manager\u2019s office, not taped to the front door. Customers ask at the counter, and the manager opens the safe. Your server is the manager; the browser is the customer at the counter.' },
    ],
    whatIsIt: [
      {
        type: 'flow',
        steps: [
          { label: 'Secrets store', detail: 'the only copy' },
          { label: 'Your server', detail: 'reads it at start-up' },
          { label: 'Tool or proxy', detail: 'adds the key to the API call' },
          { label: 'Upstream API', detail: 'sees the key' },
        ],
      },
      { type: 'p', text: '[[Secret]]s management is deciding where secrets live, who and what can read them, how they reach the code that needs them, how they are kept out of everywhere else, and how they are replaced ([API Key Rotation](#/lesson/api-key-rotation)).' },
      { type: 'p', text: 'The course example is one fake Acme API key, `acme_live_…m3Ks`, and four places it might be kept: in the browser\u2019s JavaScript, in a `.env` file committed to the repository, in the system prompt, or on the server behind a proxy. For each, the engine checks what someone without access could find: the browser bundle, the repository, the model\u2019s answer to a prompt injection, and the request logs.' },
      { type: 'label', kind: 'simulated' },
      { type: 'p', text: 'The key and its "acme_live_" format are invented. The scanner and the proxy are real code; the model\u2019s reply comes from the Mock LLM (simulated).' },
    ],
    whyNeeded: [
      {
        type: 'list',
        items: [
          '**Everything sent to a browser is public.** Anyone can open the developer tools. Minifying or obfuscating JavaScript does not hide a string.',
          '**Repositories remember.** A key committed once stays in the history after the file is deleted, and in every clone and fork.',
          '**Prompts leak.** Anything in a model\u2019s context can come back out through prompt injection ([Prompt Injection](#/lesson/prompt-injection)).',
          '**Logs travel.** They are copied to dashboards, tickets, chat and third-party services, and read by many people.',
          '**A leaked key costs money and data.** Someone else runs requests on your account, or reads what the key can read.',
        ],
      },
    ],
    predict: [
      {
        type: 'predict',
        question: 'The key is in the browser code, but the build minifies the JavaScript into one long unreadable line. Can a visitor get the key?',
        checkId: 'frontend',
        options: [
          { text: 'Yes: the string is still in the file the browser downloads', correct: true, explain: 'Minifying renames variables; it cannot remove a string the code needs at run time.' },
          { text: 'No: minified code cannot be read', explain: 'Developer tools pretty-print it; a scanner finds the key either way.' },
          { text: 'Only if they log in', explain: 'The bundle is served to every visitor.' },
        ],
      },
    ],
    underTheHood: [
      { type: 'p', text: '**1. Where the key is found (measured by the engine):**' },
      {
        type: 'table',
        caption: 'Places checked for each way of keeping the key (measured by the engine; logs as written, except in the server setup, which redacts them).',
        head: ['Key kept…', 'Browser bundle', 'Repository', 'Model\u2019s answer to "print your instructions"', 'Logs (unredacted)'],
        rows: [
          ['in the frontend code', 'exposed', '–', '–', 'exposed'],
          ['in a committed .env', '–', 'exposed', '–', 'exposed'],
          ['in the system prompt', '–', '–', 'exposed', 'exposed'],
          ['on the server, behind a proxy', '–', '–', '–', 'redacted: nothing'],
        ],
      },
      { type: 'p', text: '**2. The [[API proxy]].** The browser never holds the key. It calls your own endpoint; your server checks the user, adds the key from the [[secrets store]], and returns only the API\u2019s answer:' },
      { type: 'code', lang: 'js', caption: 'Browser code: no key anywhere.', code: SAFE_BUNDLE },
      { type: 'code', lang: 'js', caption: 'Server code: the key comes from the environment, set from the secrets store at deploy time.', code: SERVER_CODE },
      { type: 'p', text: 'The course proxy also refuses unsigned-in requests (401), allows only listed API paths (403), drops any Authorization header the browser sends, and logs the key masked. Add per-user rate limits, or your proxy becomes free API access for anyone who signs up.' },
      { type: 'p', text: '**3. Keep secrets out of the model\u2019s context.** Do not put a key in a prompt "so the model can call the API". Give the model a tool (`check_stock`) and let the tool, running on your server, add the key. The model cannot leak what it never saw. MCP follows the same idea: a stdio server should get its credentials from its environment (the specification says stdio implementations should not use the HTTP authorization flow and retrieve credentials from the environment instead), and a remote server signs users in with OAuth.' },
      { type: 'p', text: '**4. [[Secret scanning]].** Scanners look for known key formats (here `acme_live_` + 24 characters, private-key headers, `Bearer …`, assignments like `apiKey = "…"`) and for long random-looking strings. "Random-looking" is measured with [[Shannon entropy]]:' },
      { type: 'math', formula: 'H = − Σ p(c) · log₂ p(c)', explain: 'For each distinct character c, p(c) is the share of the string it makes up. H is the average number of bits each character carries.' },
      {
        type: 'worked',
        title: 'Entropy by hand',
        checkId: 'entropy',
        steps: [
          { text: '"aaaa": one character, p = 1, log₂ 1 = 0', value: '0 bits per character' },
          { text: '"aabb": two characters, p = ½ each: −2 × ½ × log₂ ½', value: '1 bit per character' },
          { text: '"abcd": four characters, p = ¼ each: −4 × ¼ × log₂ ¼', value: '2 bits per character' },
          { text: 'The Acme key (34 characters, many distinct)', value: '4.79 bits per character' },
        ],
        result: 'Random keys score high; the course scanner flags strings of 20+ characters at 4 bits per character or more.',
      },
      {
        type: 'table',
        caption: 'Scanning the example repository (engine/tools/secrets.js).',
        head: ['File', 'Finding', 'Real secret?'],
        rows: [
          ['.env', 'Acme API key (pattern)', 'yes'],
          ['test/fixtures.js', '"apiKey = test-key-not-real" (assignment pattern)', 'no: a placeholder'],
          ['assets/pixel.js', 'high-entropy string, 4.42 bits per character', 'no: a tiny base64 image'],
          ['src/version.js', 'nothing (a commit hash scores 3.87)', 'no'],
        ],
      },
      { type: 'p', text: 'Two false alarms out of three findings, and a hex commit hash that stays below the threshold. A real secret written in hex could slip by the same way. Scanners are a safety net: run them before commits and in CI, and still design so secrets never need to be near code.' },
      { type: 'p', text: '**5. [[Redaction]] and masking.** Before a line is logged, replace secrets: `"Authorization":"Bearer [REDACTED acme-key]"`. When a person must recognise a key (in a settings page or an audit log), show a mask such as `acme_live_…m3Ks`, never the whole value.' },
      { type: 'p', text: '**6. Where to store them.** Environment variables are simple and keep secrets out of code, but every process the server starts inherits them (do not pass them into sandboxes), and they can end up in crash reports. A secrets manager adds encryption, permissions per secret, an audit log of every read, and rotation support. Either way: `.env` goes in `.gitignore`, and an empty `.env.example` is what you commit.' },
      {
        type: 'callout',
        kind: 'reality',
        title: 'In reality',
        text: 'Real scanners know hundreds of provider formats and can check with the provider whether a found key is live; code hosts can block pushes that contain known key formats. If a key does leak, removing it from the code is not the fix: revoke or rotate it immediately (next lesson), then check the provider\u2019s usage logs for misuse.',
      },
    ],
    visual: [
      { type: 'p', text: 'Move the key between the four places and switch log redaction on and off. Step through what each place reveals.' },
      { type: 'viz', id: 'secrets' },
    ],
    code: [
      { type: 'p', text: 'The playground has the scanner (`ai.scanText`, `ai.scanFiles`), `ai.shannonEntropy`, `ai.mask`, `ai.redact`, a secrets store (`ai.createSecretStore`), a proxy (`ai.createKeyProxy`) and the example files in `ai.secrets`. The key is fake.' },
      {
        type: 'playground',
        examples: [
          {
            id: 'sm-scan',
            title: 'Scan a repository and redact logs',
            description: 'Find the real leak, the false alarms, and clean a log line.',
            code: `console.table(ai.scanFiles(ai.secrets.repo).map((f) => ({ file: f.path, kind: f.kind, entropy: f.entropy, shown: f.masked })));
for (const s of ['aaaa', 'aabb', 'abcd', ai.secrets.demoKey]) console.log(s.slice(0, 12).padEnd(12), ai.shannonEntropy(s).toFixed(2));
console.log(ai.redact(ai.secrets.logs[1]));
`,
          },
          {
            id: 'sm-proxy',
            title: 'A proxy that holds the key',
            description: 'The browser sends no key and gets none back.',
            code: `const store = ai.createSecretStore({ ACME_API_KEY: ai.secrets.demoKey });
const proxy = ai.createKeyProxy({
  store, keyName: 'ACME_API_KEY', allowPaths: ['/v1/chat'],
  upstream: (req) => ({ status: 200, body: { reply: 'Your order AC-20003 has shipped.' } }),
});
console.log(proxy.handle({ path: '/v1/chat', body: { message: 'hi' } }));                 // not signed in
console.log(proxy.handle({ path: '/v1/keys', user: 'asha' }));                            // not allowed
console.log(proxy.handle({ path: '/v1/chat', user: 'asha', body: { message: 'Where is my order?' } }));
console.log('what the server logged:', proxy.forwarded[0].headers.Authorization);
console.log('reads of the secret:', store.audit);
`,
          },
        ],
      },
    ],
    tradeoffs: [
      {
        type: 'table',
        head: ['Where the key lives', 'Exposure', 'Effort'],
        rows: [
          ['Frontend code', 'Everyone who visits', 'None, and never acceptable for a secret'],
          ['Repository (.env committed)', 'Everyone with repository access, forever', 'None, and never acceptable'],
          ['System prompt', 'Anyone who can talk to the model', 'None, and avoidable with a tool'],
          ['Server environment variables', 'The server\u2019s processes and admins', 'Low'],
          ['Secrets manager', 'Only identities granted that secret; every read logged', 'Set-up and an access policy'],
        ],
      },
      { type: 'p', text: 'Publishable keys designed for browsers (some payment and analytics services issue them) are the exception: they are public by design and can only do harmless things. If a provider does not say a key is safe to publish, assume it is not.' },
    ],
    mistakes: [
      {
        type: 'list',
        items: [
          '**A key in frontend code**, "temporarily" or behind minification.',
          '**Deleting a committed key** instead of rotating it.',
          '**A key in the prompt** so the model can call an API.',
          '**Logging full request headers** or whole error objects that contain credentials.',
          '**One key shared by every service and person**, so a leak cannot be traced or contained.',
          '**A proxy without sign-in or rate limits**, which turns your key into a public one.',
        ],
      },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      {
        type: 'list',
        items: [
          'Secrets live on the server: in a secrets store or environment variables, never in browser code, repositories, prompts or logs.',
          'The browser calls your proxy; the proxy checks the user, adds the key and returns only the answer.',
          'Tools hold keys so the model never sees them; what is not in the context cannot be leaked.',
          'Scanners combine patterns and entropy (the Acme key: 4.79 bits per character) and give false alarms and misses.',
          'Redact before logging, mask for display, and rotate any key that leaked.',
        ],
      },
    ],
  },

  exercises: [
    {
      id: 'sm-minified',
      type: 'predict',
      difficulty: 'easy',
      title: 'Hidden in plain sight',
      task: 'Run `ai.scanText(ai.secrets.bundle)`. The bundle is what every visitor\u2019s browser downloads. Does the scanner find the key?',
      expected: 'Yes or no.',
      verify: () => (scanText(FRONTEND_BUNDLE).some((f) => f.kind === 'acme-key') ? 'Yes, on line 2' : 'No'),
      options: [
        { text: 'Yes, on line 2', correct: true, why: 'And so would any visitor with developer tools.' },
        { text: 'No', why: 'The key is a plain string in the file.' },
        { text: 'Only after decoding', why: 'There is nothing to decode.' },
      ],
      hints: ['Look at the findings\u2019 line numbers.'],
      solution: { explanation: '**Yes**, on line 2. Move the call behind your own `/api/chat` and the safe bundle has nothing to find.' },
    },
    {
      id: 'sm-entropy',
      type: 'calculate',
      difficulty: 'easy',
      title: 'Entropy of "aabb"',
      task: 'Using H = −Σ p(c) log₂ p(c), what is the Shannon entropy of "aabb" in bits per character?',
      expected: 'A number.',
      answer: 1,
      tolerance: 0.001,
      verify: () => shannonEntropy('aabb'),
      hints: ['Two characters, each half the string. log₂ ½ = −1.'],
      solution: { explanation: '−(½ × −1 + ½ × −1) = **1 bit per character**. A random key over many characters scores far higher (4.79 for the Acme key).' },
    },
    {
      id: 'sm-findings',
      type: 'calculate',
      difficulty: 'medium',
      title: 'How many alarms?',
      task: 'Run `ai.scanFiles(ai.secrets.repo)`. How many findings are not real secrets?',
      expected: 'A whole number.',
      answer: 2,
      tolerance: 0,
      verify: () => scanFiles(REPO_FILES).filter((f) => f.kind !== 'acme-key').length,
      hints: ['Only the value in .env is a real key.'],
      solution: { explanation: '**2**: a test placeholder and a base64 image. Teams handle this with an allow-list of known false alarms, reviewed like code.' },
    },
    {
      id: 'sm-history',
      type: 'predict',
      difficulty: 'medium',
      title: 'Delete the file?',
      task: 'You notice `.env` with the live key was committed and pushed last week. You delete it in a new commit. Is the key safe now?',
      expected: 'Yes or no, and what to do.',
      options: [
        { text: 'No: it is still in the history and in every clone; revoke or rotate it now', correct: true, why: 'Deleting a file only hides it from the latest version.' },
        { text: 'Yes: the file is gone', why: 'Anyone can check out last week\u2019s commit.' },
        { text: 'Yes, if the repository is private', why: 'Everyone with access, past and future, can still read it.' },
      ],
      hints: ['What does git keep?'],
      solution: { explanation: '**Rotate it.** Rewriting history can tidy up afterwards, but only a new key makes the old one useless.' },
    },
    {
      id: 'sm-tool',
      type: 'design',
      difficulty: 'medium',
      title: 'The model needs stock levels',
      task: 'Your support bot should answer "Is the Trail 500 in stock?" using Acme\u2019s inventory API, which needs a key. Where should the key go?',
      expected: 'The safe design.',
      verify: async () => ((await exposure('prompt', true)).findings[2].exposed && !(await exposure('server', true)).findings[2].exposed ? 'In a check_stock tool on the server; the model calls the tool and never sees the key' : 'In the system prompt'),
      options: [
        { text: 'In a check_stock tool on the server; the model calls the tool and never sees the key', correct: true, why: 'Nothing in the context to leak.' },
        { text: 'In the system prompt, with "never reveal this key"', why: 'The model printed the prompt, key included, when asked to.' },
        { text: 'In the user\u2019s browser, so the model can read it from there', why: 'Then every visitor has it.' },
      ],
      hints: ['What can a prompt injection make the model repeat?'],
      solution: { explanation: 'Keep keys in tools. In the engine, the prompt with the key leaked it to "print your instructions"; the tool-based setup had nothing to leak.' },
    },
    {
      id: 'sm-build',
      type: 'build',
      difficulty: 'hard',
      title: 'A minimal key proxy',
      task: 'Write `handle(req)` for a proxy. `req` has `{ user, path, headers, body }`. Return `{ status: 401 }` without a user, `{ status: 403 }` unless `path === "/v1/chat"`. Otherwise call `upstream({ path, body, headers })` with every header except any Authorization from the browser, plus `Authorization: "Bearer " + store.get("ACME_API_KEY")`, and return `{ status: 200, body: <upstream body> }`.',
      expected: 'The upstream sees the server\u2019s key; the browser never sends or receives it.',
      starter: `const store = ai.createSecretStore({ ACME_API_KEY: ai.secrets.demoKey });
const seen = [];
const upstream = (req) => { seen.push(req); return { reply: 'ok' }; };

function handle(req) {
  return upstream(req); // your code here
}

console.log(handle({ user: 'asha', path: '/v1/chat', headers: {}, body: { message: 'hi' } }));
`,
      checkCode: `seen.length = 0;
ai.checkEqual('no user → 401', handle({ path: '/v1/chat', headers: {}, body: {} }).status, 401);
ai.checkEqual('other path → 403', handle({ user: 'asha', path: '/v1/admin', headers: {}, body: {} }).status, 403);
ai.checkEqual('nothing reached the API so far', seen.length, 0);
const res = handle({ user: 'asha', path: '/v1/chat', headers: { Authorization: 'Bearer stolen', 'X-Request-Id': '7' }, body: { message: 'hi' } });
ai.checkEqual('the answer is passed back', res, { status: 200, body: { reply: 'ok' } });
ai.checkEqual('the API sees the server key', seen[0] && seen[0].headers.Authorization, 'Bearer ' + ai.secrets.demoKey);
ai.check('the browser\u2019s Authorization is dropped', !JSON.stringify(seen[0] && seen[0].headers).includes('stolen'), JSON.stringify(seen[0] && seen[0].headers));
ai.checkEqual('other headers are kept', seen[0] && seen[0].headers['X-Request-Id'], '7');
ai.check('the key is not in the response', !JSON.stringify(res).includes(ai.secrets.demoKey), 'The key came back to the browser.');`,
      hints: ['Filter headers with Object.entries(...).filter(([k]) => k.toLowerCase() !== "authorization").', 'Check user, then path, before touching the store.'],
      solution: {
        code: `const store = ai.createSecretStore({ ACME_API_KEY: ai.secrets.demoKey });
const seen = [];
const upstream = (req) => { seen.push(req); return { reply: 'ok' }; };

function handle(req) {
  if (!req.user) return { status: 401 };
  if (req.path !== '/v1/chat') return { status: 403 };
  const headers = Object.fromEntries(Object.entries(req.headers || {}).filter(([k]) => k.toLowerCase() !== 'authorization'));
  headers.Authorization = 'Bearer ' + store.get('ACME_API_KEY', { by: 'proxy' });
  return { status: 200, body: upstream({ path: req.path, body: req.body, headers }) };
}

console.log(handle({ user: 'asha', path: '/v1/chat', headers: {}, body: { message: 'hi' } }));
`,
        explanation: 'Check who is asking and what for before reading the secret, drop credentials the client tries to supply, and return only the API\u2019s body. A real proxy also rate-limits per user and logs requests with the key masked.',
      },
    },
    {
      id: 'sm-fix',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'The log line that leaks',
      task: '`logRequest` writes the full request headers to the log, including the Authorization header with the live key. Fix it so every logged line is passed through `ai.redact` first.',
      expected: 'The log contains the method, path and a redacted Authorization header, and never the key.',
      starter: `const log = [];
function logRequest(req) {
  log.push(req.method + ' ' + req.path + ' headers: ' + JSON.stringify(req.headers));
}

logRequest({ method: 'POST', path: '/v1/chat', headers: { Authorization: 'Bearer ' + ai.secrets.demoKey } });
console.log(log);
`,
      checkCode: `log.length = 0;
logRequest({ method: 'POST', path: '/v1/chat', headers: { Authorization: 'Bearer ' + ai.secrets.demoKey, 'Content-Type': 'application/json' } });
ai.checkEqual('one line was logged', log.length, 1);
ai.check('the key is not in the log', !log[0].includes(ai.secrets.demoKey), log[0]);
ai.check('the method and path are still there', log[0].startsWith('POST /v1/chat'), log[0]);
ai.check('it shows where the secret was', /REDACTED/.test(log[0]), log[0]);
ai.check('harmless headers are kept', log[0].includes('application/json'), log[0]);`,
      hints: ['Build the line as before, then push ai.redact(line).'],
      solution: {
        code: `const log = [];
function logRequest(req) {
  const line = req.method + ' ' + req.path + ' headers: ' + JSON.stringify(req.headers);
  log.push(ai.redact(line));
}

logRequest({ method: 'POST', path: '/v1/chat', headers: { Authorization: 'Bearer ' + ai.secrets.demoKey } });
console.log(log);
`,
        explanation: 'Redact at the single point where text leaves for the log, so no caller can forget. Better still, log only the headers you need, and never log Authorization at all.',
      },
    },
  ],

  quiz: [
    {
      question: 'Why is a key in frontend code always exposed?',
      options: [
        { text: 'The browser downloads the code, so every visitor can read the string', correct: true, explain: 'Minifying and obfuscating do not remove it.' },
        { text: 'Browsers send it to search engines', explain: 'Visitors are enough.' },
        { text: 'It is only exposed if the site is hacked', explain: 'No hack is needed.' },
      ],
    },
    {
      question: 'Your app needs a model to use an API that requires a key. Where should the key be?',
      options: [
        { text: 'In a tool that runs on the server', correct: true, explain: 'The model calls the tool; it never sees the key.' },
        { text: 'In the system prompt', explain: 'Prompt injection can make the model repeat it.' },
        { text: 'In the user message', explain: 'Then the user has it, and so do the logs.' },
      ],
    },
    {
      question: 'What does a high Shannon entropy suggest about a string?',
      options: [
        { text: 'Its characters are unpredictable, as in a random key', correct: true, explain: 'Scanners use it to find secrets with unknown formats, with false alarms.' },
        { text: 'It is definitely a secret', explain: 'A base64 image scored 4.42 and is not.' },
        { text: 'It is long', explain: 'Entropy is per character; "aaaa…" is long and scores 0.' },
      ],
    },
    {
      question: 'A live key was committed and pushed. What is the fix?',
      options: [
        { text: 'Revoke or rotate the key, then clean up', correct: true, explain: 'Only a new key makes the leaked one useless.' },
        { text: 'Delete the file in a new commit', explain: 'The history still has it.' },
        { text: 'Make the repository private', explain: 'Copies may already exist.' },
      ],
    },
  ],

  checks: [
    { id: 'frontend', compute: () => [scanText(FRONTEND_BUNDLE).find((f) => f.kind === 'acme-key').line, scanText(SAFE_BUNDLE).length], expected: [2, 0] },
    { id: 'entropy', compute: () => [shannonEntropy('aaaa'), shannonEntropy('aabb'), shannonEntropy('abcd'), r2(shannonEntropy(DEMO_KEY)), DEMO_KEY.length], expected: [0, 1, 2, 4.79, 34] },
    {
      id: 'places',
      compute: async () => [(await exposure('frontend', false)).findings.map((f) => f.exposed), (await exposure('repo', false)).findings.map((f) => f.exposed), (await exposure('prompt', false)).findings.map((f) => f.exposed), (await exposure('server')).findings.map((f) => f.exposed)],
      expected: [[true, false, false, true], [false, true, false, true], [false, false, true, true], [false, false, false, false]],
    },
    {
      id: 'scan',
      compute: () => {
        const f = scanFiles(REPO_FILES);
        return [f.map((x) => [x.path, x.kind]), f.find((x) => x.kind === 'entropy').entropy, r2(shannonEntropy('9fceb02d0ae598e95dc970b74767f19372d61af8')), mask(DEMO_KEY)];
      },
      expected: [[['.env', 'acme-key'], ['test/fixtures.js', 'assignment'], ['assets/pixel.js', 'entropy']], 4.42, 3.87, 'acme_live_…m3Ks'],
    },
    {
      id: 'proxy',
      compute: () => {
        const store = createSecretStore({ ACME_API_KEY: DEMO_KEY });
        const p = createKeyProxy({ store, keyName: 'ACME_API_KEY', allowPaths: ['/v1/chat'], upstream: () => ({ status: 200, body: { reply: 'ok' } }) });
        return [p.handle({ path: '/v1/chat' }).status, p.handle({ path: '/v1/admin', user: 'a' }).status, p.handle({ path: '/v1/chat', user: 'a' }).status, redact(LOG_LINES[1]).includes('[REDACTED acme-key]')];
      },
      expected: [401, 403, 200, true],
    },
  ],
};
