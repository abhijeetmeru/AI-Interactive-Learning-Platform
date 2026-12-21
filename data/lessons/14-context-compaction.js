// Lesson #77 — Context Compaction.

import { createMockLLM } from '../../engine/mock-llm/index.js';
import { loadRealTokenizer } from '../../engine/tokenizer/real.js';
import { runInvestigation } from '../../engine/frameworks/compaction.js';
import { INVESTIGATION_STEPS, KEY_FACTS } from '../../data/frameworks/investigation.js';

let model = null;
let tokenizer = null;
async function setup() {
  if (!model) {
    tokenizer = await loadRealTokenizer();
    model = createMockLLM({ countTokens: tokenizer.count, encode: tokenizer.encode, decode: tokenizer.decode });
  }
  return { llm: model, countTokens: tokenizer.count };
}
const cache = new Map();
async function run(strategy) {
  if (!cache.has(strategy)) cache.set(strategy, runInvestigation({ ...(await setup()), strategy }));
  return cache.get(strategy);
}
const factIds = (r) => r.facts.filter((f) => f.kept).map((f) => f.id);

export default {
  id: 'context-compaction',
  topic: 77,
  title: 'Context Compaction',
  track: 'agents',
  level: 'advanced',
  module: 14,
  minutes: 30,
  summary: 'A long agent run piles up tool results until the context window is full. Compaction shrinks the context mid-run: drop old exchanges, clear old tool results, summarize the earlier work, or have the agent keep notes outside the context. Each choice loses something. On a 24-step investigation, doing nothing failed at call 18, dropping old turns made the agent redo work forever, and only a template summary or notes kept all 8 key facts.',
  objectives: [
    'Explain why long agent runs outgrow the context window, and when to compact.',
    'Compare dropping, clearing, free summaries, template summaries and notes on cost and on what the final answer still knows.',
    'Write a summary template that keeps identifiers, decisions and deadlines exact.',
    'Compact without breaking the message format (tool calls and their results stay together).',
  ],
  prerequisites: ['context-engineering', 'short-term-memory'],
  related: ['context-windows', 'long-term-memory', 'state-checkpoints', 'langgraph', 'openai-agents-sdk', 'agent-loop'],
  keyTerms: [
    { term: 'compaction', definition: 'Shrinking an agent\u2019s context during a run so it can keep going: dropping, clearing or summarizing earlier messages.' },
    { term: 'compaction threshold', definition: 'The context size at which the runner compacts, set below the window so there is room for the next call and its answer.' },
    { term: 'tool-result clearing', definition: 'Replacing old tool results with a short placeholder while keeping the record of which tools were called.' },
    { term: 'structured summary', definition: 'A summary written into fixed sections (facts, decisions, open items) with instructions to copy identifiers, names, dates and amounts exactly.' },
    { term: 'agent notes', definition: 'Facts the agent writes to storage outside its context (a file, a memory store) as it goes, so they survive compaction.' },
  ],

  sections: {
    easyExample: [
      { type: 'p', text: 'When an agent\u2019s working memory gets too full, it rewrites the old parts into a short summary so it can keep going.' },
      { type: 'p', text: 'An investigator\u2019s desk fills up with printouts. They can throw away the oldest pile (and forget what was in it), keep only the cover sheets ("I printed the hub report"), write a quick summary of the pile, fill in a case form with the exact order numbers and amounts, or jot each important finding in a notebook as they go. Only the last two still have the exact numbers at the end.' },
    ],
    whatIsIt: [
      {
        type: 'flow',
        steps: [
          { label: 'Call the model', detail: 'with the context so far' },
          { label: 'Add the tool result', detail: 'context grows' },
          { label: 'Over the threshold?', detail: 'e.g. 6,000 tokens' },
          { label: 'Compact', detail: 'drop, clear, summarize or rely on notes' },
          { label: 'Carry on', detail: 'with a smaller context' },
        ],
      },
      { type: 'p', text: '[[compaction]] runs inside the agent loop. Before each model call the runner counts the context; past the [[compaction threshold]] it shrinks the context down to a target and continues. The strategies:' },
      {
        type: 'list',
        items: [
          '**Drop the oldest exchanges.** Cheap; whatever was in them is gone, including what was already done.',
          '**[[tool-result clearing]].** Keep the record of each tool call but replace old results with a placeholder. The agent knows the call happened and can repeat it if needed.',
          '**Summarize freely.** One extra model call: "summarize the conversation so far".',
          '**[[structured summary]].** One extra model call, into a template that asks for exact identifiers, decisions, ruled-out causes and open items.',
          '**[[agent notes]].** The agent saves each key fact with a tool as it finds it; old tool results are cleared, the notes are not.',
        ],
      },
      { type: 'label', kind: 'simulated' },
      { type: 'p', text: 'The investigation is invented: Acme\u2019s operations agent works out why six deliveries to Mumbai are late, in 24 tool calls whose results (tracking events, emails, stock lists, logs) add up to 10,189 tokens, more than the 8,192-token window. Eight key facts turn up along the way. The agent and the summarizers are the Mock LLM (simulated). The free summarizer is written to keep the gist and lose exact values, which is how free summaries tend to fail; real summaries vary. The runner, token counts, compaction and the grading of the final report are real code.' },
    ],
    whyNeeded: [
      {
        type: 'list',
        items: [
          '**Tool results are big.** One page read or log search can be thousands of tokens, and agents make dozens of calls.',
          '**Windows are finite.** Past the window the request fails outright ([Context Windows](#/lesson/context-windows)).',
          '**Long contexts cost more and read worse.** Every call re-reads everything, and important details get lost among the rest ([Context Engineering](#/lesson/context-engineering)).',
          '**The run must still finish correctly.** Compaction is only good if the final answer still has what it needs.',
        ],
      },
    ],
    predict: [
      {
        type: 'predict',
        question: 'The agent runs with no compaction. The 24 tool results add up to more than the 8,192-token window. What happens?',
        checkId: 'none',
        options: [
          { text: 'The request fails part-way through (context_length_exceeded) and there is no report', correct: true, explain: 'At call 18 the request was 8,540 tokens. A real API rejects such a request the same way.' },
          { text: 'The model silently forgets the oldest messages and carries on', explain: 'Chat APIs do not drop messages for you; the request is rejected.' },
          { text: 'It finishes, but slowly', explain: 'Not past the window.' },
        ],
      },
    ],
    underTheHood: [
      { type: 'p', text: 'All runs use the same settings: compact when the next request would pass 6,000 tokens (well under the 8,192 window, leaving room for the answer), shrink to about 3,000, and always keep the last 3 exchanges untouched.' },
      {
        type: 'table',
        caption: 'The 24-step investigation, one run per strategy. Facts: how many of the 8 key facts the final report states exactly.',
        head: ['Strategy', 'Finished?', 'Facts', 'Model calls', 'Tokens in all'],
        rows: [
          ['None', 'No: window exceeded at call 18', '—', '17', '75,763'],
          ['Drop oldest', 'No: 40 calls, steps redone 28 times', '—', '40', '156,159'],
          ['Clear old results', 'Yes', '3 of 8', '25', '93,763'],
          ['Free summary', 'Yes', '3 of 8', '25 + 2 summary', '95,451'],
          ['Template summary', 'Yes', '8 of 8', '25 + 2 summary', '96,175'],
          ['Agent notes', 'Yes', '8 of 8', '33 (8 notes)', '127,475'],
        ],
      },
      { type: 'p', text: '**Dropping** the oldest exchanges removed the record of what had been done. The agent looked at the conversation, saw no sign of the first steps, and did them again; then those were dropped and it did them again. It never wrote the report. Whatever you remove, keep a record of progress.' },
      { type: 'p', text: '**Clearing old results** kept the tool calls, so the agent knew which steps were done and moved on, using no extra model calls. But the report could only state what was still visible: the late order IDs (still visible in the arguments of its six shipment calls), and the customer at risk and the deadline (found in the last steps, never cleared). The courier cause, the supplier batch, the decision and the refund total had been cleared and came out as "unknown". Clearing suits results you can fetch again cheaply; this agent would have had to repeat the calls.' },
      { type: 'p', text: '**A free summary** ("summarize the conversation so far") kept the story but blurred the details: "several orders are late", "a supplier batch arrived about a week late", "Priya approved refunding the delivery fee", "about ₹3,000". The report sounded complete and was wrong in the exact places that mattered: no order IDs, no batch number, no full name, no exact total.' },
      {
        type: 'worked',
        title: 'What one template compaction did',
        checkId: 'structured-event',
        steps: [
          { text: 'Context before call 13', value: '6,417 tokens (over 6,000)' },
          { text: 'Exchanges summarized', value: '9 (steps s1–s9); the last 3 kept as they were' },
          { text: 'Context after', value: '1,796 tokens' },
          { text: 'Cost of the summary call', value: '4,600 tokens in, 94 out' },
        ],
        result: 'About 4,600 tokens of context removed for one call of about the same size. Two compactions over the run cost 9,240 + 289 tokens.',
      },
      { type: 'p', text: '**The template summary** asked for exactly what the report needed: steps done, facts copied exactly, decisions with who approved, ruled-out causes, open items with deadlines. Same number of calls as the free summary, all 8 facts kept. The template is the whole difference.' },
      { type: 'p', text: '**Agent notes** never depended on a summary: each key fact went into a notes file the moment it was found (8 `save_note` calls), and the notes are never cleared. All 8 facts survived, but the extra calls each re-read the context, so it cost the most tokens (127,475). Notes also outlive the run: they can feed a checkpoint or long-term memory ([State and Checkpoints](#/lesson/state-checkpoints), [Long-term Memory](#/lesson/long-term-memory)).' },
      { type: 'p', text: '**Keep the message format valid.** A tool result must follow the assistant message that called it. If compaction removes the call but keeps its result (or splits them), the API rejects the request. Always remove or summarize whole exchanges.' },
      {
        type: 'callout',
        kind: 'reality',
        title: 'In reality',
        text: 'Agent frameworks and model APIs increasingly offer compaction for you, such as automatic summaries of older turns or clearing of old tool results, and the OpenAI Agents SDK has a compacting session (see [OpenAI Agents SDK](#/lesson/openai-agents-sdk)). Check what a built-in compactor keeps before relying on it, give it your own instructions or template where you can, and test on your longest real runs: grade the final answers for the exact facts, not just whether the run finished.',
      },
    ],
    visual: [
      { type: 'p', text: 'Pick a strategy and step through the run: context size per call, the threshold, each compaction, and which facts the final report kept.' },
      { type: 'viz', id: 'context-compaction' },
    ],
    code: [
      { type: 'p', text: 'The playground has `ai.investigation` (task, 24 steps, key facts, strategies, the template), `ai.contextTokens(messages, tools)`, `ai.compact({ messages, strategy })`, `ai.gradeReport(report)` and `ai.runInvestigation({ strategy, threshold, target, keepRecent })`. A run makes 17 to 40 model calls, so run one strategy per example.' },
      {
        type: 'playground',
        examples: [
          {
            id: 'cc-structured',
            title: 'Template summary',
            description: 'The whole run with the template summary (27 model calls).',
            code: `const r = ai.runInvestigation({ strategy: 'summary-structured' });
for (const e of r.events) console.log('before call', e.atCall, ':', e.before, '→', e.after, 'tokens');
console.log(r.report);
console.log('facts kept:', r.kept, 'of 8');
`,
          },
          {
            id: 'cc-free',
            title: 'Free summary',
            description: 'Same run, "summarize the conversation so far" (27 model calls).',
            code: `const r = ai.runInvestigation({ strategy: 'summary-free' });
console.log(r.events[0].summary);
console.log('---');
console.log(r.report);
console.log('lost:', r.facts.filter((f) => !f.kept).map((f) => f.label));
`,
          },
          {
            id: 'cc-none',
            title: 'No compaction',
            description: 'Context per call until it no longer fits (17 model calls).',
            code: `const r = ai.runInvestigation({ strategy: 'none' });
console.log(r.perCall.join(' '));
console.log(r.error.message);
`,
          },
        ],
      },
    ],
    tradeoffs: [
      {
        type: 'table',
        head: ['Strategy', 'Extra cost', 'Keeps', 'Loses'],
        rows: [
          ['Drop oldest', 'None', 'Recent turns', 'Old facts and the record of progress'],
          ['Clear old results', 'None', 'Which calls happened', 'Old results, unless fetched again'],
          ['Free summary', 'One call per compaction', 'The gist', 'Exact IDs, names, amounts'],
          ['Template summary', 'One call per compaction', 'What the template asks for', 'Whatever it leaves out'],
          ['Agent notes', 'A tool call per fact', 'Everything noted', 'What the agent did not think to note'],
        ],
      },
      { type: 'p', text: 'Compact later (a higher threshold) and you compact less often but each call is bigger; compact sooner and you pay more summary calls. Keeping more recent exchanges protects the current step but compacts less. Combine strategies: clear bulky results first, summarize into a template when that is not enough, and keep notes for facts that must survive.' },
    ],
    mistakes: [
      {
        type: 'list',
        items: [
          '**Waiting for the window error.** Compact before the window, with room for the next call and its answer.',
          '**Dropping messages without a record of progress.** The agent redoes the work.',
          '**"Summarize the conversation" with no template.** The details that matter are the first to go.',
          '**Splitting a tool call from its result.** The request becomes invalid.',
          '**Testing only that the run finishes.** Grade the final answer for the exact facts.',
          '**Compacting the system prompt or the task.** Keep them; compact the work in between.',
        ],
      },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      {
        type: 'list',
        items: [
          'Long agent runs outgrow the window; with no compaction the 24-step run failed at call 18.',
          'Dropping old turns lost the record of progress: 28 repeated steps and no report.',
          'Clearing old results and free summaries finished, but kept only 3 of 8 facts.',
          'A template summary kept 8 of 8 for the same cost as a free one; notes kept 8 of 8 at the highest cost.',
          'Compact whole exchanges, keep the task and system prompt, and grade the final answer.',
        ],
      },
    ],
  },

  exercises: [
    {
      id: 'cc-none-predict',
      type: 'predict',
      difficulty: 'easy',
      title: 'Without compaction',
      task: 'With no compaction, at which model call does the investigation stop?',
      expected: 'The call number.',
      verify: async () => `Call ${(await run('none')).error.atCall}`,
      options: [
        { text: 'Call 18', correct: true, why: 'Its request was 8,540 tokens, over the 8,192 window.' },
        { text: 'Call 24', why: 'It never reaches the last step.' },
        { text: 'It does not stop', why: 'The tool results add up to more than the window.' },
      ],
      hints: ['The results total 10,189 tokens; the window is 8,192.'],
      solution: { explanation: 'Call 18: the request had 8,540 tokens and was rejected. Calls 1–17 had already cost 75,456 input tokens, all wasted.' },
    },
    {
      id: 'cc-removed',
      type: 'calculate',
      difficulty: 'easy',
      title: 'Tokens removed',
      task: 'The first template compaction took the context from 6,417 to 1,796 tokens. How many tokens did it remove?',
      expected: 'A whole number.',
      answer: 4621,
      tolerance: 0,
      verify: async () => {
        const e = (await run('summary-structured')).events[0];
        return e.before - e.after;
      },
      hints: ['Subtract.'],
      solution: { explanation: '6,417 − 1,796 = **4,621** tokens, saved on every one of the next calls until the next compaction.' },
    },
    {
      id: 'cc-drop-predict',
      type: 'predict',
      difficulty: 'medium',
      title: 'Dropping the oldest exchanges',
      task: 'The runner drops the oldest exchanges (tool call and result together) whenever the context passes 6,000 tokens. What happens to the investigation?',
      expected: 'The outcome.',
      verify: async () => {
        const r = await run('drop-oldest');
        return !r.finished && r.repeatedSteps > 20 ? 'It keeps redoing steps it can no longer see and never writes the report' : 'It finishes';
      },
      options: [
        { text: 'It keeps redoing steps it can no longer see and never writes the report', correct: true, why: 'With the record gone, the first steps look undone; 28 steps were redone in 40 calls.' },
        { text: 'It finishes with the recent facts only', why: 'It never reaches the end.' },
        { text: 'It fails with a window error', why: 'Dropping keeps it under the window.' },
      ],
      hints: ['How does the agent know which steps are done?'],
      solution: { explanation: 'The agent decides what to do next from what it can see. Dropping erased the evidence of progress, so it looped. Clearing results keeps the calls, which is why that strategy finished.' },
    },
    {
      id: 'cc-notes-cost',
      type: 'calculate',
      difficulty: 'medium',
      title: 'The price of notes',
      task: 'The template-summary run cost 96,175 tokens in all and the notes run 127,475. Both kept all 8 facts. How many more tokens did notes cost?',
      expected: 'A whole number.',
      answer: 31300,
      tolerance: 0,
      verify: async () => (await run('notes')).totalTokens - (await run('summary-structured')).totalTokens,
      hints: ['Subtract.'],
      solution: { explanation: '127,475 − 96,175 = **31,300** tokens: 8 extra calls, each re-reading the context. Notes buy facts that survive the run and later compactions, not a cheaper run.' },
    },
    {
      id: 'cc-template',
      type: 'design',
      difficulty: 'medium',
      title: 'What the template asks for',
      task: 'You are writing the summary template for a support agent that handles refunds over many turns. Which template keeps what the final reply needs?',
      expected: 'The best template.',
      options: [
        { text: 'Steps done; facts with order IDs, names, dates and amounts copied exactly; decisions and who approved; open items with deadlines', correct: true, why: 'It names the exact values and the record of progress.' },
        { text: 'A short paragraph on what the conversation was about', why: 'That is a free summary: the gist without the values.' },
        { text: 'The last three messages, word for word', why: 'That is keeping recent turns, not a summary.' },
      ],
      hints: ['What did the free summary lose?'],
      solution: { explanation: 'Ask for exactly what the end of the task needs, and say "copy exactly" for identifiers and amounts. Also keep the steps done, so the agent does not repeat them.' },
    },
    {
      id: 'cc-build-clear',
      type: 'build',
      difficulty: 'hard',
      title: 'Clear old tool results',
      task: 'Write `clearOldResults(messages, keep)` returning a new array in which every tool result except the last `keep` has its content replaced with `ai.investigation.cleared`. Keep every message (and every tool call); do not change the input array or its messages.',
      expected: 'Same length; only the last `keep` results keep their content; far fewer tokens; input untouched.',
      starter: `const messages = [{ role: 'system', content: ai.investigation.system }, { role: 'user', content: ai.investigation.task }];
ai.investigation.steps.slice(0, 10).forEach((s, i) => {
  messages.push({ role: 'assistant', content: '', tool_calls: [{ id: 'c' + i, name: s.tool, arguments: s.args }] });
  messages.push({ role: 'tool', tool_call_id: 'c' + i, name: s.tool, content: s.result });
});

function clearOldResults(messages, keep) {
  return messages;
}

console.log(ai.contextTokens(messages), '→', ai.contextTokens(clearOldResults(messages, 3)), 'tokens');
`,
      checkCode: `const before = ai.contextTokens(messages);
const out = clearOldResults(messages, 3);
const tools = out.filter((m) => m.role === 'tool');
ai.checkEqual('every message kept', out.length, messages.length);
ai.checkEqual('7 results cleared', tools.filter((m) => m.content === ai.investigation.cleared).length, 7);
ai.checkEqual('the last 3 untouched', tools.slice(-3).map((m) => m.content), messages.filter((m) => m.role === 'tool').slice(-3).map((m) => m.content));
ai.check('input not changed', messages.filter((m) => m.role === 'tool').every((m) => m.content !== ai.investigation.cleared), 'Copy the messages you change.');
ai.check('at least half the tokens gone', ai.contextTokens(out) * 2 < before, before + ' → ' + ai.contextTokens(out));
ai.checkEqual('keep 0 clears all', clearOldResults(messages, 0).filter((m) => m.content === ai.investigation.cleared).length, 10);`,
      hints: ['Find the indexes of the tool messages first.', 'Use map, and return { ...m, content: ai.investigation.cleared } for the ones to clear.'],
      solution: {
        code: `const messages = [{ role: 'system', content: ai.investigation.system }, { role: 'user', content: ai.investigation.task }];
ai.investigation.steps.slice(0, 10).forEach((s, i) => {
  messages.push({ role: 'assistant', content: '', tool_calls: [{ id: 'c' + i, name: s.tool, arguments: s.args }] });
  messages.push({ role: 'tool', tool_call_id: 'c' + i, name: s.tool, content: s.result });
});

function clearOldResults(messages, keep) {
  const toolIndexes = messages.map((m, i) => (m.role === 'tool' ? i : -1)).filter((i) => i >= 0);
  const clear = new Set(toolIndexes.slice(0, Math.max(0, toolIndexes.length - keep)));
  return messages.map((m, i) => (clear.has(i) ? { ...m, content: ai.investigation.cleared } : m));
}

console.log(ai.contextTokens(messages), '→', ai.contextTokens(clearOldResults(messages, 3)), 'tokens');
`,
        explanation: 'The calls stay, so the agent still knows each step was done and can call the tool again if it needs the result. Copying the changed messages keeps the full history available, for example to save in a checkpoint.',
      },
    },
    {
      id: 'cc-fix-drop',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'An invalid request after dropping',
      task: '`dropOldest(messages, n)` should drop the `n` oldest exchanges (an assistant tool call and its result) after the system message and task. It drops `n` messages instead, which can leave a tool result whose call is gone, and the model rejects the request. Fix it.',
      expected: 'Whole exchanges dropped; every tool result follows its call; the model accepts the request.',
      starter: `const messages = [{ role: 'system', content: ai.investigation.system }, { role: 'user', content: ai.investigation.task }];
ai.investigation.steps.slice(0, 5).forEach((s, i) => {
  messages.push({ role: 'assistant', content: '', tool_calls: [{ id: 'c' + i, name: s.tool, arguments: s.args }] });
  messages.push({ role: 'tool', tool_call_id: 'c' + i, name: s.tool, content: s.result });
});

function dropOldest(messages, n) {
  return [...messages.slice(0, 2), ...messages.slice(2 + n)];
}

const kept = dropOldest(messages, 3);
console.log(kept.map((m) => m.role + (m.tool_call_id ? ' ' + m.tool_call_id : '')));
try {
  const res = await ai.chat({ messages: kept, tools: ai.investigationTools() });
  console.log('accepted:', res.tool_calls?.[0]?.name ?? res.content);
} catch (e) {
  console.log('rejected:', e.message);
}
`,
      checkCode: `const out = dropOldest(messages, 3);
ai.checkEqual('task and system kept, 2 exchanges left', out.length, 6);
ai.checkEqual('the newest exchanges kept', out.filter((m) => m.role === 'tool').map((m) => m.tool_call_id), ['c3', 'c4']);
const issued = new Set();
let valid = true;
for (const m of out) {
  for (const c of m.tool_calls ?? []) issued.add(c.id);
  if (m.role === 'tool' && !issued.has(m.tool_call_id)) valid = false;
}
ai.check('every result follows its call', valid, 'A tool result is left without its call.');
let accepted = true;
try { await ai.chat({ messages: out, tools: ai.investigationTools() }); } catch (e) { accepted = e.message; }
ai.checkEqual('the model accepts the request', accepted, true);`,
      hints: ['After the first two messages, each exchange is two messages here.', 'In general, group each assistant message with the tool messages after it, then drop whole groups.'],
      solution: {
        code: `const messages = [{ role: 'system', content: ai.investigation.system }, { role: 'user', content: ai.investigation.task }];
ai.investigation.steps.slice(0, 5).forEach((s, i) => {
  messages.push({ role: 'assistant', content: '', tool_calls: [{ id: 'c' + i, name: s.tool, arguments: s.args }] });
  messages.push({ role: 'tool', tool_call_id: 'c' + i, name: s.tool, content: s.result });
});

function dropOldest(messages, n) {
  const groups = [];
  for (const m of messages.slice(2)) {
    if (m.role === 'tool' && groups.length) groups.at(-1).push(m);
    else groups.push([m]);
  }
  return [...messages.slice(0, 2), ...groups.slice(n).flat()];
}

const kept = dropOldest(messages, 3);
console.log(kept.map((m) => m.role + (m.tool_call_id ? ' ' + m.tool_call_id : '')));
try {
  const res = await ai.chat({ messages: kept, tools: ai.investigationTools() });
  console.log('accepted:', res.tool_calls?.[0]?.name ?? res.content);
} catch (e) {
  console.log('rejected:', e.message);
}
`,
        explanation: 'Group each assistant message with the tool results that answer it, and drop or summarize whole groups. One assistant message can call several tools, so counting pairs is not enough in general. (Dropping still loses the record of progress, as the lesson showed.)',
      },
    },
  ],

  quiz: [
    {
      question: 'Why do long agent runs need compaction?',
      options: [
        { text: 'Tool results pile up until the context no longer fits the window', correct: true, explain: '24 results came to 10,189 tokens against an 8,192 window.' },
        { text: 'Models forget old messages on their own', explain: 'Nothing is forgotten; the request just gets too big.' },
        { text: 'APIs limit the number of messages', explain: 'The limit is tokens.' },
      ],
    },
    {
      question: 'Why did dropping the oldest exchanges never finish?',
      options: [
        { text: 'The agent could no longer see which steps were done, so it redid them', correct: true, explain: '28 repeated steps in 40 calls.' },
        { text: 'The summaries were too long', explain: 'Dropping writes no summary.' },
        { text: 'It ran out of window', explain: 'Dropping kept it well under.' },
      ],
    },
    {
      question: 'The free and template summaries cost about the same. Why did only the template keep all 8 facts?',
      options: [
        { text: 'It asked for exact identifiers, names, amounts, decisions and deadlines', correct: true, explain: 'The free summary kept the gist: "several orders", "about ₹3,000".' },
        { text: 'It ran more summary calls', explain: 'Both ran 2.' },
        { text: 'It kept more recent messages', explain: 'Both kept the last 3 exchanges.' },
      ],
    },
    {
      question: 'What must compaction never do to the message list?',
      options: [
        { text: 'Leave a tool result without the assistant message that called it', correct: true, explain: 'The request is rejected as invalid.' },
        { text: 'Remove a tool result\u2019s content', explain: 'Clearing does that on purpose and is valid.' },
        { text: 'Add a summary message', explain: 'That is how summaries work.' },
      ],
    },
  ],

  checks: [
    {
      id: 'none',
      compute: async () => {
        const r = await run('none');
        return [r.finished, r.error.code, r.error.atCall, r.usage.calls, r.usage.input_tokens, r.totalTokens, Math.max(...r.perCall), Number(r.error.message.match(/has (\d+)/)[1])];
      },
      expected: [false, 'context_length_exceeded', 18, 17, 75456, 75763, 8108, 8540],
    },
    {
      id: 'task-size',
      compute: async () => {
        const { countTokens } = await setup();
        return [INVESTIGATION_STEPS.length, INVESTIGATION_STEPS.reduce((s, x) => s + countTokens(x.result), 0), KEY_FACTS.length, (await setup()).llm.contextWindow ?? 8192];
      },
      expected: [24, 10189, 8, 8192],
    },
    {
      id: 'table',
      compute: async () => {
        const out = [];
        for (const s of ['drop-oldest', 'clear-results', 'summary-free', 'summary-structured', 'notes']) {
          const r = await run(s);
          out.push([s, r.finished, r.kept, r.usage.calls, r.compactCost.calls, r.totalTokens, r.repeatedSteps, r.notes]);
        }
        return out;
      },
      expected: [
        ['drop-oldest', false, 0, 40, 0, 156159, 28, 0],
        ['clear-results', true, 3, 25, 0, 93763, 0, 0],
        ['summary-free', true, 3, 25, 2, 95451, 0, 0],
        ['summary-structured', true, 8, 25, 2, 96175, 0, 0],
        ['notes', true, 8, 33, 0, 127475, 0, 8],
      ],
    },
    {
      id: 'kept-facts',
      compute: async () => [factIds(await run('clear-results')), factIds(await run('summary-free'))],
      expected: [['F1', 'F7', 'F8'], ['F2', 'F4', 'F8']],
    },
    {
      id: 'structured-event',
      compute: async () => {
        const r = await run('summary-structured');
        const e = r.events[0];
        return [e.atCall, e.before, e.after, e.removed, e.cost.input_tokens, e.cost.output_tokens, r.compactCost.input_tokens, r.compactCost.output_tokens];
      },
      expected: [13, 6417, 1796, 9, 4600, 94, 9240, 289],
    },
    {
      id: 'free-blur',
      compute: async () => {
        const r = await run('summary-free');
        return [r.report.includes('Several City 3 orders'), r.report.includes('about ₹3,000'), r.report.includes('AC-30988')];
      },
      expected: [true, true, false],
    },
    {
      id: 'clear-unknown',
      compute: async () => (await run('clear-results')).report.split('\n').filter((l) => l.endsWith('unknown.')).length,
      expected: 5,
    },
  ],
};
