// Lesson #46 — Agent Skills.

import { createMockLLM } from '../../engine/mock-llm/index.js';
import { loadRealTokenizer } from '../../engine/tokenizer/real.js';
import { traceAgentRun } from '../../engine/agent.js';
import { discoverSkills, validateSkill, parseSkillFile, catalogXml, tokenReport, monthsBetween, traceSkillRun, skillContent } from '../../engine/agents/skills.js';
import { SKILL_FILES, SKILL_ORDERS, SKILL_TASKS } from '../agents/skills.js';

const found = discoverSkills(SKILL_FILES);
async function skillRun(task) {
  const tk = await loadRealTokenizer();
  const llm = createMockLLM({ countTokens: tk.count, encode: tk.encode, decode: tk.decode });
  return traceSkillRun({ llm, skills: found.skills, task, executors: { get_order: ({ order_id }) => SKILL_ORDERS[order_id] ?? { error: `No order with ID ${order_id}` } }, extraTools: [{ name: 'get_order', description: 'Look up an Acme order by its ID', parameters: { type: 'object', properties: { order_id: { type: 'string' } }, required: ['order_id'] } }], countTokens: tk.count, traceAgentRun });
}
const report = async () => tokenReport(found.skills, (await loadRealTokenizer()).count);
/** Illustrative scale: tokens loaded up front with and without progressive disclosure. */
const scale = ({ skills, catalog, body, activated }) => ({ everything: skills * (catalog + body), disclosed: skills * catalog + activated * body });

