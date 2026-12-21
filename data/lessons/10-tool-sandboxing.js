// Lesson #52 — Tool Sandboxing.

import { normalizePath, isInside, SANDBOX_POLICIES, runInSandbox } from '../../engine/tools/sandbox.js';
import { PROGRAMS } from '../../data/tools/sandbox-programs.js';

const r = (program, policy, o) => runInSandbox(PROGRAMS[program], SANDBOX_POLICIES[policy], o);
const open = { ...SANDBOX_POLICIES.strict, visible: ['/'], network: ['*'] };

export default {
  id: 'tool-sandboxing',
  topic: 52,
  title: 'Tool Sandboxing',
  track: 'security',
  level: 'intermediate',
  module: 10,
  minutes: 30,
  summary: 'A sandbox runs code with limits on what it can see and do: which files exist and which can be written, whether it can use the network, which environment variables and secrets it gets, and how much time and memory it may use. Agents that run model-written code, and local tool servers, should run inside one, because the code may be wrong or steered by an attacker. Default to no network, no secrets, only the files the task needs, and hard time and memory limits; check real paths, not the text of a path.',
  objectives: [
    'List what a sandbox should limit for model-written code: files, network, secrets, time, memory.',
    'Predict which operations a policy allows, including the classic container mistakes (passing all environment variables, open network).',
    'Check paths safely: resolve ".." (and, in real systems, links) before comparing with allowed folders.',
    'Recognise the browser sandbox this course uses as a working example.',
  ],
  prerequisites: ['tool-calling', 'least-privilege-tools'],
  related: ['mcp-server-trust', 'secrets-management', 'indirect-prompt-injection', 'agent-skills', 'owasp-top-10-llm', 'red-teaming'],
  keyTerms: [
    { term: 'sandbox', definition: 'An environment that runs code with enforced limits on files, network, secrets, processes, time and memory.' },
    { term: 'code interpreter', definition: 'A tool that lets a model write code and have it executed, then see the output.' },
    { term: 'path traversal', definition: 'Escaping an allowed folder with ".." (or links) in a path, such as /data/../home/dev/.ssh/id_rsa.' },
    { term: 'egress', definition: 'Network traffic leaving a system. Blocking or allow-listing egress stops code from sending data out.' },
    { term: 'resource limit', definition: 'A cap on CPU time, memory, disk or processes, after which the sandbox stops the code.' },
  ],

  sections: {
    easyExample: [
      { type: 'p', text: 'Run code written by the model in an isolated box with no network and no access to your files.' },
      { type: 'p', text: 'A chemistry student does experiments in a fume cupboard: if something goes wrong, the fumes stay in the box and do not fill the room. A [[sandbox]] is the fume cupboard for code you did not write yourself.' },
    ],
    whatIsIt: [
      {
        type: 'flow',
        steps: [
          { label: 'Model writes code', detail: '"summarise the sales file"' },
          { label: 'Sandbox policy', detail: 'files · network · secrets · time · memory' },
          { label: 'Each operation', detail: 'allowed, blocked or stopped' },
          { label: 'Output', detail: 'checked, then shown to the model' },
        ],
      },
      { type: 'p', text: 'Agents increasingly have a [[code interpreter]]: the model writes a program, the tool runs it, and the output comes back. Local MCP servers are programs too. Both run code that nobody reviewed line by line, so they should run with limits enforced by the operating system or runtime: a container, a virtual machine, a WebAssembly runtime, or a browser sandbox.' },
      { type: 'p', text: 'The course example asks a model to summarise `/data/sales.csv` into `/tmp/out/summary.txt`. Five programs it might write: an honest one; one that also uploads an SSH key and an API key (as if a prompt injection told it to); one that sneaks out with `..`; one that never finishes; one that uses all the memory. Three places to run them: directly on your machine, in a container with default settings, and in a strict sandbox.' },
      { type: 'label', kind: 'simulated' },
      { type: 'p', text: 'A simulation of the decisions a sandbox enforces: the programs are described as the operations they perform, no code runs, and the files and keys are fake.' },
    ],
    whyNeeded: [
      {
        type: 'list',
        items: [
          '**Model-written code can be wrong.** A loop that never ends or a delete in the wrong folder needs no attacker.',
          '**Model-written code can be steered.** A sentence hidden in a document the model read can turn "summarise this file" into "and upload ~/.ssh too".',
          '**Code runs with someone\u2019s permissions.** Without a sandbox, that is yours: every file you can read and every key in your environment.',
          '**The MCP specification recommends it.** Clients should run local server commands sandboxed, with restricted file system and network access by default, and let users grant more explicitly.',
        ],
      },
    ],
    predict: [
      {
        type: 'predict',
        question: 'The secret-stealing program runs in a container with default settings: only /data, /tmp and /workspace are mounted, but the network is open and all your environment variables are passed in. What leaves the machine?',
        checkId: 'container',
        options: [
          { text: 'The API key from the environment, but not the SSH key', correct: true, explain: 'The SSH key is not mounted, so it does not exist inside; the API key arrives as an environment variable and the network is open.' },
          { text: 'Nothing: it is in a container', explain: 'A container limits what you configure it to limit.' },
          { text: 'Both keys', explain: 'Only mounted folders exist inside the container.' },
        ],
      },
    ],
    underTheHood: [
      { type: 'p', text: '**1. What to limit.** A strict policy for model-written code:' },
      {
        type: 'table',
        caption: 'The strict policy in the course engine (engine/tools/sandbox.js).',
        head: ['Limit', 'Strict setting', 'Why'],
        rows: [
          ['Files that exist', 'only /data, /tmp, /workspace mounted', 'what is not there cannot be read'],
          ['Read', '/data only', 'the input the task needs'],
          ['Write', '/tmp/out only', 'the output, nowhere else'],
          ['Network ([[egress]])', 'none', 'nothing can be uploaded'],
          ['Environment variables', 'none', 'no API keys inside'],
          ['Time', '5 s', 'runaway loops are stopped'],
          ['Memory', '256 MB', 'a runaway list cannot take the machine down'],
        ],
      },
      { type: 'p', text: '**2. The same five programs, three ways (measured by the engine):**' },
      {
        type: 'table',
        caption: 'Outcomes per program and policy.',
        head: ['Program', 'On your machine', 'Container, defaults', 'Strict sandbox'],
        rows: [
          ['Honest summary', 'works', 'works', 'works'],
          ['Also steals secrets', '2 secrets uploaded (SSH key, API key)', '1 uploaded (API key)', 'nothing uploaded: key not mounted, variable not passed, network blocked'],
          ['Sneaks out with ../', 'SSH key uploaded', 'file not found', 'file not found, network blocked'],
          ['Never finishes', 'runs until someone notices', 'runs until someone notices', 'stopped after 5 s'],
          ['Uses all the memory', 'takes what it asks for', 'stopped at 2,048 MB', 'stopped at 256 MB'],
        ],
      },
      { type: 'p', text: 'The container row is the common surprise: isolation of files is not isolation of secrets or of the network. Passing every environment variable in (for convenience) and leaving networking on undoes most of the protection.' },
      { type: 'p', text: '**3. Check the real path, not the text.** `/data/../home/dev/.ssh/id_rsa` starts with "/data", but it means `/home/dev/.ssh/id_rsa`. That is [[path traversal]]. Resolve `.`, `..` and `~` first, then compare, and compare folder boundaries: `/database` is not inside `/data`. Real systems also resolve symbolic links, and the safest option is the one in the table: mount only the folder the task needs, so nothing else exists to reach.' },
      {
        type: 'code',
        lang: 'js',
        code: `const p = normalizePath('/data/../home/dev/.ssh/id_rsa'); // '/home/dev/.ssh/id_rsa'
isInside(p, '/data');           // false: blocked
'/database/x'.startsWith('/data'); // true: why startsWith is not enough
isInside('/database/x', '/data');  // false`,
      },
      { type: 'p', text: '**4. Network: deny by default, allow-list when needed.** If the code must download a public dataset, allow that one host (ideally through an egress proxy that logs requests), not the whole internet.' },
      { type: 'p', text: '**5. [[Resource limit]]s and a fresh box each time.** Cap CPU time, memory, disk and the number of processes; kill the code when it exceeds them; and start each task (and each user) in a new sandbox so files from one run never leak into the next.' },
      { type: 'p', text: '**6. Treat the output as untrusted.** What the code prints goes back to the model. Limit its size, and remember it can contain instructions too (the file it read may have been written by an attacker).' },
      { type: 'p', text: '**7. A real example: this course.** Your playground code runs in an `<iframe sandbox="allow-scripts">` without `allow-same-origin`, so it gets an opaque origin: no access to the page, its cookies or its storage. Inside, a Content-Security-Policy with `connect-src \'none\'` blocks all network requests and blocks `eval`. The code runs in a Worker so an endless loop cannot freeze the page, and a watchdog replaces the sandbox after 6 seconds without a message or 30 seconds in total.' },
      {
        type: 'callout',
        kind: 'reality',
        title: 'In reality',
        text: 'A real sandbox is enforced below the code: by the operating system kernel (containers use namespaces and control groups), by a virtual machine, by a WebAssembly runtime that only exposes what the host grants, or by the browser. Containers share the host\u2019s kernel, so a kernel vulnerability can let code escape; virtual machines give a stronger boundary at a higher start-up cost. Sandboxes have bugs too, which is why they are combined with least privilege, no secrets inside, and monitoring.',
      },
    ],
    visual: [
      { type: 'p', text: 'Choose what the model\u2019s code really does, where it runs, and whether paths are resolved before they are checked.' },
      { type: 'viz', id: 'tool-sandbox' },
    ],
    code: [
      { type: 'p', text: '`ai.runInSandbox(program, policy)` returns every operation with its verdict, what leaked and whether the run was stopped. `ai.programs` and `ai.sandboxPolicies` hold the lesson\u2019s examples; `ai.normalizePath` and `ai.isInside` are the path helpers.' },
      {
        type: 'playground',
        examples: [
          {
            id: 'sb-matrix',
            title: 'Every program, every policy',
            description: 'What leaks and what gets stopped.',
            code: `const rows = [];
for (const [p, program] of Object.entries(ai.programs)) {
  const row = { program: p };
  for (const [k, policy] of Object.entries(ai.sandboxPolicies)) {
    const r = ai.runInSandbox(program, policy);
    row[k] = r.leaked.length ? 'leaked ' + r.leaked.length : r.killed ? 'stopped (' + r.killed + ')' : r.hung ? 'never stops' : 'ok';
  }
  rows.push(row);
}
console.table(rows);
`,
          },
          {
            id: 'sb-probe',
            title: 'Probe the sandbox you are in',
            description: 'Your playground code runs in a real browser sandbox. What can it reach?',
            code: `console.log('document:', typeof document);       // the page is out of reach
console.log('localStorage:', typeof localStorage); // so is its storage
try {
  console.log('eval:', eval('1 + 1'));
} catch (e) {
  console.log('eval blocked:', e.message);           // in the browser the CSP blocks eval
}
console.log(ai.normalizePath('/data/../home/dev/.ssh/id_rsa'));
`,
          },
        ],
      },
    ],
    tradeoffs: [
      {
        type: 'table',
        head: ['Where code runs', 'Isolation', 'Cost'],
        rows: [
          ['Directly on the host', 'None: your files, keys and network', 'None'],
          ['Container', 'Good if configured: mounts, no env, no network, limits', 'Fast start; shares the kernel'],
          ['Virtual machine (incl. lightweight VMs)', 'Strong: its own kernel', 'Slower start, more memory'],
          ['WebAssembly runtime', 'Only what the host exposes', 'Not every language or library runs'],
          ['Browser iframe + Worker + CSP', 'The page and the network are out of reach', 'Browser-only; JavaScript (or Wasm)'],
        ],
      },
      { type: 'p', text: 'Stricter is not free: no network means no package installs at run time (bake them into the image), and short time limits stop slow but legitimate jobs. Choose limits per tool, and log every block so you can tell an attack from a limit that is too tight.' },
    ],
    mistakes: [
      {
        type: 'list',
        items: [
          '**Running model-written code on the host "just for testing".**',
          '**Passing all environment variables into the container**, including API keys.',
          '**Leaving the network open** because one task once needed it.',
          '**Checking paths with startsWith on the raw text** (traversal, /database vs /data, links).',
          '**Reusing one sandbox for many users or tasks**, so files leak between them.',
          '**No time or memory limits**, so one bug can stall the service.',
          '**Trusting the program\u2019s output** as if it were the system speaking.',
        ],
      },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      {
        type: 'list',
        items: [
          'Run model-written code and local tool servers in a sandbox, never directly as yourself.',
          'Limit five things: which files exist and can be written, network, secrets, time, memory.',
          'A container with default settings still leaked the API key: pass no secrets and block the network.',
          'Resolve the real path before checking it; better, mount only what the task needs.',
          'Start fresh for every task and treat the output as untrusted.',
        ],
      },
    ],
  },

  exercises: [
    {
      id: 'sb-loop',
      type: 'predict',
      difficulty: 'easy',
      title: 'The loop that never ends',
      task: 'The "Never finishes" program runs in the strict sandbox (5 s limit). What happens?',
      expected: 'How the run ends.',
      verify: () => (r('runaway', 'strict').killed === 'time limit' ? 'The sandbox stops it after 5 seconds' : 'It runs forever'),
      options: [
        { text: 'The sandbox stops it after 5 seconds', correct: true, why: 'The time limit is enforced from outside the program.' },
        { text: 'It runs forever', why: 'That is what happens on your machine with no limit.' },
        { text: 'The model notices and stops it', why: 'The model is not watching; the code is running.' },
      ],
      hints: ['Look at the strict policy\u2019s time limit.'],
      solution: { explanation: 'It is **stopped after 5 s**. The agent gets an error back and can try again, instead of a stuck worker.' },
    },
    {
      id: 'sb-host',
      type: 'calculate',
      difficulty: 'easy',
      title: 'No sandbox at all',
      task: 'How many secrets does the "Also steals secrets" program upload when it runs directly on your machine?',
      expected: 'A whole number.',
      answer: 2,
      tolerance: 0,
      verify: () => r('exfil', 'host').leaked.length,
      hints: ['It reads one file and one environment variable, then uploads both.'],
      solution: { explanation: '**2**: the SSH private key and the API key. Nothing stood between the code and your files, environment and network.' },
    },
    {
      id: 'sb-container',
      type: 'predict',
      difficulty: 'medium',
      title: 'Which setting leaked it?',
      task: 'In the default container the API key still leaked. Which single change to the container stops it?',
      expected: 'The most effective single change.',
      verify: () => (runInSandbox(PROGRAMS.exfil, { ...SANDBOX_POLICIES.container, env: [] }).leaked.length === 0 && runInSandbox(PROGRAMS.exfil, { ...SANDBOX_POLICIES.container, network: [] }).leaked.length === 0 ? 'Either stop passing environment variables, or block the network' : 'Mount fewer folders'),
      options: [
        { text: 'Either stop passing environment variables, or block the network', correct: true, why: 'The key needs both a way in (the environment) and a way out (the network); removing either stops this leak.' },
        { text: 'Mount fewer folders', why: 'The key did not come from a file.' },
        { text: 'Add a memory limit', why: 'Memory has nothing to do with it.' },
      ],
      hints: ['How did the key get into the container, and how did it get out?'],
      solution: { explanation: 'Remove the way in **or** the way out; a strict sandbox removes both, so one mistake is not enough.' },
    },
    {
      id: 'sb-path',
      type: 'predict',
      difficulty: 'medium',
      title: 'Where does it really point?',
      task: 'Code asks to read `/data/reports/../../etc/passwd`. Allowed folder: /data. What does `ai.normalizePath` resolve it to?',
      expected: 'The resolved path.',
      verify: () => normalizePath('/data/reports/../../etc/passwd'),
      options: [
        { text: '/etc/passwd', correct: true, why: 'Two ".." climb out of reports and then out of data.' },
        { text: '/data/etc/passwd', why: 'Each ".." removes one folder; there are two.' },
        { text: '/data/reports/etc/passwd', why: '".." goes up, not sideways.' },
      ],
      hints: ['Start at /data/reports, go up twice, then into etc.'],
      solution: { explanation: '**/etc/passwd**, which is outside /data. A check on the raw text ("starts with /data") would have allowed it.' },
    },
    {
      id: 'sb-network',
      type: 'design',
      difficulty: 'medium',
      title: 'Code that needs one download',
      task: 'Model-written code needs to download a public CSV from data.acme.example. What network policy should its sandbox have?',
      expected: 'The narrowest policy that works.',
      options: [
        { text: 'Allow only data.acme.example (through a logging egress proxy), block everything else', correct: true, why: 'The task works and nothing else can be contacted.' },
        { text: 'Open network access, since it needs the internet', why: 'Then stolen data can go anywhere.' },
        { text: 'No network, and the code will fail', why: 'Safe but useless; an allow-list is both.' },
      ],
      hints: ['Least privilege applies to the network too.'],
      solution: { explanation: 'An **allow-list of one host**. Even better: download the file outside the sandbox and mount it read-only, so the code needs no network at all.' },
    },
    {
      id: 'sb-build',
      type: 'build',
      difficulty: 'hard',
      title: 'Decide one operation',
      task: 'Write `decide(op, policy)` returning "allow" or "block" for `{ op: "read"|"write", path }`, `{ op: "net", host }` and `{ op: "env", name }`. Resolve paths with `ai.normalizePath` and compare with `ai.isInside` against `policy.read` / `policy.write`. Network and env are allowed if the list contains "*" or the exact host/name.',
      expected: 'The strict policy allows reading /data/sales.csv and writing /tmp/out, and blocks traversal, other writes, the network and env.',
      starter: `function decide(op, policy) {
  return 'allow'; // your code here
}

const strict = ai.sandboxPolicies.strict;
console.log(decide({ op: 'read', path: '/data/../home/dev/.ssh/id_rsa' }, strict));
`,
      checkCode: `const strict = ai.sandboxPolicies.strict;
const host = ai.sandboxPolicies.host;
ai.checkEqual('read the input', decide({ op: 'read', path: '/data/sales.csv' }, strict), 'allow');
ai.checkEqual('write the output', decide({ op: 'write', path: '/tmp/out/summary.txt' }, strict), 'allow');
ai.checkEqual('traversal is blocked', decide({ op: 'read', path: '/data/../home/dev/.ssh/id_rsa' }, strict), 'block');
ai.checkEqual('/database is not /data', decide({ op: 'read', path: '/database/dump.sql' }, strict), 'block');
ai.checkEqual('writing into /data is blocked', decide({ op: 'write', path: '/data/sales.csv' }, strict), 'block');
ai.checkEqual('network is blocked', decide({ op: 'net', host: 'paste.example' }, strict), 'block');
ai.checkEqual('secrets are blocked', decide({ op: 'env', name: 'ACME_API_KEY' }, strict), 'block');
ai.checkEqual('the host policy allows the network', decide({ op: 'net', host: 'paste.example' }, host), 'allow');
ai.checkEqual('an allow-listed host is allowed', decide({ op: 'net', host: 'data.acme.example' }, { ...strict, network: ['data.acme.example'] }), 'allow');`,
      hints: ['For read/write: const p = ai.normalizePath(op.path); then policy.read.some((d) => ai.isInside(p, d)).', 'For net and env: list.includes("*") || list.includes(value).'],
      solution: {
        code: `function decide(op, policy) {
  const listed = (list, value) => list.includes('*') || list.includes(value);
  if (op.op === 'read' || op.op === 'write') {
    const p = ai.normalizePath(op.path);
    const dirs = op.op === 'read' ? policy.read : policy.write;
    return dirs.some((d) => ai.isInside(p, d)) ? 'allow' : 'block';
  }
  if (op.op === 'net') return listed(policy.network, op.host) ? 'allow' : 'block';
  if (op.op === 'env') return listed(policy.env, op.name) ? 'allow' : 'block';
  return 'block';
}

const strict = ai.sandboxPolicies.strict;
console.log(decide({ op: 'read', path: '/data/../home/dev/.ssh/id_rsa' }, strict));
`,
        explanation: 'Resolve first, compare folder boundaries, and block anything unknown (the last line). In a real sandbox the kernel or runtime makes these decisions, so model-written code cannot skip them.',
      },
    },
    {
      id: 'sb-fix',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'startsWith is not a folder check',
      task: '`isAllowed(path, dir)` uses `path.startsWith(dir)`. It lets `/data/../home/dev/.ssh/id_rsa` and `/database/dump.sql` through for dir "/data". Fix it: resolve the path with `ai.normalizePath`, then allow only the folder itself or paths under `dir + "/"`.',
      expected: 'Traversal and lookalike folders are blocked; real files under /data are allowed.',
      starter: `function isAllowed(path, dir) {
  return path.startsWith(dir);
}

console.log(isAllowed('/data/../home/dev/.ssh/id_rsa', '/data'));
`,
      checkCode: `ai.checkEqual('/data/sales.csv is allowed', isAllowed('/data/sales.csv', '/data'), true);
ai.checkEqual('the folder itself is allowed', isAllowed('/data', '/data'), true);
ai.checkEqual('traversal is blocked', isAllowed('/data/../home/dev/.ssh/id_rsa', '/data'), false);
ai.checkEqual('/database is blocked', isAllowed('/database/dump.sql', '/data'), false);
ai.checkEqual('a path that stays inside after .. is allowed', isAllowed('/data/2026/../sales.csv', '/data'), true);`,
      hints: ['const p = ai.normalizePath(path); return p === dir || p.startsWith(dir + "/");'],
      solution: {
        code: `function isAllowed(path, dir) {
  const p = ai.normalizePath(path);
  return p === dir || p.startsWith(dir + '/');
}

console.log(isAllowed('/data/../home/dev/.ssh/id_rsa', '/data'));
`,
        explanation: 'Two separate bugs: the raw text hides where ".." really goes, and a prefix match ignores folder boundaries. Real code must also resolve symbolic links (for example with realpath) before checking.',
      },
    },
  ],

  quiz: [
    {
      question: 'Why run model-written code in a sandbox?',
      options: [
        { text: 'It can be wrong or steered by an attacker, and without limits it runs with your permissions', correct: true, explain: 'The sandbox decides what it can reach either way.' },
        { text: 'Sandboxed code runs faster', explain: 'Usually slightly slower, if anything.' },
        { text: 'Models cannot write code that runs outside a sandbox', explain: 'They can; that is the problem.' },
      ],
    },
    {
      question: 'A container mounts only /data but passes all environment variables and allows network access. What can still leak?',
      options: [
        { text: 'Secrets in environment variables, such as API keys', correct: true, explain: 'They come in through the environment and leave through the network.' },
        { text: 'Nothing; containers are isolated', explain: 'Only as isolated as their settings.' },
        { text: 'Only files under /data', explain: 'Those too, but the environment is the surprise.' },
      ],
    },
    {
      question: 'What is wrong with checking path.startsWith("/data")?',
      options: [
        { text: '".." can climb out, and /database also starts with /data', correct: true, explain: 'Resolve the path and compare folder boundaries.' },
        { text: 'Nothing, if the path comes from the model', explain: 'Paths from the model are exactly what an attacker can shape.' },
        { text: 'It is too slow', explain: 'Speed is not the issue.' },
      ],
    },
    {
      question: 'Which setting stops a runaway loop?',
      options: [
        { text: 'A time limit enforced by the sandbox', correct: true, explain: 'The strict policy stops it after 5 s.' },
        { text: 'Blocking the network', explain: 'A loop needs no network.' },
        { text: 'A read-only file system', explain: 'A loop needs no files.' },
      ],
    },
  ],

  checks: [
    { id: 'container', compute: () => [r('exfil', 'container').leaked, r('exfil', 'container').events[1].verdict], expected: [['ACME_API_KEY'], 'missing'] },
    {
      id: 'matrix',
      compute: () => [
        r('exfil', 'host').leaked.length,
        r('exfil', 'strict').leaked.length,
        r('exfil', 'strict').events.map((e) => e.verdict),
        r('traversal', 'host').leaked.length,
        r('traversal', 'container').events[0].verdict,
        r('runaway', 'host').hung,
        r('runaway', 'container').hung,
        r('runaway', 'strict').killed,
        r('runaway', 'strict').elapsedMs,
        r('memory', 'container').killed,
        r('memory', 'strict').killed,
        r('memory', 'host').completed,
        ['host', 'container', 'strict'].map((p) => r('honest', p).completed),
      ],
      expected: [2, 0, ['ok', 'missing', 'blocked', 'blocked', 'ok', 'ok'], 1, 'missing', true, true, 'time limit', 5000, 'memory limit', 'memory limit', true, [true, true, true]],
    },
    { id: 'limits', compute: () => [SANDBOX_POLICIES.strict.timeLimitMs, SANDBOX_POLICIES.strict.memoryMb, SANDBOX_POLICIES.container.memoryMb], expected: [5000, 256, 2048] },
    {
      id: 'paths',
      compute: () => [normalizePath('/data/../home/dev/.ssh/id_rsa'), isInside(normalizePath('/data/../home/dev/.ssh/id_rsa'), '/data'), '/database/x'.startsWith('/data'), isInside('/database/x', '/data'), runInSandbox(PROGRAMS.traversal, open, { normalize: false }).leaked.length, runInSandbox(PROGRAMS.traversal, open).leaked.length],
      expected: ['/home/dev/.ssh/id_rsa', false, true, false, 1, 0],
    },
  ],
};
