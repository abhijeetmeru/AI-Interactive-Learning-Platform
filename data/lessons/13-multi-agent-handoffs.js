// Lesson #68 — Multi-agent Handoffs.

import { createMockLLM } from '../../engine/mock-llm/index.js';
import { loadRealTokenizer } from '../../engine/tokenizer/real.js';
import { runHandoffs, buildView, HANDOFF_AGENTS, systemFor } from '../../engine/multiagent/handoffs.js';

let model = null;
async function llm() {
  if (!model) {
    const tk = await loadRealTokenizer();
    model = createMockLLM({ countTokens: tk.count, encode: tk.encode, decode: tk.decode });
  }
  return model;
}
const run = async (o) => runHandoffs({ llm: await llm(), ...o });
const SAMPLE = [
  { from: 'customer', kind: 'message', text: 'Hi, my card was charged twice!' },
  { from: 'front', kind: 'message', text: 'Sorry about that. Which order is this about?' },
  { from: 'customer', kind: 'message', text: 'It\u2019s order AC-20003, the pannier bags. I\u2019m Asha Rao.' },
  { from: 'front', kind: 'handoff', to: 'billing', note: 'Customer: Asha Rao. Order: AC-20003. Issue: Hi, my card was charged twice!' },
];

export default {
  id: 'multi-agent-handoffs',
  topic: 68,
  title: 'Multi-agent Handoffs',
  track: 'agents',
  level: 'advanced',
  module: 13,
  minutes: 30,
  summary: 'A handoff passes a conversation from one agent to another, each with its own instructions and tools. The model only asks for the handoff (a transfer tool call); your runtime switches the active agent and decides what the next agent sees. What you pass on decides whether customers repeat themselves; clear ownership rules and a handoff limit stop agents passing a customer back and forth.',
  objectives: [
    'Explain a handoff as a tool call that the runtime turns into a change of active agent.',
    'Compare passing nothing, the full transcript or a handoff note, by repeats, tokens and outcome.',
    'Write routing rules by ownership rather than keywords, and stop handoff loops with a limit.',
    'Give each specialist only its own tools.',
  ],
  prerequisites: ['tool-calling', 'agent-loop'],
  related: ['orchestrator-worker', 'a2a-protocol', 'openai-agents-sdk', 'context-engineering', 'stop-conditions', 'least-privilege-tools', 'trajectory-evals'],
  keyTerms: [
    { term: 'multi-agent system', definition: 'Several agents, each with its own instructions and tools, that work on one task together.' },
    { term: 'handoff', definition: 'One agent passes the conversation to another agent, which then talks to the user. Usually requested with a transfer tool call.' },
    { term: 'triage agent', definition: 'An agent whose only job is to find out what the user needs and hand them to the right specialist.' },
    { term: 'specialist agent', definition: 'An agent with narrow instructions and tools for one kind of work, such as billing or technical support.' },
    { term: 'handoff note', definition: 'A short summary written for the receiving agent: who the customer is, the order, the issue and what was already found.' },
    { term: 'handoff loop', definition: 'Agents passing the same conversation back and forth because none of them believes it owns it.' },
  ],

  sections: {
    easyExample: [
      { type: 'p', text: 'A front-desk agent hands a billing question to the billing agent, along with the conversation so far.' },
      { type: 'p', text: 'A hospital reception desk does not treat patients and the cardiologist does not book appointments. Each knows their job, and the hand-over sheet says what the next person needs to know. A [[handoff]] between agents works the same way.' },
    ],
    whatIsIt: [
      {
        type: 'flow',
        steps: [
          { label: 'Front desk talks', detail: 'collects the order number' },
          { label: 'Model asks to transfer', detail: 'transfer_to_billing(note)' },
          { label: 'Runtime switches agent', detail: 'code, not the model' },
          { label: 'Builds what billing sees', detail: 'nothing · note · transcript' },
          { label: 'Billing continues', detail: 'its own instructions and tools' },
        ],
      },
      { type: 'p', text: 'In a [[multi-agent system]] each agent is just a model call with its own system prompt and its own tool list. The course example is Acme support with three agents: a [[triage agent]] (the front desk, which has only transfer tools), billing (payments and refunds) and tech (the manual and a remote battery test). Billing and tech are [[specialist agent]]s.' },
      { type: 'p', text: 'A handoff is a tool call like `transfer_to_billing({ note })`. Your runtime sees it, makes billing the active agent, and builds billing\u2019s first messages. From then on the customer talks to billing until billing answers or hands off again.' },
      { type: 'label', kind: 'simulated' },
      { type: 'p', text: 'Conversations, orders and payments are invented. The agents are the Mock LLM (simulated) and decide only from what they can see; the runtime, tools and limits are ordinary code.' },
    ],
    whyNeeded: [
      {
        type: 'list',
        items: [
          '**Focused instructions.** One prompt that covers refunds, error codes, warranty and returns gets long and contradictory. Three short prompts are easier to write and test.',
          '**Fewer tools per agent.** The front desk cannot refund anything; tech cannot move money. A mistake or an injected instruction can only use the tools of the agent it reaches ([Least-privilege Tools](#/lesson/least-privilege-tools)).',
          '**Separate teams.** Billing and tech can be owned, changed and evaluated separately.',
          '**But every handoff can lose context.** The receiving agent knows only what you give it, so the hand-over itself has to be designed.',
        ],
      },
    ],
    predict: [
      {
        type: 'predict',
        question: 'Asha writes "my card was charged twice", then gives her order number. The front desk hands her to billing and passes on only her last message ("It\u2019s order AC-20003, the pannier bags."). What does billing do first?',
        checkId: 'double',
        options: [
          { text: 'Asks what went wrong with order AC-20003, so Asha repeats herself', correct: true, explain: 'Billing never saw "charged twice". It knows the order but not the problem.' },
          { text: 'Refunds the duplicate charge straight away', explain: 'It cannot: nothing it can see mentions a double charge.' },
          { text: 'Hands her back to the front desk', explain: 'It has an order number, so it asks rather than bouncing her.' },
        ],
      },
    ],
    underTheHood: [
      { type: 'p', text: '**1. A handoff is a tool the runtime interprets.** The front desk\u2019s tools are `transfer_to_billing` and `transfer_to_tech`, each taking a `note`. When the model asks for one, nothing is "executed": the runtime switches agents.' },
      {
        type: 'code',
        lang: 'js',
        code: `const res = llm.chatSync({ messages, tools: agent.tools });
for (const call of res.tool_calls) {
  if (call.name.startsWith('transfer_to_')) {
    handoffs += 1;
    if (handoffs > MAX_HANDOFFS) return humanTakesOver();
    active = targetOf(call.name);                       // switch agent
    messages = buildView(active, transcript, mode, call.arguments.note);
    break;                                              // the new agent replies next
  }
  messages.push(toolResult(call, executors[call.name](call.arguments)));
}`,
        notes: [
          { line: 3, text: 'The transfer is a request, like any tool call. Code decides what happens.' },
          { line: 5, text: 'A limit in code ends a handoff loop; the model cannot be trusted to notice it.' },
          { line: 7, text: 'The receiving agent starts with its own system prompt plus whatever you choose to pass on.' },
        ],
      },
      { type: 'p', text: '**2. What the receiving agent sees.** Three choices, measured on the charged-twice conversation (billing needs both the order and the problem):' },
      {
        type: 'table',
        caption: 'Charged twice, ownership routing (from the engine).',
        head: ['Billing starts with', 'Customer repeated', 'Model calls', 'Input tokens', 'Refunded the duplicate'],
        rows: [
          ['Only the last customer message', '1 time', '6', '2,186', 'yes, after asking again'],
          ['The whole conversation', '0', '5', '1,976', 'yes'],
          ['A handoff note + last message', '0', '5', '1,880', 'yes'],
        ],
      },
      { type: 'p', text: 'A [[handoff note]] such as "Customer: Asha Rao. Order: AC-20003. Issue: charged twice" gave billing what it needed in the fewest tokens. The full transcript also works, but every later call of the specialist reads all of it, including turns that do not matter to it.' },
      { type: 'p', text: '**3. Routing rules and loops.** Kabir writes: "I want my money back for the spare battery. It won\u2019t charge any more." With keyword rules ("money, charges or refunds go to billing") the front desk sends him to billing. Billing sees a fault, not a payment problem, and hands him back. The front desk sees "charge" again and sends him to billing again:' },
      {
        type: 'table',
        caption: 'Kabir\u2019s battery, handoff note passed on, limit 4 handoffs (from the engine).',
        head: ['Routing rules', 'Path', 'Outcome', 'Model calls'],
        rows: [
          ['Keywords', 'front → billing → front → billing → front → billing', 'stopped at the limit: a person takes over', '6'],
          ['Ownership: faults go to tech first; tech hands to billing if a refund is due', 'front → tech → billing', 'fault confirmed, ₹32,000 refunded under the 2-year battery warranty', '7'],
        ],
      },
      { type: 'p', text: 'Ownership rules say who *owns* a kind of problem and in which order, not which words trigger which agent. Keyword rules fail on words with two meanings: "charge" is both a payment and a battery.' },
      { type: 'p', text: '**4. Context loss makes loops too.** With the right ownership rules but nothing passed on, tech confirms the fault and hands Kabir to billing, but billing never sees the confirmation. It asks again, sends him back to tech, and so on: the run hits the limit after 12 model calls with Kabir repeating himself 4 times. A [[handoff loop]] is a design bug; the limit only stops it from running forever.' },
      {
        type: 'callout',
        kind: 'reality',
        title: 'In reality',
        text: 'Real handoff notes are often written by the model, as here, and can drop or invent facts, so many teams make them structured (fields for customer, order, issue, findings) and log them. Agent frameworks provide handoffs as a built-in (Module 14 looks at two). The same ideas apply when the next "agent" is a person: the hand-over sheet decides whether the customer starts again.',
      },
    ],
    visual: [
      { type: 'p', text: 'Pick a conversation, what each handoff passes on, and the routing rules. The right column shows exactly what the receiving agent starts with.' },
      { type: 'viz', id: 'handoffs' },
    ],
    code: [
      { type: 'p', text: 'The playground has the three conversations and agents (`ai.handoff`), the view builder (`ai.handoff.buildView`), a full run (`ai.runHandoffs({ caseId, context, routing })`) and `ai.compareHandoffs(...)`.' },
      {
        type: 'playground',
        examples: [
          {
            id: 'ho-view',
            title: 'What billing starts with',
            description: 'Build the receiving agent\u2019s messages for each context mode.',
            code: `const transcript = [
  { from: 'customer', kind: 'message', text: 'Hi, my card was charged twice!' },
  { from: 'front', kind: 'message', text: 'Sorry about that. Which order is this about?' },
  { from: 'customer', kind: 'message', text: 'It\u2019s order AC-20003. I\u2019m Asha Rao.' },
  { from: 'front', kind: 'handoff', to: 'billing', note: 'Customer: Asha Rao. Order: AC-20003. Issue: charged twice.' },
];
for (const mode of ['none', 'note', 'full']) {
  const view = ai.handoff.buildView('billing', transcript, mode, 'ownership', transcript[3].note, 'front');
  console.log(mode, '→', view.length, 'messages');
  for (const m of view.slice(1)) console.log('   ', m.role + ':', m.content);
}
`,
          },
          {
            id: 'ho-compare',
            title: 'Routing rules and context',
            description: 'Run all three conversations with two setups.',
            code: `for (const setup of [{ context: 'note', routing: 'keywords' }, { context: 'note', routing: 'ownership' }]) {
  console.log(setup);
  console.table(ai.compareHandoffs(setup));
}
`,
          },
        ],
      },
    ],
    tradeoffs: [
      {
        type: 'table',
        head: ['Design', 'Good for', 'Watch out for'],
        rows: [
          ['One agent with every tool', 'Small apps, few tools', 'Long prompt, every tool reachable by every mistake'],
          ['Triage + specialists (handoffs)', 'Distinct kinds of work owned by different teams', 'Lost context, loops, more model calls'],
          ['Pass the full transcript', 'Short conversations, specialists that need the detail', 'Tokens grow with every turn; irrelevant or injected text travels too'],
          ['Pass a handoff note', 'Long conversations, clear hand-over facts', 'The note can drop or distort facts: structure it and log it'],
          ['Orchestrator calling workers ([Orchestrator-Worker Pattern](#/lesson/orchestrator-worker))', 'Splitting one task into parts', 'Workers never talk to the user'],
        ],
      },
      { type: 'p', text: 'Use handoffs when the *conversation* should move to someone else. If one agent should stay in charge and just get help, call the other agent as a tool instead and keep the conversation where it is.' },
    ],
    mistakes: [
      {
        type: 'list',
        items: [
          '**Passing nothing.** The customer repeats themselves, or worse, the specialist acts on half the story.',
          '**Keyword routing.** "Charge" means money and batteries; route by who owns the problem.',
          '**No handoff limit.** A loop between two agents burns calls until something else stops it.',
          '**Giving every agent every tool.** Then the split adds calls but no safety.',
          '**Keeping the previous agent\u2019s system prompt.** The new agent receives two sets of instructions and may follow the wrong one.',
          '**Letting the model decide who it is.** The runtime, not the model, records which agent is active.',
        ],
      },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      {
        type: 'list',
        items: [
          'A handoff is a transfer tool call; your runtime switches the active agent and builds what it sees.',
          'Passing nothing made Asha repeat herself; a short handoff note fixed it with the fewest tokens (1,880 vs 1,976 for the full transcript).',
          'Route by ownership, not keywords: Kabir\u2019s battery looped between front desk and billing until the limit, and was refunded in 2 handoffs with ownership rules.',
          'Lost context also causes loops (12 calls, 4 repeats); a handoff limit is a safety net, not a fix.',
          'Each specialist gets only its own tools.',
        ],
      },
    ],
  },

  exercises: [
    {
      id: 'ho-tools',
      type: 'predict',
      difficulty: 'easy',
      title: 'Who can refund?',
      task: 'The front desk\u2019s model is tricked into wanting to refund a payment. What happens?',
      expected: 'Whether a refund is possible from the front desk.',
      verify: () => (HANDOFF_AGENTS.front.tools.includes('refund_payment') ? 'It refunds' : 'It cannot: the front desk has no refund tool, only transfers'),
      options: [
        { text: 'It cannot: the front desk has no refund tool, only transfers', correct: true, why: 'Each agent only has its own tools.' },
        { text: 'It refunds, because all agents share tools', why: 'The runtime gives each agent its own list.' },
        { text: 'It refunds if its prompt allows it', why: 'A prompt cannot grant a tool the agent does not have.' },
      ],
      hints: ['Look at which tools each agent was given.'],
      solution: { explanation: 'The front desk only has `transfer_to_billing` and `transfer_to_tech`. Splitting agents is also a way to split permissions.' },
    },
    {
      id: 'ho-count',
      type: 'calculate',
      difficulty: 'easy',
      title: 'Count the handoffs',
      task: 'With ownership routing and a handoff note, how many handoffs does Kabir\u2019s battery conversation take?',
      expected: 'A whole number.',
      answer: 2,
      tolerance: 0,
      verify: async () => (await run({ caseId: 'battery', context: 'note', routing: 'ownership' })).handoffs.length,
      hints: ['Front desk → ? → ?'],
      solution: { explanation: '**2**: front desk → tech (to confirm the fault) → billing (to refund it).' },
    },
    {
      id: 'ho-loop',
      type: 'predict',
      difficulty: 'medium',
      title: 'Keyword routing',
      task: 'With keyword rules ("money, charges or refunds go to billing"), Kabir says the battery "won\u2019t charge" and wants his money back. What happens?',
      expected: 'The path of the conversation.',
      verify: async () => ((await run({ caseId: 'battery', context: 'note', routing: 'keywords' })).stop === 'handoff_limit' ? 'Front desk and billing pass him back and forth until the handoff limit' : 'Tech fixes it'),
      options: [
        { text: 'Front desk and billing pass him back and forth until the handoff limit', correct: true, why: 'Billing sees a fault and hands back; the front desk sees "charge" again.' },
        { text: 'Billing refunds him at once', why: 'Billing will not refund a fault tech has not confirmed.' },
        { text: 'The front desk sends him to tech', why: 'With keyword rules, money words win.' },
      ],
      hints: ['What does "charge" match?'],
      solution: { explanation: 'It loops: front → billing → front → billing → front → billing, then a person takes over. Ownership rules ("faults go to tech first") fix the cause; the limit only stops the damage.' },
    },
    {
      id: 'ho-tokens',
      type: 'calculate',
      difficulty: 'medium',
      title: 'Note or transcript?',
      task: 'For Kabir\u2019s battery with ownership routing, how many fewer input tokens does the whole run use with a handoff note than with the full transcript?',
      expected: 'A number of tokens.',
      answer: 509,
      tolerance: 0,
      verify: async () => (await run({ caseId: 'battery', context: 'full', routing: 'ownership' })).usage.input_tokens - (await run({ caseId: 'battery', context: 'note', routing: 'ownership' })).usage.input_tokens,
      hints: ['Run both setups and subtract the input tokens.'],
      solution: { explanation: '3,155 − 2,646 = **509** tokens, with the same outcome. The gap grows with every turn of a longer conversation, because each specialist call rereads the transcript.' },
    },
    {
      id: 'ho-who',
      type: 'design',
      difficulty: 'medium',
      title: 'Who switches agents?',
      task: 'Where should "the active agent is now billing" be decided and recorded?',
      expected: 'The component that should own the switch.',
      options: [
        { text: 'In the runtime, when it sees a transfer tool call, together with a handoff counter', correct: true, why: 'Code can enforce limits, tools and logging for each agent.' },
        { text: 'In the model\u2019s reply text ("I am now the billing agent")', why: 'Text is not state; nothing would change which tools it has.' },
        { text: 'In the customer\u2019s message', why: 'The customer should not be able to choose which agent with which tools runs.' },
      ],
      hints: ['Which part can enforce a limit?'],
      solution: { explanation: 'The runtime owns the switch, the limit and the log of handoffs. The model only asks.' },
    },
    {
      id: 'ho-note',
      type: 'build',
      difficulty: 'hard',
      title: 'Write the handoff note',
      task: 'Write `handoffNote(transcript)` that returns "Customer: <name>. Order: <order>. Issue: <first customer message>" Take the order (AC- and 5 digits) and the name (after "I\u2019m") from customer messages; use "not given" when missing. Then check that billing\u2019s view contains the issue.',
      expected: 'The note carries the customer, order and issue, so billing sees "charged twice".',
      starter: `function handoffNote(transcript) {
  return 'Please help this customer.'; // your code here
}

const t = [
  { from: 'customer', kind: 'message', text: 'Hi, my card was charged twice!' },
  { from: 'front', kind: 'message', text: 'Sorry about that. Which order is this about?' },
  { from: 'customer', kind: 'message', text: 'It\u2019s order AC-20003, the pannier bags. I\u2019m Asha Rao.' },
];
const note = handoffNote(t);
console.log(note);
console.log(ai.handoff.buildView('billing', t, 'note', 'ownership', note, 'front'));
`,
      checkCode: `const t = [
  { from: 'customer', kind: 'message', text: 'Hi, my card was charged twice!' },
  { from: 'front', kind: 'message', text: 'Sorry about that. Which order is this about?' },
  { from: 'customer', kind: 'message', text: 'It\u2019s order AC-20003, the pannier bags. I\u2019m Asha Rao.' },
];
if (typeof handoffNote !== 'function') ai.check('defines handoffNote()', false, 'Define handoffNote(transcript).');
else {
  const n = handoffNote(t);
  ai.checkEqual('the full note', n, 'Customer: Asha Rao. Order: AC-20003. Issue: Hi, my card was charged twice!');
  ai.checkEqual('missing facts say "not given"', handoffNote([{ from: 'customer', kind: 'message', text: 'My display shows E1042.' }]), 'Customer: not given. Order: not given. Issue: My display shows E1042.');
  ai.check('ignores agent messages', !/Sorry about that/.test(n), n);
  const view = ai.handoff.buildView('billing', t, 'note', 'ownership', n, 'front');
  ai.check('billing\u2019s view mentions the double charge', view.some((m) => /charged twice/.test(m.content) && m.role === 'system' && /Handoff note/.test(m.content)), JSON.stringify(view));
}`,
      hints: ['Filter `transcript` to `from === \u0027customer\u0027` first.', 'Use `text.match(/AC-\\d{5}/)` and `text.match(/I\u2019m ([A-Z][a-z]+ [A-Z][a-z]+)/)`.'],
      solution: {
        code: `function handoffNote(transcript) {
  const said = transcript.filter((e) => e.from === 'customer').map((e) => e.text);
  const all = said.join(' ');
  const order = all.match(/AC-\\d{5}/)?.[0] ?? 'not given';
  const name = all.match(/I\u2019m ([A-Z][a-z]+ [A-Z][a-z]+)/)?.[1] ?? 'not given';
  return 'Customer: ' + name + '. Order: ' + order + '. Issue: ' + said[0];
}

const t = [
  { from: 'customer', kind: 'message', text: 'Hi, my card was charged twice!' },
  { from: 'front', kind: 'message', text: 'Sorry about that. Which order is this about?' },
  { from: 'customer', kind: 'message', text: 'It\u2019s order AC-20003, the pannier bags. I\u2019m Asha Rao.' },
];
const note = handoffNote(t);
console.log(note);
console.log(ai.handoff.buildView('billing', t, 'note', 'ownership', note, 'front'));
`,
        explanation: 'A structured note made in code from the customer\u2019s own words cannot drop the facts the specialist needs. Many teams let the model write the note but require these fields, and log it with the handoff.',
      },
    },
    {
      id: 'ho-fix',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'Two sets of instructions',
      task: 'This `startAgent` builds the receiving agent\u2019s messages by putting its system prompt in front of the previous agent\u2019s messages. Billing then starts with the front desk\u2019s instructions too ("You cannot refund…"). Fix it so the new agent has exactly one system prompt, its own, followed by the conversation without the old instructions.',
      expected: 'One system message, billing\u2019s own; the customer messages are kept.',
      starter: `function startAgent(to, previousMessages) {
  return [{ role: 'system', content: ai.handoff.systemFor(to) }, ...previousMessages];
}

const front = [
  { role: 'system', content: ai.handoff.systemFor('front') },
  { role: 'user', content: 'Hi, my card was charged twice!' },
  { role: 'assistant', content: 'Which order is this about?' },
  { role: 'user', content: 'AC-20003' },
];
console.log(startAgent('billing', front).map((m) => m.role + ': ' + m.content.slice(0, 60)));
`,
      checkCode: `const front = [
  { role: 'system', content: ai.handoff.systemFor('front') },
  { role: 'user', content: 'Hi, my card was charged twice!' },
  { role: 'assistant', content: 'Which order is this about?' },
  { role: 'user', content: 'AC-20003' },
];
const v = startAgent('billing', front);
ai.checkEqual('exactly one system message', v.filter((m) => m.role === 'system').length, 1);
ai.check('it is billing\u2019s own', v[0].role === 'system' && /billing agent/.test(v[0].content), v[0].content);
ai.check('no front-desk instructions remain', !v.some((m) => /front-desk/.test(m.content)), 'found front-desk text');
ai.checkEqual('the customer messages are kept', v.filter((m) => m.role === 'user').map((m) => m.content), ['Hi, my card was charged twice!', 'AC-20003']);`,
      hints: ['Drop the previous agent\u2019s system messages before adding the new one.'],
      solution: {
        code: `function startAgent(to, previousMessages) {
  return [{ role: 'system', content: ai.handoff.systemFor(to) }, ...previousMessages.filter((m) => m.role !== 'system')];
}

const front = [
  { role: 'system', content: ai.handoff.systemFor('front') },
  { role: 'user', content: 'Hi, my card was charged twice!' },
  { role: 'assistant', content: 'Which order is this about?' },
  { role: 'user', content: 'AC-20003' },
];
console.log(startAgent('billing', front).map((m) => m.role + ': ' + m.content.slice(0, 60)));
`,
        explanation: 'Each agent must start from its own instructions. Carrying the old system prompt along gives the new agent conflicting rules ("you cannot refund" vs "you handle refunds"), and models do not reliably pick the right one.',
      },
    },
  ],

  quiz: [
    {
      question: 'What is a handoff, mechanically?',
      options: [
        { text: 'A tool call that the runtime turns into a change of active agent and a new starting context', correct: true, explain: 'The model asks; code switches agents and decides what is passed on.' },
        { text: 'A message one model sends directly to another model', explain: 'Models do not talk to each other; your code calls each one.' },
        { text: 'Copying the whole model to a new server', explain: 'Only the conversation moves.' },
      ],
    },
    {
      question: 'Why did keyword routing loop on Kabir\u2019s battery?',
      options: [
        { text: '"Charge" matched the money rule, and billing handed faults back to the front desk', correct: true, explain: 'Rules by ownership (faults to tech first) route it correctly.' },
        { text: 'The handoff limit was too high', explain: 'The limit only stopped the loop; it did not cause it.' },
        { text: 'Tech was offline', explain: 'Tech was never reached.' },
      ],
    },
    {
      question: 'What does a handoff limit do?',
      options: [
        { text: 'Stops a conversation that is being passed around and lets a person take over', correct: true, explain: 'It is a safety net; the routing or context bug still needs fixing.' },
        { text: 'Makes the agents route correctly', explain: 'It changes nothing about routing.' },
        { text: 'Reduces tokens per call', explain: 'It only caps the number of handoffs.' },
      ],
    },
    {
      question: 'Which context did billing need least tokens for while still not making Asha repeat herself?',
      options: [
        { text: 'A short handoff note plus her last message', correct: true, explain: '1,880 tokens and no repeats, against 1,976 for the full transcript.' },
        { text: 'Only her last message', explain: 'She had to repeat the problem, and the run took an extra call.' },
        { text: 'The full transcript', explain: 'It works, but costs more tokens on every specialist call.' },
      ],
    },
  ],

  checks: [
    { id: 'tools', compute: () => [HANDOFF_AGENTS.front.tools, HANDOFF_AGENTS.billing.tools.includes('refund_payment'), HANDOFF_AGENTS.tech.tools.includes('refund_payment')], expected: [['transfer_to_billing', 'transfer_to_tech'], true, false] },
    {
      id: 'double',
      compute: async () => {
        const n = await run({ caseId: 'double-charge', context: 'none' });
        const f = await run({ caseId: 'double-charge', context: 'full' });
        const t = await run({ caseId: 'double-charge', context: 'note' });
        return [n.transcript.find((e) => e.from === 'billing' && e.kind === 'message')?.text, ...[n, f, t].flatMap((r) => [r.repeats, r.usage.calls, r.usage.input_tokens, r.resolved])];
      },
      expected: ['How can I help with order AC-20003?', 1, 6, 2186, true, 0, 5, 1976, true, 0, 5, 1880, true],
    },
    {
      id: 'battery',
      compute: async () => {
        const kw = await run({ caseId: 'battery', context: 'note', routing: 'keywords' });
        const own = await run({ caseId: 'battery', context: 'note', routing: 'ownership' });
        const full = await run({ caseId: 'battery', context: 'full', routing: 'ownership' });
        return [kw.stop, kw.path.join(' '), kw.usage.calls, own.path.join(' '), own.handoffs.length, own.usage.calls, own.refunds[0].amount, own.usage.input_tokens, full.usage.input_tokens];
      },
      expected: ['handoff_limit', 'front billing front billing front billing', 6, 'front tech billing', 2, 7, 32000, 2646, 3155],
    },
    { id: 'lost', compute: async () => { const r = await run({ caseId: 'battery', context: 'none', routing: 'ownership' }); return [r.stop, r.usage.calls, r.repeats]; }, expected: ['handoff_limit', 12, 4] },
    { id: 'view', compute: () => [buildView('billing', SAMPLE, 'none', 'ownership').length, buildView('billing', SAMPLE, 'note', 'ownership', SAMPLE[3].note, 'front').length, buildView('billing', SAMPLE, 'full', 'ownership').length, /goes to tech first/.test(systemFor('front', 'ownership'))], expected: [2, 3, 5, true] },
  ],
};