export default {
  id: 'agent-skills',
  topic: 46,
  title: 'Agent Skills',
  track: 'agents',
  level: 'intermediate',
  module: 9,
  minutes: 35,
  summary: 'An Agent Skill is a folder with a SKILL.md file: YAML frontmatter (a name and a description of what it does and when to use it) followed by instructions, plus optional scripts, references and assets. Agents load skills progressively: every name and description at the start, a skill\u2019s full instructions only when a task needs it, and its other files only when the instructions call for them. That keeps many skills available for a small, constant cost.',
  objectives: [
    'Write a valid SKILL.md: frontmatter fields and their rules, instructions, and optional folders.',
    'Explain progressive disclosure (catalog → instructions → resources) and measure what it saves.',
    'Implement the client side: discover skills, validate them leniently, build the catalog, activate a skill with a dedicated tool or a slash command.',
    'Treat skills from untrusted places as untrusted instructions and code.',
  ],
  prerequisites: ['tool-calling', 'system-prompts'],
  related: ['context-windows', 'mcp-servers', 'mcp-server-trust', 'tool-sandboxing', 'context-engineering', 'prompt-injection'],
  checked: [
    {
      subject: 'Agent Skills specification: SKILL.md format, frontmatter rules, optional folders, progressive disclosure, validation',
      version: 'Specification page as published (the page gives no version number)',
      date: '2026-12-21',
      source: 'https://agentskills.io/specification',
    },
    {
      subject: 'Agent Skills client guide "How to add skills support to your agent": discovery, lenient validation, catalog, activation, context management',
      version: 'Guide page as published (no version number)',
      date: '2026-12-21',
      source: 'https://agentskills.io/client-implementation/adding-skills-support',
    },
  ],
  keyTerms: [
    { term: 'skill', definition: 'A folder containing a SKILL.md file (metadata and instructions for one kind of task) and optionally scripts, reference documents and assets.' },
    { term: 'frontmatter', definition: 'The YAML block between --- lines at the top of SKILL.md. It must contain name and description; license, compatibility, metadata and allowed-tools are optional.' },
    { term: 'progressive disclosure', definition: 'Loading skills in tiers: name and description of every skill at startup, the full SKILL.md body when a skill is activated, other files only when needed.' },
    { term: 'skill catalog', definition: 'The list of every available skill\u2019s name and description that the model sees from the start, for example as an available_skills XML block.' },
    { term: 'activation', definition: 'Loading a skill\u2019s full instructions into the conversation, chosen by the model (a file read or an activate_skill tool call) or by the user (for example a /skill-name command).' },
  ],

  sections: {
    easyExample: [
      { type: 'p', text: 'A folder with instructions (and optional scripts) for one kind of task, e.g. "how to make a PDF report", loaded only when the task needs it.' },
      { type: 'p', text: 'A new colleague does not memorise every procedure manual on day one. They know which manuals exist and open the right one when a task comes up. A [[skill]] is one such manual for an agent; the agent sees the shelf of titles all the time and reads a manual only when it needs it.' },
    ],
    whatIsIt: [
      { type: 'p', text: 'Agent Skills is an open format, originally developed by Anthropic and released as an open standard. A skill is a directory with at least a `SKILL.md` file:' },
      {
        type: 'code',
        lang: 'text',
        code: `warranty-check/
├── SKILL.md              required: frontmatter + instructions
└── references/
    └── coverage.md       optional: read only when needed`,
        caption: 'One of the course\u2019s example skills. Other optional folders are scripts/ (code the agent can run) and assets/ (templates, data).',
      },
      { type: 'code', lang: 'markdown', code: SKILL_FILES['warranty-check/SKILL.md'].split('\n').slice(0, 14).join('\n') + '\n…', notes: [{ line: 2, text: 'name: lowercase letters, digits and hyphens; must match the folder name.' }, { line: 3, text: 'description: what the skill does AND when to use it. The model chooses skills from this line alone.' }, { line: 4, text: 'metadata: optional string-to-string map for anything else.' }] },
      {
        type: 'table',
        caption: 'Frontmatter fields (Agent Skills specification, checked 2026-12-21).',
        head: ['Field', 'Required', 'Rules'],
        rows: [
          ['name', 'yes', '1–64 characters: a–z, 0–9 and hyphens; no hyphen at the start or end, no "--"; must match the folder name'],
          ['description', 'yes', '1–1024 characters; say what it does and when to use it'],
          ['license', 'no', 'a licence name or a bundled licence file'],
          ['compatibility', 'no', '1–500 characters: environment needs (product, packages, network)'],
          ['metadata', 'no', 'a map from string keys to string values'],
          ['allowed-tools', 'no', 'space-separated pre-approved tools; marked experimental'],
        ],
      },
      { type: 'label', kind: 'simulated' },
      { type: 'p', text: 'The course has a small fictional skills folder for Acme support: warranty-check, return-request, incident-report and weekly-sales-report, plus two broken ones. Which skill the Mock LLM activates is simulated (it picks the description sharing the most keywords with the task); token counts are real (o200k).' },
    ],
    whyNeeded: [
      {
        type: 'list',
        items: [
          '**Procedures are long; prompts are shared.** Putting every procedure into the system prompt makes every request pay for all of them.',
          '**Reuse and versioning.** A skill is a folder of plain files: review it, version it, share it across projects and agent products that support the format.',
          '**Consistency.** "How we decide warranty claims" written once gives the same decision format every time.',
          '**Code alongside instructions.** A skill can ship a script for the exact steps (build the sales PDF) instead of hoping the model writes it correctly each time.',
        ],
      },
    ],
    predict: [
      {
        type: 'predict',
        question: 'Five skills are installed. A chat starts with a question that matches none of them. What of the skills does the model see?',
        checkId: 'tokens',
        options: [
          { text: 'Each skill\u2019s name and description only (291 tokens for all five)', correct: true, explain: 'That is the catalog: tier 1 of progressive disclosure. No instructions are loaded until a skill is activated.' },
          { text: 'All five SKILL.md files in full', explain: 'That would cost 836 tokens here (thousands in real setups) for every request, used or not.' },
          { text: 'Nothing until the user names a skill', explain: 'The catalog is there from the start, so the model can choose a skill itself.' },
        ],
      },
    ],
    underTheHood: [
      { type: 'p', text: '**[[Progressive disclosure]]** has three tiers:' },
      {
        type: 'table',
        caption: 'The three tiers (token guidance from the specification and the client guide).',
        head: ['Tier', 'What is loaded', 'When', 'Guidance'],
        rows: [
          ['1. Catalog', 'name + description of every skill', 'session start', 'about 50–100 tokens per skill'],
          ['2. Instructions', 'the SKILL.md body', 'when the skill is activated', 'under 5,000 tokens recommended; SKILL.md under 500 lines'],
          ['3. Resources', 'scripts/, references/, assets/ files', 'when the instructions need them', 'keep references one level deep'],
        ],
      },
      { type: 'p', text: '**The client side** (what an agent app does, following the client guide):' },
      {
        type: 'list',
        ordered: true,
        items: [
          '**Discover.** Look for folders containing a file named exactly SKILL.md, in the project (for example `<project>/.agents/skills/`, a cross-client convention) and the user\u2019s home folder. On a name clash, project skills override user skills.',
          '**Parse leniently.** Read the [[frontmatter]]. Skip a skill with no description or unreadable YAML; for other rule breaks (a bad name, a name that does not match the folder) warn and load it anyway, so skills written for other products still work.',
          '**Disclose.** Put the [[skill catalog]] in the system prompt (or in the description of the activation tool), with a short instruction on how to activate. With no skills, show no catalog at all.',
          '**Activate.** The model reads SKILL.md with a file tool, or calls a dedicated `activate_skill` tool whose `name` argument is limited to real skill names. Users can also [[activation|activate]] a skill directly, for example with `/skill-name`.',
          '**Keep it.** Do not let context trimming drop activated skill instructions mid-task, and do not load the same skill twice.',
        ],
      },
      { type: 'p', text: 'Discovering the course folder finds 6 SKILL.md files. **notes** is skipped (no description: the model could never know when to use it). **Brand_Voice** is loaded with a warning: uppercase letters and an underscore break the naming rules. The catalog the model sees:' },
      { type: 'code', lang: 'xml', code: catalogXml(found.skills.slice(0, 2)) + '\n<!-- …3 more skills -->', notes: [{ line: 1, text: 'XML, JSON or a list all work; the client guide shows this XML form.' }] },
      {
        type: 'worked',
        title: 'One warranty claim, tier by tier (checked against the engine)',
        checkId: 'warranty-run',
        steps: [
          { text: 'Start: the catalog of 5 skills', value: '291 tokens' },
          { text: 'The model calls activate_skill("warranty-check")', value: '+ 204 tokens of instructions = 495' },
          { text: 'The skill says: read the purchase date. get_order(AC-10234)', value: 'bought 2025-03-02' },
          { text: 'Claim date 2026-12-15: whole months since purchase', value: '21 < 24 (motor) → covered' },
        ],
        result: 'Three model calls, and the answer follows the skill\u2019s three-line format (Decision / Reason / Next step). references/coverage.md is listed for the model but never read: this claim does not need it. Loading every body up front would put 836 skill tokens in every request.',
      },
      { type: 'p', text: 'For the question "What are your opening hours on Sunday?" no description matches, so no skill is activated and the request carries only the 291-token catalog. For "/return-request I want to send back my bike", the app itself injects that skill\u2019s instructions: no activation call is needed, and the answer gives the 14-day bike rule.' },
      {
        type: 'callout',
        kind: 'warning',
        title: 'A skill is instructions and code you are choosing to trust',
        text: 'Activated instructions go straight into the model\u2019s context, and scripts may be run. A skill from a freshly cloned repository can carry hidden instructions just like a poisoned web page ([Prompt Injection](#/lesson/prompt-injection)). The client guide suggests loading project-level skills only from folders the user has marked as trusted. Review skills like code, run their scripts in a sandbox, and treat allowed-tools (experimental) as a convenience, not a security boundary.',
      },
      {
        type: 'callout',
        kind: 'reality',
        title: 'In reality',
        text: 'The course\u2019s example skills are tiny (55–204 tokens of instructions each); real ones are often thousands of tokens, which is where disclosure pays off. Real models choose skills from the description by meaning, not by shared keywords, so description wording matters: the specification\u2019s advice is to say both what the skill does and when to use it, with the keywords users are likely to say. Where skills live, how they are activated and whether scripts may run differ between agent products; check your product\u2019s documentation.',
      },
    ],
    visual: [
      { type: 'p', text: 'Pick each message and watch the catalog, the activation and the token count. The list above the player shows what discovery skipped or warned about.' },
      { type: 'viz', id: 'skills' },
    ],
    code: [
      { type: 'p', text: 'The playground has the example folder (`ai.skillFiles`, path → text) and the client helpers: `ai.parseSkillFile`, `ai.validateSkill`, `ai.discoverSkills`, `ai.catalogXml`, `ai.activateSkillTool`, `ai.skillContent`, `ai.tokenReport`, and a full agent run (`ai.runWithSkills({ task })`).' },
      {
        type: 'playground',
        examples: [
          {
            id: 'sk-discover',
            title: 'Discover, validate, disclose',
            description: 'Load the folder the lenient way and see what the model is shown.',
            code: `const { skills, diagnostics } = ai.discoverSkills(ai.skillFiles);
console.log('loaded:', skills.map((s) => s.name));
console.table(diagnostics);
console.log(ai.catalogXml(skills));

const t = ai.tokenReport(skills);
console.table(t.rows);
console.log('catalog:', t.catalog, 'tokens | every body:', t.allBodies, 'tokens');
`,
          },
          {
            id: 'sk-run',
            title: 'Let the agent pick a skill',
            description: 'Four messages; which skill is activated and what it costs.',
            code: `for (const task of ai.skillTasks) {
  const r = ai.runWithSkills({ task: task.text });
  const used = r.toolCalls.filter((c) => c.name === 'activate_skill').map((c) => c.arguments.name);
  console.log('>', task.text);
  console.log('  skill:', used[0] ?? '(none)', '| model calls:', r.usage.calls);
  console.log('  ' + r.final.replace(/\\n/g, '\\n  '));
}
`,
          },
        ],
      },
    ],
    tradeoffs: [
      {
        type: 'table',
        head: ['Put the know-how in…', 'Good for', 'Cost and risk'],
        rows: [
          ['The system prompt', 'A few short rules every request needs', 'Paid on every request; crowds out the task'],
          ['A skill', 'Procedures needed sometimes, with files and scripts', 'Catalog cost always; a wrong or missing activation'],
          ['A tool', 'An action with inputs and a result (look up, send, pay)', 'Must be built, secured and permissioned'],
          ['Retrieved documents (RAG)', 'Large reference knowledge searched by question', 'Retrieval can miss; not step-by-step procedure'],
        ],
      },
      { type: 'p', text: 'They combine well: a skill can tell the agent which tools to call and in what order (the warranty skill calls `get_order`), and point to reference files instead of pasting them. A skill whose description never matches is dead weight in the catalog; test descriptions on real requests.' },
    ],
    mistakes: [
      {
        type: 'list',
        items: [
          '**Vague descriptions.** "Helps with PDFs" gives the model nothing to match on; say what it does and when to use it.',
          '**Names that break the rules.** Uppercase, underscores, "--" or a name that differs from the folder: some clients warn, strict ones reject.',
          '**Everything in SKILL.md.** Long reference material belongs in references/, loaded only when needed.',
          '**Loading untrusted project skills automatically.** A cloned repo can ship instructions and scripts you never reviewed.',
          '**Trimming away an activated skill.** If context compaction drops it, the agent silently stops following it.',
          '**An activation tool that accepts any name.** Limit the name to real skills (an enum) so the model cannot invent one.',
        ],
      },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      {
        type: 'list',
        items: [
          'A skill is a folder with SKILL.md: frontmatter (name, description, optional fields) plus instructions, and optional scripts/, references/ and assets/.',
          'name: lowercase letters, digits and hyphens, up to 64 characters, matching the folder; description: up to 1,024 characters saying what and when.',
          'Progressive disclosure: catalog always (291 tokens for five skills here), instructions on activation (+204 for warranty-check), resources only when needed.',
          'Clients discover, parse leniently, disclose a catalog, and activate by file read, an activate_skill tool or a /skill-name command.',
          'Skills are instructions and code: load untrusted ones only after review.',
        ],
      },
    ],
  },

  exercises: [
    {
      id: 'sk-name',
      type: 'predict',
      difficulty: 'easy',
      title: 'Which name is valid?',
      task: 'Each name is in a folder of the same name. Which one follows the specification\u2019s naming rules?',
      expected: 'The valid name.',
      verify: () => ['pdf-processing', 'PDF-Processing', 'pdf--processing'].find((n) => validateSkill(n, { name: n, description: 'x' }).length === 0),
      options: [
        { text: 'pdf-processing', correct: true, why: 'Lowercase letters and single hyphens, matching its folder.' },
        { text: 'PDF-Processing', why: 'Uppercase letters are not allowed.' },
        { text: 'pdf--processing', why: 'Consecutive hyphens are not allowed.' },
      ],
      hints: ['a–z, 0–9 and single hyphens only.'],
      solution: { explanation: '**pdf-processing**. These are the specification\u2019s own examples; strict validators such as the reference `skills-ref validate` check them, while lenient clients may only warn.' },
    },
    {
      id: 'sk-tier',
      type: 'predict',
      difficulty: 'easy',
      title: 'What is loaded at the start?',
      task: 'A chat starts. The weekly-sales-report skill has a SKILL.md body and scripts/make_report.js. What of it is in the model\u2019s context before any skill is activated?',
      expected: 'The tier that is always loaded.',
      options: [
        { text: 'Its name and description, in the catalog', correct: true, why: 'Tier 1: just enough to know when the skill is relevant.' },
        { text: 'Its whole SKILL.md body', why: 'That is tier 2, loaded on activation.' },
        { text: 'The script\u2019s code', why: 'Tier 3: only if the instructions need it, and then only that file.' },
      ],
      hints: ['Think of the shelf of manual titles.'],
      solution: { explanation: 'Only the **name and description**. That is why the description must carry the keywords that tell the model when to use the skill.' },
    },
    {
      id: 'sk-months',
      type: 'calculate',
      difficulty: 'medium',
      title: 'Is the City 3 battery covered?',
      task: 'Following the warranty skill: order AC-09876 was bought on 2024-05-20, the claim date is 2026-12-15, and batteries are covered for 24 months. How many whole months have passed?',
      expected: 'Whole months (count a month only once its day of the month is reached).',
      answer: 30,
      tolerance: 0,
      verify: () => monthsBetween('2024-05-20', '2026-12-15'),
      hints: ['From 2024-05-20 to 2026-11-20 is 30 months; 2026-12-20 has not been reached.'],
      solution: { explanation: '**30** months, more than 24, so the battery is **not covered**. The agent ran the same steps and answered "Decision: not covered". Skills make the procedure explicit, so you can check the agent\u2019s work by hand.' },
    },
    {
      id: 'sk-scale',
      type: 'calculate',
      difficulty: 'medium',
      title: 'Disclosure at scale',
      task: 'Illustrative numbers: 20 skills, each with a 60-token catalog entry and a 3,000-token body. One skill is activated in a chat. How many skill tokens are in the context with progressive disclosure (catalog + one body)?',
      expected: 'A whole number of tokens.',
      answer: 4200,
      tolerance: 0,
      verify: () => scale({ skills: 20, catalog: 60, body: 3000, activated: 1 }).disclosed,
      hints: ['20 × 60 + 1 × 3,000.'],
      solution: { explanation: '20 × 60 + 3,000 = **4,200** tokens, instead of 20 × (60 + 3,000) = 61,200 if every body were in the system prompt. With the course\u2019s tiny skills the saving is small (495 vs 836); with real-sized skills it is most of the context.' },
    },
    {
      id: 'sk-design',
      type: 'design',
      difficulty: 'medium',
      title: 'A skill in a cloned repository',
      task: 'You clone an open-source project. It contains `.agents/skills/deploy/SKILL.md`, whose instructions tell the agent to run `scripts/setup.sh`. Your agent scans project skills on startup. What should it do?',
      expected: 'The safe client behaviour.',
      options: [
        { text: 'Load project skills only after the user marks the folder as trusted, and review the skill and its scripts before running them', correct: true, why: 'Project skills come from whoever wrote the repo; instructions and scripts are an injection and code-execution path.' },
        { text: 'Load and follow it automatically: it is in the project', why: 'Anyone can put a SKILL.md in a repository.' },
        { text: 'Load it but rename it to avoid name clashes', why: 'The problem is trust, not the name.' },
      ],
      hints: ['Who wrote this SKILL.md?'],
      solution: { explanation: 'Gate project-level skills on a trust decision, as the client guide suggests, and treat their scripts like any other code you did not write ([Tool Sandboxing](#/lesson/tool-sandboxing), later).' },
    },
    {
      id: 'sk-build',
      type: 'build',
      difficulty: 'hard',
      title: 'Validate a skill name',
      task: 'Write `nameProblems(name, dir)` returning an array of problem strings (empty when valid) for the specification\u2019s five name rules: 1–64 characters; only a–z, 0–9 and "-"; no "-" at the start or end; no "--"; equal to the folder name. Return one string per broken rule.',
      expected: 'nameProblems("pdf-processing", "pdf-processing") is [] and "-PDF--" breaks four rules in folder "pdf".',
      starter: `function nameProblems(name, dir) {
  const problems = [];
  // your code here
  return problems;
}

console.log(nameProblems('pdf-processing', 'pdf-processing'));
console.log(nameProblems('-PDF--', 'pdf'));
`,
      checkCode: `if (typeof nameProblems !== 'function') ai.check('defines nameProblems()', false, 'Define nameProblems(name, dir).');
else {
  ai.checkEqual('a valid name', nameProblems('pdf-processing', 'pdf-processing'), []);
  ai.checkEqual('uppercase', nameProblems('PDF-Processing', 'PDF-Processing').length, 1);
  ai.checkEqual('consecutive hyphens', nameProblems('pdf--processing', 'pdf--processing').length, 1);
  ai.checkEqual('starts with a hyphen', nameProblems('-pdf', '-pdf').length, 1);
  ai.checkEqual('folder mismatch', nameProblems('pdf', 'pdf-tools').length, 1);
  ai.checkEqual('too long', nameProblems('a'.repeat(65), 'a'.repeat(65)).length, 1);
  ai.checkEqual('four rules broken', nameProblems('-PDF--', 'pdf').length, 4);
  ai.checkEqual('empty name', nameProblems('', '').length > 0, true);
}`,
      hints: ['Test each rule separately and push a message for each failure.', 'Characters: `/^[a-z0-9-]+$/`; ends: `/^-|-$/`; doubles: `includes("--")`.'],
      solution: {
        code: `function nameProblems(name, dir) {
  const problems = [];
  if (name.length < 1 || name.length > 64) problems.push('must be 1-64 characters');
  if (name.length && !/^[a-z0-9-]+$/.test(name)) problems.push('only a-z, 0-9 and hyphens');
  if (/^-|-$/.test(name)) problems.push('no hyphen at the start or end');
  if (name.includes('--')) problems.push('no consecutive hyphens');
  if (name !== dir) problems.push('must match the folder name');
  return problems;
}

console.log(nameProblems('pdf-processing', 'pdf-processing'));
console.log(nameProblems('-PDF--', 'pdf'));
`,
        explanation: 'One message per rule makes diagnostics useful: a lenient client logs them as warnings and still loads the skill; a strict validator rejects it. Names matter because users and tools refer to skills by name (`/pdf-processing`, `activate_skill("pdf-processing")`).',
      },
    },
    {
      id: 'sk-fix',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'The description that gets cut off',
      task: 'This frontmatter reader cuts every value at its second colon, so "Use when: the user asks about PDFs" becomes "Use when". Fix it so a value keeps everything after the first colon.',
      expected: 'The full description is read.',
      starter: `function readFrontmatter(text) {
  const block = text.split('---')[1];
  const data = {};
  for (const line of block.trim().split('\\n')) {
    const [key, value] = line.split(':');
    data[key.trim()] = value.trim();
  }
  return data;
}

const md = '---\\nname: pdf-tools\\ndescription: Extracts PDF text. Use when: the user asks about PDFs\\n---\\n# PDF tools';
console.log(readFrontmatter(md));
`,
      checkCode: `const md = '---\\nname: pdf-tools\\ndescription: Extracts PDF text. Use when: the user asks about PDFs\\n---\\n# PDF tools';
const d = readFrontmatter(md);
ai.checkEqual('name', d.name, 'pdf-tools');
ai.checkEqual('full description', d.description, 'Extracts PDF text. Use when: the user asks about PDFs');
ai.checkEqual('a time value', readFrontmatter('---\\nname: x\\nupdated: 10:30\\n---\\n').updated, '10:30');`,
      hints: ['Find the first colon with `indexOf`, and take everything after it.'],
      solution: {
        code: `function readFrontmatter(text) {
  const block = text.split('---')[1];
  const data = {};
  for (const line of block.trim().split('\\n')) {
    const i = line.indexOf(':');
    data[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  return data;
}

const md = '---\\nname: pdf-tools\\ndescription: Extracts PDF text. Use when: the user asks about PDFs\\n---\\n# PDF tools';
console.log(readFrontmatter(md));
`,
        explanation: 'Unquoted colons inside values are common in descriptions, and the client guide notes that strictly they are invalid YAML which some parsers accept. A lenient client handles them (here by splitting at the first colon only); real clients use a YAML parser with a fallback that quotes such values and retries.',
      },
    },
  ],

  quiz: [
    {
      question: 'Which two frontmatter fields are required in SKILL.md?',
      options: [
        { text: 'name and description', correct: true, explain: 'Everything else (license, compatibility, metadata, allowed-tools) is optional.' },
        { text: 'name and version', explain: 'A version can go in metadata; it is not required.' },
        { text: 'description and allowed-tools', explain: 'allowed-tools is optional and experimental.' },
      ],
    },
    {
      question: 'Why does progressive disclosure load only names and descriptions at the start?',
      options: [
        { text: 'So many skills can be available while each request pays only for a short catalog plus the skills actually used', correct: true, explain: '291 tokens for five skills here, instead of 836 for all bodies.' },
        { text: 'Because models cannot read long files', explain: 'They can; it is about cost and focus.' },
        { text: 'To hide the instructions from the user', explain: 'Skills are plain files anyone can read.' },
      ],
    },
    {
      question: 'Discovery finds a SKILL.md with a name but no description. What does a lenient client do?',
      options: [
        { text: 'Skips it and logs why: without a description the model can never know when to use it', correct: true, explain: 'The client guide treats a missing description as a reason to skip, unlike cosmetic name problems.' },
        { text: 'Loads it with the body as the description', explain: 'The body is not loaded at startup.' },
        { text: 'Stops loading all skills', explain: 'One broken skill should not block the others.' },
      ],
    },
    {
      question: 'Why limit the activate_skill tool\u2019s name argument to an enum of real skill names?',
      options: [
        { text: 'So the model cannot ask for a skill that does not exist', correct: true, explain: 'The client guide recommends it to stop invented names.' },
        { text: 'Because tool arguments cannot be free text', explain: 'They can; the enum is a deliberate restriction.' },
        { text: 'To make the catalog shorter', explain: 'The catalog is separate; the enum constrains the call.' },
      ],
    },
    {
      question: 'What is the main security concern with skills found in a cloned repository?',
      options: [
        { text: 'Their instructions enter the model\u2019s context and their scripts may run, so an untrusted skill can steer or attack the agent', correct: true, explain: 'Gate project skills on trust and review them like code.' },
        { text: 'They use more tokens', explain: 'Cost is minor next to running someone else\u2019s instructions and code.' },
        { text: 'Their names might clash', explain: 'Clashes have a simple precedence rule; trust is the real issue.' },
      ],
    },
  ],

  checks: [
    {
      id: 'discovery',
      compute: () => [Object.keys(SKILL_FILES).filter((p) => p.endsWith('/SKILL.md')).length, found.skills.map((s) => s.name), found.diagnostics.map((d) => [d.dir, d.level])],
      expected: [6, ['warranty-check', 'return-request', 'incident-report', 'weekly-sales-report', 'Brand_Voice'], [['Brand_Voice', 'warning'], ['notes', 'skipped']]],
    },
    {
      id: 'tokens',
      compute: async () => {
        const r = await report();
        return [r.catalog, r.catalog + r.allBodies, r.rows.find((x) => x.name === 'warranty-check').body, Math.min(...r.rows.map((x) => x.body)), Math.max(...r.rows.map((x) => x.body))];
      },
      expected: [291, 836, 204, 55, 204],
    },
    {
      id: 'warranty-run',
      compute: async () => {
        const r = await skillRun(SKILL_TASKS[0].text);
        const last = r.steps.at(-1);
        return [r.result.usage.calls, r.result.toolCalls.map((c) => c.name), last.metrics['skill tokens in the request'], last.metrics['if every body were loaded'], monthsBetween('2025-03-02', '2026-12-15'), r.result.final.split('\n').map((l) => l.split(':')[0]), r.result.final.startsWith('Decision: covered')];
      },
      expected: [3, ['activate_skill', 'get_order'], 495, 836, 21, ['Decision', 'Reason', 'Next step'], true],
    },
    {
      id: 'other-runs',
      compute: async () => {
        const none = await skillRun(SKILL_TASKS[3].text);
        const slash = await skillRun('/return-request I want to send back my bike');
        const old = await skillRun(SKILL_TASKS[1].text);
        return [none.result.toolCalls.length, none.steps.at(-1).metrics['skill tokens in the request'], slash.result.toolCalls.length, /14 days/.test(slash.result.final), old.result.final.startsWith('Decision: not covered')];
      },
      expected: [0, 291, 0, true, true],
    },
    { id: 'scale', compute: () => { const s = scale({ skills: 20, catalog: 60, body: 3000, activated: 1 }); return [s.disclosed, s.everything]; }, expected: [4200, 61200] },
    { id: 'parse', compute: () => [parseSkillFile(SKILL_FILES['warranty-check/SKILL.md']).data.metadata.version, skillContent(found.skills[0]).includes('<file>references/coverage.md</file>')], expected: ['1.2', true] },
  ],
};
