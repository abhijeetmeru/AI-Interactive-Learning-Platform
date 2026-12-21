// Lesson #44 — Short-term Memory.

import { createMockLLM } from '../../engine/mock-llm/index.js';
import { loadRealTokenizer } from '../../engine/tokenizer/real.js';
import { simulateChat, newestWithin } from '../../engine/agents/short-term-memory.js';
import { CHAT_SYSTEM, CHAT_TURNS, RECALL_QUESTION } from '../agents/chat-session.js';

async function chat(strategy, o = {}) {
  const tk = await loadRealTokenizer();
  const llm = createMockLLM({ countTokens: tk.count, encode: tk.encode, decode: tk.decode });
  return simulateChat({ llm, countTokens: tk.count, system: CHAT_SYSTEM, turns: CHAT_TURNS, question: RECALL_QUESTION, strategy, ...o });
}
const both = (r) => r.recalled.name && r.recalled.order;

export default {
  id: 'short-term-memory',
  topic: 44,
  title: 'Short-term Memory',
  track: 'agents',
  level: 'intermediate',
  module: 9,
  minutes: 30,
  summary: 'A model remembers nothing between calls. Short-term memory is the conversation history your code sends again with every request, so it costs tokens on every turn and must fit the context window. When it gets long you choose what to keep: everything, the last few messages, whatever fits a token budget, or a summary of older messages plus the recent ones. Whatever you leave out, the model cannot know.',
  objectives: [
    'Explain why a chat model "remembers" only what is in the current request.',
    'Measure how re-sending the history makes each turn more expensive.',
    'Compare four strategies (full history, last N messages, token budget, summary + recent) by tokens and by what they forget.',
    'Keep important facts from falling out: pin them or summarize them.',
  ],
  prerequisites: ['context-windows', 'token-pricing'],
  related: ['long-term-memory', 'agent-loop', 'prompt-caching', 'context-compaction', 'context-engineering', 'context-window-management'],
  keyTerms: [
    { term: 'stateless', definition: 'Keeping nothing between requests. Each call to a chat model starts from only what that request contains.' },
    { term: 'short-term memory', definition: 'What the agent knows within one conversation or task: the messages, tool results and notes your code includes in each request.' },
    { term: 'sliding window', definition: 'Sending only the last N messages; older ones drop out as new ones arrive.' },
    { term: 'token budget', definition: 'A limit on how many tokens of history to send; the newest messages that fit are kept.' },
    { term: 'running summary', definition: 'A short summary of older messages, updated now and then by a model call, sent instead of those messages.' },
    { term: 'pinning', definition: 'Always sending certain messages or facts (such as the first message or the user\u2019s name), whatever else is trimmed.' },
  ],

  sections: {
    easyExample: [
      { type: 'p', text: 'You said "My name is Asha" earlier in this chat, so the agent can use it later in the same chat.' },
      { type: 'p', text: 'It feels as if the assistant remembers. In fact your app sends the whole conversation again with every new message, and the model reads it from the start each time. That re-sent history is the agent\u2019s [[short-term memory]]: it lasts as long as you keep sending it.' },
    ],
    whatIsIt: [
      { type: 'p', text: 'Chat model APIs are [[stateless]]: a request contains the messages, the model answers, and nothing is kept. (Some providers offer server-side conversation state as a convenience; the model still only uses what is put in front of it for that call.) Every turn therefore looks like this:' },
      {
        type: 'flow',
        steps: [
          { label: 'User sends a message', detail: 'append it to history' },
          { label: 'Choose what to send', detail: 'all, last N, budget, summary' },
          { label: 'Call the model', detail: 'system + chosen messages' },
          { label: 'Append the answer', detail: 'history grows by 2' },
        ],
      },
      { type: 'p', text: 'The course chat: Asha opens with "Hi, my name is Asha. I bought a Trail 500, order AC-10234.", then asks eight questions about charging, storage, error E1042, brakes, the warranty and returns. Her tenth message asks: "Before I go: what\u2019s my name, and which order are we talking about?" By then the chat holds 19 messages (328 tokens).' },
      { type: 'label', kind: 'simulated' },
      { type: 'p', text: 'The assistant\u2019s replies are written by the course from the Acme manuals; the final answer and the summaries come from the Mock LLM (simulated). It answers only from the messages in the request, which is exactly how real models behave here. Token counts use a real tokenizer (o200k).' },
    ],
    whyNeeded: [
      {
        type: 'list',
        items: [
          '**Follow-ups need context.** "And how do I clear it?" means nothing without "What does error E1042 mean?" before it.',
          '**Facts given once must last.** Users give their name, order or preferences once and expect you to keep them.',
          '**History is not free.** Every message is re-sent on every turn: cost and latency grow with the length of the chat.',
          '**The context window is finite.** A long chat, or an agent with big tool results, eventually does not fit ([Context Windows](#/lesson/context-windows)).',
        ],
      },
    ],
    predict: [
      {
        type: 'predict',
        question: 'To save tokens, the app sends only the last 6 messages. Asha\u2019s 10th message asks for her name and order number, which she gave in message 1. What does the model answer?',
        checkId: 'strategies',
        options: [
          { text: 'It does not know either of them', correct: true, explain: 'Message 1 is not in the request, so the model has no way to see it, however capable it is.' },
          { text: 'Both, because it remembers the earlier calls', explain: 'Nothing is remembered between calls; only the request counts.' },
          { text: 'Her name only', explain: 'Name and order were in the same first message, and that message was left out.' },
        ],
      },
    ],
    underTheHood: [
      { type: 'p', text: '**Cost grows every turn.** With the full history, each request carries everything before it:' },
      {
        type: 'table',
        caption: 'Input tokens per request, full history (Mock LLM, o200k counts; includes the system prompt and a few tokens per message).',
        head: ['Turn', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10'],
        rows: [['Input tokens', '44', '82', '130', '179', '206', '250', '297', '334', '372', '423']],
      },
      { type: 'p', text: 'The 10th request carries about 9.6 times the tokens of the 1st, and the whole chat costs **2,317** input tokens, although the messages themselves are only 328. Re-sending is why long chats get expensive: the total grows roughly with the square of the number of turns. ([Prompt caching](#/lesson/prompt-caching) makes a repeated beginning cheaper, but it still has to fit.)' },
      { type: 'p', text: '**Four strategies** for what to send:' },
      {
        type: 'list',
        items: [
          '**Full history**: everything, until it no longer fits.',
          '**[[Sliding window]]** (last N): fixed cost per turn; old messages vanish.',
          '**[[Token budget]]**: the newest messages that fit, say, 200 tokens; adapts to long and short messages.',
          '**[[Running summary]] + recent**: once enough older messages pile up, a model call folds them into a short summary; the summary plus the newest messages are sent.',
        ],
      },
      {
        type: 'table',
        caption: 'The same ten-turn chat under each strategy (from the engine).',
        head: ['Strategy', 'Input tokens, whole chat', 'Final request', 'Remembers name and order?'],
        rows: [
          ['Full history', '2,317', '423', 'yes'],
          ['Last 6 messages', '1,262', '145', 'no'],
          ['Token budget 200', '1,898', '263', 'no'],
          ['Summary + recent', '1,697 + 385 for 2 summary calls', '230', 'yes'],
        ],
      },
      {
        type: 'worked',
        title: 'Why the token budget forgets (checked against the engine)',
        checkId: 'budget',
        steps: [
          { text: 'Messages before the final answer', value: '19 (328 tokens)' },
          { text: 'Walk back from the newest, adding tokens until 200 would be passed', value: 'keeps 12 messages' },
          { text: 'Is message 1 (21 tokens) among them?', value: 'no → name and order are gone' },
          { text: 'With a budget of 400', value: 'all 19 fit → it remembers' },
        ],
        result: 'A budget protects cost, not meaning: it keeps the newest messages, wherever the important facts are.',
      },
      { type: 'p', text: 'The summary that saved the day is 38 tokens: "Earlier in this chat: the user\u2019s name is Asha; order AC-10234; bike: Trail 500. topics so far: charging, storage, error codes, brakes." It costs extra model calls and can lose details (it keeps no exact wording of the E1042 fix), but it keeps the facts that matter.' },
      {
        type: 'callout',
        kind: 'reality',
        title: 'In reality',
        text: 'Real context windows hold far more than this ten-turn chat, so for short chats "send everything" is often fine. The strategies matter for long conversations and for agents, whose tool results can be thousands of tokens each. Real summaries are written by a model and can drop or distort facts, so production systems often combine them with [[pinning]] (always keep the system prompt, the first user message or extracted key facts) and with long-term memory for what must survive the session.',
      },
    ],
    visual: [
      { type: 'p', text: 'Start with "last N messages" and step to the answer. Then try the token budget at 200 and 400, and the summary.' },
      { type: 'viz', id: 'short-term-memory' },
    ],
    code: [
      { type: 'p', text: 'The playground has Asha\u2019s chat (`ai.chatSession`), the context builder (`ai.buildContext`) and a full replay under any strategy (`ai.simulateChat({ strategy, n, budget })`).' },
      {
        type: 'playground',
        examples: [
          {
            id: 'stm-compare',
            title: 'Four strategies, one chat',
            description: 'Tokens over the whole chat, and what the model answers at the end.',
            code: `for (const strategy of ['full', 'last-n', 'token-budget', 'summary']) {
  const r = ai.simulateChat({ strategy, n: 6, budget: 200 });
  console.log(strategy.padEnd(13), 'tokens:', r.usage.input_tokens + r.usage.summaryTokens, '| final request:', r.finalInputTokens, '|', r.answer);
}
`,
          },
          {
            id: 'stm-manual',
            title: 'Send history yourself',
            description: 'Build the messages array turn by turn and see what the model gets.',
            code: `const { system, turns, question } = ai.chatSession;
const history = [];
for (const t of turns) history.push({ role: 'user', content: t.user }, { role: 'assistant', content: t.assistant });
history.push({ role: 'user', content: question });

const ctx = ai.buildContext({ system, history, strategy: 'last-n', n: 6 });
console.log('sending', ctx.messages.length, 'messages; left out', ctx.dropped.length);
const res = await ai.chat({ messages: ctx.messages });
console.log(res.content, '| input tokens:', res.usage.input_tokens);

const full = await ai.chat({ messages: [{ role: 'system', content: system }, ...history] });
console.log(full.content, '| input tokens:', full.usage.input_tokens);
`,
          },
        ],
      },
    ],
    tradeoffs: [
      {
        type: 'table',
        head: ['Strategy', 'Cost per turn', 'Forgets', 'Extra work'],
        rows: [
          ['Full history', 'Grows every turn', 'Nothing, until it does not fit', 'None'],
          ['Last N messages', 'Flat', 'Everything older, including key facts', 'None'],
          ['Token budget', 'Capped', 'Everything older; adapts to message size', 'Counting tokens'],
          ['Summary + recent', 'Low, plus summary calls', 'Details the summary drops', 'Summary calls; can distort'],
          ['Pinning + any of the above', 'Slightly higher', 'Less of what matters', 'Deciding what to pin'],
        ],
      },
      { type: 'p', text: 'A simple default: keep everything while it comfortably fits; past a threshold, summarize older messages and pin the system prompt plus any facts the user gave about themselves. Measure on your own chats: what matters is whether answers stay right, not how many tokens you saved.' },
    ],
    mistakes: [
      {
        type: 'list',
        items: [
          '**Believing the model remembers.** A new request without the history is a new conversation.',
          '**Trimming by count and losing the first message.** Names, order numbers and goals are often said once, at the start.',
          '**Cutting in the middle of a tool call.** Dropping the assistant message that requested a tool but keeping its tool result makes the request invalid (the Mock LLM rejects it, as real APIs do).',
          '**Summarizing on every turn.** Batch it: summarize when several older messages have piled up.',
          '**Not counting tool results.** In agents, one search result can be larger than the whole chat.',
          '**Ignoring growth.** Cost per turn grows with history; budget for long sessions, not the first message.',
        ],
      },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      {
        type: 'list',
        items: [
          'The model is stateless: short-term memory is the history your code re-sends with each request.',
          'Re-sending makes each turn costlier: 44 → 423 input tokens over ten turns, 2,317 in total.',
          'Last-N and token budgets cap the cost but forget the oldest messages, here exactly the ones with Asha\u2019s name and order.',
          'A running summary (plus the recent messages) kept the facts for fewer tokens, at the price of extra calls and lost detail.',
          'Pin what must never fall out, and move what must outlive the chat to long-term memory.',
        ],
      },
    ],
  },

  exercises: [
    {
      id: 'stm-new-call',
      type: 'predict',
      difficulty: 'easy',
      title: 'A fresh request',
      task: 'After Asha\u2019s chat, your code sends a new request containing only the system prompt and "What\u2019s my name?". What does the model know?',
      expected: 'What the model can see.',
      options: [
        { text: 'Nothing about Asha: the request does not contain the chat', correct: true, why: 'Chat APIs keep nothing between calls.' },
        { text: 'Her name, from the earlier calls', why: 'There is no memory between calls unless you send it.' },
        { text: 'Everything, because it is the same API key', why: 'The key identifies your account, not a conversation.' },
      ],
      hints: ['What is in the messages array?'],
      solution: { explanation: 'Only what is in the request counts. To "remember", send the history again (short-term memory) or load saved facts (long-term memory).' },
    },
    {
      id: 'stm-dropped',
      type: 'calculate',
      difficulty: 'easy',
      title: 'How much falls out?',
      task: 'At the final turn the chat has 19 messages (Asha\u2019s question included). With a window of the last 6 messages, how many are left out?',
      expected: 'A number of messages.',
      answer: 13,
      tolerance: 0,
      verify: async () => (await chat('last-n', { n: 6 })).last.dropped.length,
      hints: ['19 − 6.'],
      solution: { explanation: '**13** messages, including message 1 with her name and order.' },
    },
    {
      id: 'stm-growth',
      type: 'calculate',
      difficulty: 'medium',
      title: 'How much bigger?',
      task: 'With the full history, the 1st request has 44 input tokens and the 10th has 423. How many times larger is the 10th? Give 2 decimals.',
      expected: 'A ratio.',
      answer: 9.61,
      tolerance: 0.01,
      verify: async () => {
        const r = await chat('full');
        return Math.round((r.perTurn[9].inputTokens / r.perTurn[0].inputTokens) * 100) / 100;
      },
      hints: ['423 / 44.'],
      solution: { explanation: '423 / 44 ≈ **9.61**. Each turn re-sends everything before it, so the cost per turn keeps climbing even when the new message is short.' },
    },
    {
      id: 'stm-budget',
      type: 'predict',
      difficulty: 'medium',
      title: 'A bigger budget',
      task: 'The token budget is raised from 200 to 400 tokens of history. Does the model now give Asha\u2019s name and order?',
      expected: 'Yes or no, and why.',
      verify: async () => (both(await chat('token-budget', { budget: 400 })) ? 'Yes: all 19 messages (328 tokens) fit, so message 1 is sent' : 'No'),
      options: [
        { text: 'Yes: all 19 messages (328 tokens) fit, so message 1 is sent', correct: true, why: 'The budget is larger than the whole chat.' },
        { text: 'No', why: 'The whole chat is 328 tokens, below 400.' },
        { text: 'Only her name', why: 'Name and order are in the same message.' },
      ],
      hints: ['How many tokens do all the messages take?'],
      solution: { explanation: '**Yes.** At 400 tokens nothing is trimmed yet. Budgets only start forgetting once the chat outgrows them, which in a long session it will.' },
    },
    {
      id: 'stm-design',
      type: 'design',
      difficulty: 'medium',
      title: 'A long support session',
      task: 'Acme\u2019s support chat can run for an hour with large pasted logs. Answers must keep using the customer\u2019s name, bike and order, and cost per turn must stay bounded. Which strategy fits best?',
      expected: 'A strategy and why.',
      options: [
        { text: 'Pin the key facts (name, bike, order), keep a running summary of older turns, and send the recent messages in full', correct: true, why: 'Bounded cost, recent detail, and the facts that matter can never fall out.' },
        { text: 'Always send the full history', why: 'An hour with pasted logs will grow costly and eventually overflow the context window.' },
        { text: 'Send only the last 4 messages', why: 'Cheap, but the name, bike and order vanish within minutes.' },
      ],
      hints: ['Which facts must never drop out, and which details can be summarized?'],
      solution: { explanation: 'Combine strategies: pin what must survive, summarize what is old, keep what is recent. Then check answers on real long chats.' },
    },
    {
      id: 'stm-build',
      type: 'build',
      difficulty: 'hard',
      title: 'Pin the first message',
      task: 'Write `pinnedWindow(history, n)` that returns the first message plus the last `n` messages of `history`, in order, without repeating a message when the history is short. Then use it so the model can answer Asha\u2019s final question.',
      expected: 'With n = 6, the model answers with Asha\u2019s name and order AC-10234.',
      starter: `function pinnedWindow(history, n) {
  return history.slice(-n); // your code here
}

const { system, turns, question } = ai.chatSession;
const history = [];
for (const t of turns) history.push({ role: 'user', content: t.user }, { role: 'assistant', content: t.assistant });
history.push({ role: 'user', content: question });
const res = await ai.chat({ messages: [{ role: 'system', content: system }, ...pinnedWindow(history, 6)] });
console.log(res.content);
`,
      checkCode: `if (typeof pinnedWindow !== 'function') ai.check('defines pinnedWindow()', false, 'Define pinnedWindow(history, n).');
else {
  const h = [1, 2, 3, 4, 5, 6, 7].map((i) => ({ role: i % 2 ? 'user' : 'assistant', content: 'm' + i }));
  ai.checkEqual('first + last 3', pinnedWindow(h, 3).map((m) => m.content), ['m1', 'm5', 'm6', 'm7']);
  ai.checkEqual('short history: no duplicates', pinnedWindow(h.slice(0, 2), 6).map((m) => m.content), ['m1', 'm2']);
  const { system, turns, question } = ai.chatSession;
  const hist = [];
  for (const t of turns) hist.push({ role: 'user', content: t.user }, { role: 'assistant', content: t.assistant });
  hist.push({ role: 'user', content: question });
  const res = await ai.chat({ messages: [{ role: 'system', content: system }, ...pinnedWindow(hist, 6)] });
  ai.check('the model now knows the name and order', /Asha/.test(res.content) && /AC-10234/.test(res.content), 'Answer was: ' + res.content);
}`,
      hints: ['If the history has n + 1 messages or fewer, return it whole.', 'Otherwise: [history[0], ...history.slice(-n)].'],
      solution: {
        code: `function pinnedWindow(history, n) {
  if (history.length <= n + 1) return history.slice();
  return [history[0], ...history.slice(-n)];
}

const { system, turns, question } = ai.chatSession;
const history = [];
for (const t of turns) history.push({ role: 'user', content: t.user }, { role: 'assistant', content: t.assistant });
history.push({ role: 'user', content: question });
const res = await ai.chat({ messages: [{ role: 'system', content: system }, ...pinnedWindow(history, 6)] });
console.log(res.content);
`,
        explanation: 'Seven messages instead of six, and the answer is right. Pinning is the cheapest fix when you know where the important facts are; when you do not, extract them into a pinned note or long-term memory.',
      },
    },
    {
      id: 'stm-fix',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'The budget that keeps the wrong end',
      task: 'This token-budget trimmer should keep the newest messages that fit, but it keeps the oldest ones, so the model never sees the question it is meant to answer. Fix it.',
      expected: 'The kept messages always include the newest one.',
      starter: `function trimToBudget(messages, budget) {
  const kept = [];
  let used = 0;
  for (let i = 0; i < messages.length; i++) {
    const t = ai.countTokens(messages[i].content);
    if (used + t > budget) break;
    kept.push(messages[i]);
    used += t;
  }
  return kept;
}

const msgs = ['first message here', 'second', 'third one', 'the newest question?'].map((content) => ({ role: 'user', content }));
console.log(trimToBudget(msgs, 6).map((m) => m.content));
`,
      checkCode: `const msgs = ['first message here', 'second', 'third one', 'the newest question?'].map((content) => ({ role: 'user', content }));
const out = trimToBudget(msgs, 6).map((m) => m.content);
ai.check('keeps the newest message', out.at(-1) === 'the newest question?', 'Got ' + JSON.stringify(out));
ai.check('stays in chronological order', JSON.stringify(out) === JSON.stringify(msgs.map((m) => m.content).filter((c) => out.includes(c))), 'Order changed: ' + JSON.stringify(out));
ai.check('stays within the budget', out.reduce((a, c) => a + ai.countTokens(c), 0) <= 6, 'Over budget.');
ai.checkEqual('a big budget keeps everything', trimToBudget(msgs, 100).length, 4);`,
      hints: ['Walk from the end of the array, and add each kept message to the front.'],
      solution: {
        code: `function trimToBudget(messages, budget) {
  const kept = [];
  let used = 0;
  for (let i = messages.length - 1; i >= 0; i--) {
    const t = ai.countTokens(messages[i].content);
    if (used + t > budget) break;
    kept.unshift(messages[i]);
    used += t;
  }
  return kept;
}

const msgs = ['first message here', 'second', 'third one', 'the newest question?'].map((content) => ({ role: 'user', content }));
console.log(trimToBudget(msgs, 6).map((m) => m.content));
`,
        explanation: 'Trim from the old end: walk backwards from the newest message and stop when the next older one would not fit. `unshift` keeps the order chronological, which models expect.',
      },
    },
  ],

  quiz: [
    {
      question: 'Where does a chat model\u2019s memory of earlier messages come from?',
      options: [
        { text: 'From the messages your code sends again in each request', correct: true, explain: 'Chat APIs are stateless; the history is re-sent.' },
        { text: 'From the model updating its weights after each message', explain: 'Weights do not change during a chat.' },
        { text: 'From a cache of the user\u2019s previous answers inside the model', explain: 'Prompt caches speed up repeated text but hold nothing the request does not send.' },
      ],
    },
    {
      question: 'Why did the whole ten-turn chat cost 2,317 input tokens when its messages are only 328 tokens?',
      options: [
        { text: 'Every request re-sends all earlier messages, so early messages are paid for again and again', correct: true, explain: 'Turn 1 is sent ten times, turn 2 nine times, and so on.' },
        { text: 'The tokenizer counts each word several times', explain: 'Counting is the same; the messages are sent repeatedly.' },
        { text: 'The Mock LLM adds hidden tokens to make it look expensive', explain: 'It adds only a few tokens per message for roles, as real chat formats do.' },
      ],
    },
    {
      question: 'Which strategy kept Asha\u2019s name and order while sending fewer tokens than the full history?',
      options: [
        { text: 'A running summary plus the recent messages', correct: true, explain: 'The 38-token summary carried the facts from message 1.' },
        { text: 'The last 6 messages', explain: 'Cheapest, but message 1 fell out.' },
        { text: 'A 200-token budget', explain: 'It kept the newest 12 messages, not the first.' },
      ],
    },
    {
      question: 'What is the main risk of a running summary?',
      options: [
        { text: 'It can drop or distort details, and it costs extra model calls', correct: true, explain: 'Summaries keep what the summarizer thought important.' },
        { text: 'It makes every request larger than the full history', explain: 'Its purpose is to make requests smaller.' },
        { text: 'The model cannot read summaries', explain: 'A summary is ordinary text in the request.' },
      ],
    },
  ],

  checks: [
    { id: 'growth', compute: async () => { const r = await chat('full'); return [...r.perTurn.map((t) => t.inputTokens), r.usage.input_tokens]; }, expected: [44, 82, 130, 179, 206, 250, 297, 334, 372, 423, 2317] },
    {
      id: 'messages',
      compute: async () => {
        const tk = await loadRealTokenizer();
        const r = await chat('full');
        const before = r.history.slice(0, -1);
        return [before.length, before.reduce((a, m) => a + tk.count(m.content), 0), tk.count(CHAT_TURNS[0].user), Math.round((423 / 44) * 10) / 10];
      },
      expected: [19, 328, 21, 9.6],
    },
    {
      id: 'strategies',
      compute: async () => {
        const f = await chat('full');
        const l = await chat('last-n', { n: 6 });
        const b = await chat('token-budget', { budget: 200 });
        const s = await chat('summary', { n: 6 });
        return [f.usage.input_tokens, f.last.inputTokens, both(f), l.usage.input_tokens, l.last.inputTokens, both(l), l.recalled.name, b.usage.input_tokens, b.last.inputTokens, both(b), s.usage.input_tokens, s.usage.summaryTokens, s.usage.summaryCalls, s.last.inputTokens, both(s)];
      },
      expected: [2317, 423, true, 1262, 145, false, false, 1898, 263, false, 1697, 385, 2, 230, true],
    },
    {
      id: 'budget',
      compute: async () => {
        const tk = await loadRealTokenizer();
        const r = await chat('full');
        const before = r.history.slice(0, -1);
        const kept = newestWithin(before, 200, tk.count);
        const big = await chat('token-budget', { budget: 400 });
        return [before.length, kept.length, kept.includes(0), both(big)];
      },
      expected: [19, 12, false, true],
    },
    {
      id: 'summary-text',
      compute: async () => {
        const tk = await loadRealTokenizer();
        const s = await chat('summary', { n: 6 });
        return [tk.count(s.last.summary), /Asha/.test(s.last.summary) && /AC-10234/.test(s.last.summary)];
      },
      expected: [38, true],
    },
  ],
};
