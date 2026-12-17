// Lesson #4 — Context Windows.

import { fitToWindow, traceContextWindow } from '../../engine/context.js';
import { loadRealTokenizer } from '../../engine/tokenizer/real.js';
import { DEFAULT_CHAT, parseChat } from '../demo-chat.js';

export default {
  id: 'context-windows',
  topic: 4,
  title: 'Context Windows',
  track: 'llm',
  level: 'beginner',
  module: 1,
  minutes: 30,
  summary: 'A model can only use what fits in its context window — the system prompt, the conversation, documents, tool results and room for the answer. Anything that doesn’t fit is simply not seen.',
  objectives: [
    'Explain what counts towards the context window (input and output).',
    'Budget a context window: system prompt, history, documents and reserved output.',
    'Explain why chat APIs are stateless and what happens when a conversation outgrows the window.',
    'Choose a strategy for long conversations and long documents.',
  ],
  prerequisites: ['tokenization', 'transformer-architecture'],
  related: ['kv-cache', 'context-window-management', 'context-compaction', 'context-engineering', 'short-term-memory', 'token-budgets'],
  keyTerms: [
    { term: 'context window', definition: 'The maximum number of tokens a model can handle in one request, counting the input and the output it generates.' },
    { term: 'stateless', definition: 'Keeping nothing between requests. Chat APIs are stateless: each request must include all the conversation the model should see.' },
    { term: 'truncation', definition: 'Cutting content (for example the oldest messages) so a request fits the context window.' },
    { term: 'max_tokens', definition: 'A request setting that caps how many tokens the model may generate in its answer.' },
  ],
  checked: [],

  sections: {
    easyExample: [
      { type: 'p', text: 'Imagine the model works at a desk. Everything it needs for the current task must be **on the desk**: your instructions, the conversation so far, any documents — and some free space to write its answer. The desk has a fixed size. If you keep adding pages, the oldest ones fall off the back, and the model can no longer see them.' },
      { type: 'p', text: 'That desk is the [[context window]].' },
      { type: 'callout', kind: 'reality', title: 'In reality', text: 'The desk is measured in tokens, not pages. Today’s models range from a few thousand tokens to over a million, and nothing "falls off" by itself: your app decides what to drop, or the provider rejects a request that is too large.' },
    ],
    whatIsIt: [
      { type: 'p', text: 'The [[context window]] is the maximum number of tokens one request can involve. It includes **everything** the model reads and writes:' },
      {
        type: 'list',
        items: [
          'The system prompt (instructions, rules).',
          'The conversation history you send back with each request.',
          'Retrieved documents, tool definitions and tool results.',
          'The answer the model generates — so you must leave room for it, and [[max_tokens]] caps how long it may be.',
        ],
      },
      { type: 'p', text: 'Chat APIs are [[stateless]]: the model does not keep your conversation between requests. Your app sends the whole history every time. "Memory" in a chat is just the app re-sending earlier messages — until they no longer fit.' },
    ],
    whyNeeded: [
      { type: 'p', text: 'Why have a limit at all?' },
      {
        type: 'list',
        items: [
          '**Compute:** attention compares every token with every earlier token, so cost grows with the square of the length ([Self-Attention](#/lesson/self-attention)).',
          '**Memory:** the [KV cache](#/lesson/kv-cache) for a request grows with every token in it.',
          '**Training:** a model is trained on sequences up to some length and works best within it.',
        ],
      },
      { type: 'p', text: 'And why should *you* care? Because every token in the window is paid for on every request, slows down the first token of the answer, and — if you are not careful — your app silently drops the very information the user is asking about.' },
    ],
    predict: [
      {
        type: 'predict',
        question: 'A support chat runs in a 140-token window with 20 tokens reserved for the reply. Asha introduced herself in her first message. Several messages later she asks "What is my name?". The app drops the oldest messages to fit. What can the model do?',
        checkId: 'name-dropped',
        options: [
          { text: 'Answer "Asha" — models remember everything said in a chat', explain: 'Only what is in the current request is visible. Here the introduction was dropped before this request.' },
          { text: 'It can’t see her name any more: it may say it doesn’t know, or guess', correct: true, explain: 'Right. Her first message fell out of the window (the visualization shows exactly when). The model never received it in this request.' },
          { text: 'The API returns an error because the chat is too long', explain: 'The app dropped old messages so the request fits — no error, just missing information. (Without dropping, the provider would reject the request.)' },
        ],
      },
    ],
    underTheHood: [
      { type: 'p', text: 'Every request is a budget. A worked example for a RAG assistant:' },
      {
        type: 'worked',
        title: 'Budgeting an 8,192-token window',
        checkId: 'budget',
        steps: [
          { text: 'Context window', value: '8,192' },
          { text: 'System prompt with rules and examples', value: '− 500' },
          { text: 'Retrieved documents (5 passages × 800)', value: '− 4,000' },
          { text: 'Reserved for the answer (max_tokens)', value: '− 1,000' },
          { text: 'Left for conversation history', value: '2,692' },
        ],
        result: 'Only ~2,700 tokens of conversation fit. A long chat must be shortened somehow.',
      },
      { type: 'p', text: 'When content does not fit, an app has a few options:' },
      {
        type: 'table',
        head: ['Strategy', 'How', 'Risk'],
        rows: [
          ['Drop oldest ([[truncation]])', 'Remove the earliest turns until it fits (system prompt kept)', 'Early facts disappear — the "What is my name?" problem'],
          ['Summarize', 'Replace old turns with a short summary ([Context Compaction](#/lesson/context-compaction))', 'Details can be lost or distorted in the summary'],
          ['Retrieve', 'Store everything; put only relevant pieces in ([RAG](#/lesson/embeddings))', 'The right piece must actually be retrieved'],
          ['Reject', 'Send it anyway; the provider returns an error (often "context length exceeded")', 'A broken user experience if not handled'],
        ],
      },
      { type: 'p', text: '**On the output side:** if the answer reaches `max_tokens` or the window fills up, generation stops mid-sentence and the API reports a finish reason such as `length` instead of `stop`. Always check it.' },
      { type: 'p', text: '**Long isn’t the same as well used.** Research (*Lost in the Middle*, 2023) found that models tend to use information at the beginning and end of a long context better than information in the middle. Putting a 200-page document in the window doesn’t guarantee the model uses page 117.' },
      {
        type: 'worked',
        title: 'Re-sending history adds up',
        checkId: 'resend',
        steps: [
          { text: 'A chat of 10 turns, each adding 100 tokens; every request re-sends everything so far' },
          { text: 'Input tokens sent: 100 + 200 + … + 1,000', value: '5,500' },
          { text: 'Versus the 1,000 tokens of actual conversation', value: '5.5× more' },
        ],
        result: 'Because APIs are stateless, total input grows roughly with the square of the conversation length — a reason for summarizing and for [Prompt Caching](#/lesson/prompt-caching).',
      },
    ],
    visual: [
      { type: 'p', text: 'Part 1 shows the conversation filling the window and the oldest messages falling off. Shrink the window and watch when Asha’s introduction disappears. (Parts 2 and 3 belong to the next lesson, KV Cache.)' },
      { type: 'viz', id: 'context' },
    ],
    code: [
      { type: 'p', text: 'In code, a chat "remembers" only because you keep a `messages` array and send all of it each time.' },
      {
        type: 'playground',
        examples: [
          {
            id: 'cw-stateless',
            title: 'Chat APIs are stateless',
            description: 'The model only knows what you send in this request.',
            code: `// Request 1: introduce yourself
const r1 = await ai.chat({ messages: [{ role: 'user', content: 'My name is Asha.' }] });
// Request 2: a NEW request without the history
const r2 = await ai.chat({ messages: [{ role: 'user', content: 'What is my name?' }] });
console.log('without history:', r2.content.slice(0, 80) + '…');

// The app's job: keep the history and send it every time
const messages = [{ role: 'user', content: 'My name is Asha.' }, ai.toMessage(r1), { role: 'user', content: 'What is my name?' }];
const r3 = await ai.chat({ messages });
console.log('input tokens without history:', r2.usage.input_tokens, '| with history:', r3.usage.input_tokens);
// (The scripted Mock LLM can't answer names, but notice what you pay for: all of it.)
`,
          },
          {
            id: 'cw-fit',
            title: 'Fit a conversation into a budget',
            description: 'Drop the oldest non-system messages until it fits.',
            code: `const messages = [
  { role: 'system', content: 'You are Acme Cycles\\u2019 support assistant.' },
  { role: 'user', content: 'Hi, my name is Asha and I bought a Trail 500.' },
  { role: 'assistant', content: 'Hi Asha! How can I help?' },
  { role: 'user', content: 'The display shows error E1042 after riding in rain.' },
  { role: 'assistant', content: 'Remove the battery, dry the contacts and reinsert it.' },
  { role: 'user', content: 'What is my name?' },
];
const tokensOf = (m) => ai.countTokens(m.content) + 4;   // ~4 tokens of overhead per message
const budget = 60;

const kept = [...messages];
while (kept.reduce((s, m) => s + tokensOf(m), 0) > budget) {
  const i = kept.findIndex((m) => m.role !== 'system');   // oldest non-system message
  console.log('dropping:', kept[i].content);
  kept.splice(i, 1);
}
console.log('kept', kept.length, 'messages,', kept.reduce((s, m) => s + tokensOf(m), 0), 'tokens');
`,
          },
          {
            id: 'cw-limits',
            title: 'Hitting the limits',
            description: 'finish_reason "length" and a context-length error.',
            code: `const short = await ai.chat({ messages: [{ role: 'user', content: 'hello' }], max_tokens: 8 });
console.log('finish_reason:', short.finish_reason, '→', JSON.stringify(short.content));

try {
  await ai.chat({ messages: [{ role: 'user', content: 'word '.repeat(9000) }] });
} catch (err) {
  console.log(err.code, '—', err.message);
}
`,
          },
        ],
      },
      { type: 'p', text: '**Line by line** for the fitting loop:' },
      {
        type: 'code',
        lang: 'javascript',
        code: `const kept = [...messages];
while (total(kept) > budget) {
  const i = kept.findIndex((m) => m.role !== 'system');
  kept.splice(i, 1);
}`,
        notes: [
          { line: 1, text: 'Copy, so the full history is still stored (for summarising or retrieving later).' },
          { line: 2, text: '`budget` = window − reserved output. Count with the model’s tokenizer.' },
          { line: 3, text: 'Never drop the system prompt: it carries the rules (and dropping it would change the assistant’s behaviour).' },
          { line: 4, text: 'Remove the oldest turn. Real apps often drop whole user+assistant pairs so the chat stays coherent.' },
        ],
      },
    ],
    tradeoffs: [
      {
        type: 'table',
        head: ['Approach', 'Pros', 'Cons'],
        rows: [
          ['Put everything in a huge window', 'Simple; nothing is missed by retrieval', 'Paid on every request; slower first token; middle content may be under-used'],
          ['Retrieve only relevant pieces (RAG)', 'Cheap, fast, scales to any amount of data', 'Retrieval can miss the right piece'],
          ['Summarize old history', 'Keeps the gist of long chats in few tokens', 'Summaries lose details; extra model calls'],
        ],
      },
      { type: 'p', text: 'A good default: a fixed system prompt, the last few turns verbatim, a summary of older turns, and retrieved documents — all within a budget you measure in tokens ([Context Window Management](#/lesson/context-window-management)).' },
    ],
    mistakes: [
      {
        type: 'list',
        items: [
          '**Assuming the model remembers earlier requests.** APIs are stateless; only what you send is seen.',
          '**Forgetting the output.** If input fills the window, there is no room for the answer. Reserve `max_tokens`.',
          '**Dropping the system prompt** when trimming — the assistant silently loses its rules.',
          '**Estimating with characters.** Use real token counts; see [Tokenization](#/lesson/tokenization).',
          '**Not checking finish_reason.** A `length` finish means a cut-off answer — truncated JSON will fail to parse.',
          '**"Bigger window, no problem."** Larger contexts cost more per request, respond more slowly and don’t guarantee the model uses every part.',
        ],
      },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      {
        type: 'list',
        items: [
          'The context window is a token budget shared by the system prompt, history, documents, tool results and the answer.',
          'Chat APIs are stateless: your app re-sends the history every time, and pays for it every time.',
          'When it doesn’t fit, something must give: drop oldest, summarize, retrieve, or get an error.',
          'Reserve room for the output and check finish_reason; long contexts are costly and not always well used.',
        ],
      },
    ],
  },

  exercises: [
    {
      id: 'cw-budget-easy',
      type: 'calculate',
      difficulty: 'easy',
      title: 'What is left for history?',
      task: 'A model has a 4,096-token window. The system prompt is 300 tokens and you reserve 800 tokens for the answer. How many tokens are left for the conversation?',
      expected: 'A whole number of tokens.',
      answer: 2996,
      tolerance: 0,
      verify: () => 4096 - 300 - 800,
      hints: ['Subtract everything else from the window size.'],
      solution: { explanation: '4,096 − 300 − 800 = **2,996** tokens.' },
    },
    {
      id: 'cw-stateless-predict',
      type: 'predict',
      difficulty: 'easy',
      title: 'Where does chat memory come from?',
      task: 'In a chat app built on an LLM API, how does the model "remember" what you said three messages ago?',
      expected: 'How chat memory works.',
      options: [
        { text: 'The provider stores the conversation inside the model', why: 'Inference never changes the model, and the API keeps nothing between requests.' },
        { text: 'The app sends the earlier messages again with every new request', correct: true, why: 'Yes — the API is stateless; the history travels with each request.' },
        { text: 'The model updates its parameters after each message', why: 'Parameters only change during training.' },
      ],
      hints: ['Is the API stateful or stateless?'],
      solution: { explanation: 'The app re-sends the history. Once it no longer fits, older messages must be dropped, summarized or retrieved.' },
    },
    {
      id: 'cw-resend',
      type: 'calculate',
      difficulty: 'medium',
      title: 'The cost of re-sending',
      task: 'A chat has **10 turns**; each turn adds 100 tokens and every request re-sends the whole conversation so far. How many **input tokens** are sent in total over the 10 requests?',
      expected: 'A total number of tokens.',
      answer: 5500,
      tolerance: 0,
      verify: () => Array.from({ length: 10 }, (_, i) => (i + 1) * 100).reduce((a, b) => a + b, 0),
      hints: ['Request 1 sends 100, request 2 sends 200, …, request 10 sends 1,000.', '100 + 200 + … + 1,000 = 100 × (1 + 2 + … + 10).'],
      solution: { explanation: '100 × 55 = **5,500** tokens — 5.5× the 1,000 tokens of actual conversation.' },
    },
    {
      id: 'cw-design-long-chat',
      type: 'design',
      difficulty: 'medium',
      title: 'A strategy for long chats',
      task: 'Acme’s support chats sometimes run for 80 messages, far beyond the window. Customers often refer back to their order number from the first message. What is the best approach?',
      expected: 'The strategy that keeps important early facts within budget.',
      options: [
        { text: 'Drop the oldest messages until it fits', why: 'The order number from the first message would be lost — exactly what customers refer back to.' },
        { text: 'Keep the system prompt, the last few turns verbatim, and a running summary of older turns that preserves key facts like the order number', correct: true, why: 'Recent turns stay exact, important facts survive, and the size stays bounded.' },
        { text: 'Send all 80 messages and let the provider handle it', why: 'It will exceed the window (an error) or, if it fits, cost a lot on every request.' },
      ],
      hints: ['Which facts must survive, and which can be compressed?'],
      solution: { explanation: 'Recent verbatim + summary of older turns (+ structured facts like order IDs) is the standard pattern; see Context Compaction.' },
    },
    {
      id: 'cw-build-fit',
      type: 'build',
      difficulty: 'hard',
      title: 'Write fitToBudget',
      task: 'Write `fitToBudget(messages, budget)` that returns a new array: remove the **oldest non-system** message repeatedly until the total of `m.tokens` is ≤ budget. Never remove system messages; keep the original order.',
      inputs: 'messages: [{ role, tokens }], budget: number.',
      expected: 'System messages always kept; newest messages kept preferentially; total ≤ budget whenever possible.',
      starter: `function fitToBudget(messages, budget) {
  const kept = [...messages];
  // your code here
  return kept;
}

console.log(fitToBudget([{ role: 'system', tokens: 10 }, { role: 'user', tokens: 30 }, { role: 'assistant', tokens: 30 }, { role: 'user', tokens: 30 }], 80));
`,
      checkCode: `if (typeof fitToBudget !== 'function') ai.check('defines fitToBudget()', false, 'Define function fitToBudget(messages, budget).');
else {
  const msgs = [{ role: 'system', tokens: 10 }, { role: 'user', tokens: 30 }, { role: 'assistant', tokens: 30 }, { role: 'user', tokens: 30 }];
  ai.checkEqual('drops only the oldest non-system message', fitToBudget(msgs, 80).map((m) => m.tokens + m.role), ['10system', '30assistant', '30user']);
  ai.checkEqual('keeps everything when it fits', fitToBudget(msgs, 200).length, 4);
  ai.checkEqual('never drops the system message', fitToBudget(msgs, 5).map((m) => m.role), ['system']);
  ai.checkEqual('does not modify the input', msgs.length, 4);
}`,
      hints: ['Write a helper total(list) that sums m.tokens.', 'While total(kept) > budget: find the first index whose role is not "system"; if there is none, stop.', 'Remove it with kept.splice(i, 1).'],
      solution: {
        explanation: 'Loop while over budget, removing the first non-system message; stop if only system messages remain.',
        code: `function fitToBudget(messages, budget) {
  const kept = [...messages];
  const total = (list) => list.reduce((s, m) => s + m.tokens, 0);
  while (total(kept) > budget) {
    const i = kept.findIndex((m) => m.role !== 'system');
    if (i === -1) break;
    kept.splice(i, 1);
  }
  return kept;
}

console.log(fitToBudget([{ role: 'system', tokens: 10 }, { role: 'user', tokens: 30 }, { role: 'assistant', tokens: 30 }, { role: 'user', tokens: 30 }], 80));
`,
      },
    },
    {
      id: 'cw-fix-newest',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'Fix the bug: the latest question disappears',
      task: 'Users complain the assistant ignores their latest question. The trimming function is the culprit. Fix it so the **oldest** non-system messages are removed first.',
      inputs: 'The code below.',
      expected: 'The newest message is always kept when anything can be kept.',
      starter: `function trim(messages, budget) {
  const kept = [...messages];
  const total = () => kept.reduce((s, m) => s + m.tokens, 0);
  while (total() > budget) {
    let i = -1;
    kept.forEach((m, j) => { if (m.role !== 'system') i = j; });
    if (i === -1) break;
    kept.splice(i, 1);
  }
  return kept;
}

console.log(trim([{ role: 'system', tokens: 10 }, { role: 'user', tokens: 30, content: 'old' }, { role: 'user', tokens: 30, content: 'new' }], 45));
`,
      checkCode: `if (typeof trim !== 'function') ai.check('defines trim()', false, 'Keep the function name.');
else {
  const r = trim([{ role: 'system', tokens: 10 }, { role: 'user', tokens: 30, content: 'old' }, { role: 'user', tokens: 30, content: 'new' }], 45);
  ai.checkEqual('keeps the newest message', r.map((m) => m.content ?? m.role), ['system', 'new']);
}`,
      hints: ['Which index does the forEach loop end up choosing — the first or the last non-system message?'],
      solution: {
        explanation: 'The loop kept overwriting i, so it chose the **last** (newest) non-system message. Use findIndex to get the first (oldest) one.',
        code: `function trim(messages, budget) {
  const kept = [...messages];
  const total = () => kept.reduce((s, m) => s + m.tokens, 0);
  while (total() > budget) {
    const i = kept.findIndex((m) => m.role !== 'system');
    if (i === -1) break;
    kept.splice(i, 1);
  }
  return kept;
}

console.log(trim([{ role: 'system', tokens: 10 }, { role: 'user', tokens: 30, content: 'old' }, { role: 'user', tokens: 30, content: 'new' }], 45));
`,
      },
    },
  ],

  quiz: [
    {
      question: 'What counts towards the context window?',
      options: [
        { text: 'Only the user’s latest message', explain: 'Everything sent and generated counts.' },
        { text: 'The system prompt, history, documents, tool definitions and results, and the generated answer', correct: true, explain: 'Input and output share the same window.' },
        { text: 'Only the generated answer', explain: 'Input counts too — usually most of it.' },
      ],
    },
    {
      question: 'An answer stops mid-sentence and finish_reason is "length". What happened?',
      options: [
        { text: 'The model decided it was finished', explain: 'That would be "stop".' },
        { text: 'It hit max_tokens (or the window filled up)', correct: true, explain: 'Increase max_tokens, shorten the input, or ask for a shorter answer.' },
        { text: 'The network connection failed', explain: 'That would be an error, not a finish reason.' },
      ],
    },
    {
      question: 'Why does a long chat get more expensive per message as it goes on?',
      options: [
        { text: 'The provider charges more for later messages', explain: 'The price per token is the same.' },
        { text: 'Each request re-sends the growing history as input tokens', correct: true, explain: 'Stateless APIs mean you pay for the history again on every request.' },
        { text: 'The model gets tired', explain: 'Models don’t tire; the cost comes from re-sent tokens.' },
      ],
    },
    {
      question: 'Which statement about very long contexts is accurate?',
      options: [
        { text: 'If it fits, the model uses every part equally well', explain: 'Research has found information in the middle of long contexts tends to be used less reliably.' },
        { text: 'They are free once the model supports them', explain: 'Every input token is billed on every request and slows the first token.' },
        { text: 'They help, but cost more, respond more slowly and may under-use content in the middle', correct: true, explain: 'Often retrieving the relevant parts is better.' },
      ],
    },
  ],

  checks: [
    {
      id: 'name-dropped',
      compute: async () => {
        const tk = await loadRealTokenizer();
        const { steps } = traceContextWindow({ messages: parseChat(DEFAULT_CHAT).messages, window: 140, reserveForOutput: 20, countTokens: tk.count });
        return steps.at(-1).state.dropped.includes(1);
      },
      expected: true,
    },
    { id: 'budget', compute: () => 8192 - 500 - 4000 - 1000, expected: 2692 },
    { id: 'resend', compute: () => [Array.from({ length: 10 }, (_, i) => (i + 1) * 100).reduce((a, b) => a + b, 0), 5500 / 1000], expected: [5500, 5.5] },
    { id: 'fit-engine', compute: () => fitToWindow([{ role: 'system', tokens: 10 }, { role: 'user', tokens: 30 }, { role: 'user', tokens: 30 }], { window: 45 }).kept, expected: [0, 2] },
  ],
};
