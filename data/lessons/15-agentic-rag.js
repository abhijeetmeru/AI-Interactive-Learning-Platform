// Lesson #79 — Agentic RAG.

import { createMockLLM } from '../../engine/mock-llm/index.js';
import { loadRealTokenizer } from '../../engine/tokenizer/real.js';
import { compareAgentic, runAgent, runPipeline } from '../../engine/advanced-rag/agentic.js';

let model = null;
async function setup() {
  if (!model) {
    const tk = await loadRealTokenizer();
    model = createMockLLM({ countTokens: tk.count, encode: tk.encode, decode: tk.decode });
  }
  return model;
}
let cmp = null;
const compare = async () => (cmp ??= compareAgentic({ llm: await setup() }));
const rowOf = async (id) => (await compare()).rows.find((r) => r.id === id);

export default {
  id: 'agentic-rag',
  topic: 79,
  title: 'Agentic RAG',
  track: 'rag',
  level: 'advanced',
  module: 15,
  minutes: 30,
  summary: 'In agentic RAG, retrieval is a tool the model decides how to use: whether to search at all, which collection to search, how to split a question, whether the results answer it, how to rewrite the query, and when to give up. On seven staff questions a fixed search-once pipeline answered 3 correctly; the agent answered all 7, using more than twice the model calls and almost four times the tokens. A search budget keeps an agent that never gives up from looping.',
  objectives: [
    'Contrast a fixed retrieve-then-answer pipeline with an agent that calls search tools in a loop.',
    'Recognise the question types where agentic retrieval helps: no search needed, routing, multi-hop, several parts, poor first results, unanswerable.',
    'Measure what agentic retrieval costs in calls, tokens and time.',
    'Bound an agent with a search budget and a turn limit, and make it say when it cannot find an answer.',
  ],
  prerequisites: ['tool-calling', 'agent-loop', 'query-rewriting'],
  related: ['graphrag', 'langgraph', 'react-pattern', 'stop-conditions', 'planning', 'context-engineering', 'recall-at-k'],
  keyTerms: [
    { term: 'agentic RAG', definition: 'Retrieval where the model calls search tools in a loop and decides what, where and whether to search, instead of a fixed retrieve-then-answer pipeline.' },
    { term: 'routing', definition: 'Choosing which collection or tool to search for a question (for example the help centre or the internal launch documents).' },
    { term: 'query decomposition', definition: 'Splitting a question with several parts into separate searches, one per part.' },
    { term: 'multi-hop question', definition: 'A question whose second search needs something the first search found, such as a supplier\u2019s name.' },
    { term: 'sufficiency check', definition: 'The agent\u2019s judgement of whether what it retrieved actually answers the question, before it answers or searches again.' },
    { term: 'search budget', definition: 'A limit on how many searches (or model calls) one question may use, after which the agent must answer with what it has.' },
  ],

  sections: {
    easyExample: [
      { type: 'p', text: 'The agent decides whether to search, what to search for, and searches again if the first results are poor.' },
      { type: 'p', text: 'A good librarian does not hand you the first three books whose titles match your words. They ask themselves which shelf to try, look something up, notice it only answers half your question, look up the other half, and tell you plainly when the library has nothing on it.' },
    ],
    whatIsIt: [
      {
        type: 'flow',
        steps: [
          { label: 'Question', detail: 'and two search tools' },
          { label: 'Model decides', detail: 'answer, or search where?' },
          { label: 'Search', detail: 'help centre or launch docs' },
          { label: 'Check', detail: 'does this answer it?' },
          { label: 'Loop or answer', detail: 'rewrite, next part, or stop' },
        ],
      },
      { type: 'p', text: 'A fixed RAG pipeline always runs the same steps: search with the user\u2019s words, take the top k, answer. In [[agentic RAG]] retrieval is a tool in an agent loop ([The Agent Loop](#/lesson/agent-loop)). The model picks the collection ([[routing]]), splits questions ([[query decomposition]]), uses one result to build the next search ([[multi-hop question|multi-hop]]), judges whether the results answer the question ([[sufficiency check]]), rewrites and retries, and stops on an answer, a "not found", or a [[search budget]].' },
      { type: 'p', text: 'Acme\u2019s staff assistant has two search tools: `search_help_center` (the 14 customer passages) and `search_launch_docs` (the 12 internal documents about the 2027 launches from [GraphRAG](#/lesson/graphrag)). The pipeline searches both collections together once; the agent chooses. Seven questions cover the cases where the choice matters.' },
      { type: 'label', kind: 'simulated' },
      { type: 'p', text: 'The agent is a Mock LLM scenario that follows a scripted plan for each question (which collection, how to split, how to rewrite, and a regular expression that pulls a name from the first result for a two-step question), and a stated usefulness rule: a result counts when a sentence shares two word stems with what it needs, including a key word. Both methods answer by quoting the best sentence. Keyword search (BM25), the loop, the budget and token counts are real; times are simulated latencies plus 150 ms per search.' },
    ],
    whyNeeded: [
      {
        type: 'list',
        items: [
          '**Not every message needs a search.** "Thanks!" sent through a pipeline still costs a search and an answer built from irrelevant passages.',
          '**The right collection.** Mixing collections lets words like "motor" pull in launch documents for a warranty question.',
          '**Questions that need two searches in a row.** The second search needs a name only the first one finds.',
          '**Results that do not answer.** A pipeline answers from whatever came back; an agent can notice, rewrite or say it does not know.',
        ],
      },
    ],
    predict: [
      {
        type: 'predict',
        question: '"Has the company that supplies the Trail 500 Gen 2\u2019s brakes had delivery problems?" The fixed pipeline searches once with these words. Does it find the note about port congestion delaying the brake supplier\u2019s rotors?',
        checkId: 'brakes',
        options: [
          { text: 'No: it retrieves the marketing calendar, the bill of materials and a status note', correct: true, explain: 'The congestion note never says "Trail 500 Gen 2"; it says "Nilgiri Brakes". The agent found the name first, then searched for "Nilgiri Brakes deliveries".' },
          { text: 'Yes: "brakes" and "delivery" are in the note', explain: 'The note says "Brakes" and "deliveries"; the Trail 500 Gen 2 documents matched more words.' },
          { text: 'It answers that there were no problems', explain: 'It quotes the wrong document; it does not say there were none.' },
        ],
      },
    ],
    underTheHood: [
      { type: 'p', text: '**1. The loop.** Each turn, the model sees the question, the two search tools and everything found so far, and returns either tool calls or an answer. The runner executes the searches, appends the results and calls the model again. Two limits stop it: a turn limit of 10 model calls, and a budget of 4 searches, after which the tools are taken away so the model must answer.' },
      { type: 'p', text: '**2. Seven questions, both ways.**' },
      {
        type: 'table',
        caption: 'Pipeline: one search over both collections, top 3, one answer. Agent: as planned.',
        head: ['Question type', 'Pipeline', 'Agent'],
        rows: [
          ['Simple ("How long does the Trail 500 take to charge?")', '✓', '✓ (2 calls)'],
          ['No search needed ("Thanks, that\u2019s all for now!")', '✗ searched anyway', '✓ (1 call, no search)'],
          ['Routing ("Why was the Trail 500 Gen 2 launch delayed?")', '✓', '✓ (2 calls)'],
          ['Multi-hop (the brake supplier\u2019s deliveries)', '✗', '✓ (3 calls, 2 searches)'],
          ['Two parts (City 3 Cargo delay + City 3 range in Eco)', '✓', '✓ (3 calls, 2 searches)'],
          ['Typos ("hw long is the wrranty on the batery n motor")', '✗', '✓ (2 calls)'],
          ['Not answerable ("What colours will the Kids 16 come in?")', '✗ quoted an unrelated sentence', '✓ said it couldn\u2019t find it (3 calls, 2 searches)'],
        ],
      },
      { type: 'p', text: 'The pipeline did fine on three: one search with the user\u2019s words brought the right passages for the simple question, the routing question and even the two-part one. Its four failures each have a different cause. It searched for "Thanks". On the multi-hop question it retrieved the marketing calendar, the Trail 500 Gen 2 bill of materials and a status note, never the congestion note. With typos, the mixed index returned the shipping FAQ and two launch documents (both mention motors); the agent searched only the help centre and found the warranty page. On the colours question it quoted "The Kids 16 uses a steel frame…" because that sentence shares "Kids" and "16" with the question; it has no step that asks whether the sentence answers it. The agent\u2019s check requires the key word ("colour"), searched once more with a rewritten query, and declined.' },
      {
        type: 'worked',
        title: 'What the agent cost',
        checkId: 'totals',
        steps: [
          { text: 'Correct answers', value: 'pipeline 3 of 7, agent 7 of 7' },
          { text: 'Model calls', value: '7 vs 16' },
          { text: 'Searches', value: '7 vs 9' },
          { text: 'Tokens', value: '2,125 vs 8,097 (about 3.8 times)' },
          { text: 'Time (simulated)', value: '8.6 s vs 18.7 s' },
        ],
        result: 'Every agent turn resends the question, the tool definitions and all results so far, so tokens grow faster than calls.',
      },
      { type: 'p', text: '**3. Multi-hop, step by step.** First search (launch docs): "Trail 500 Gen 2 brakes supplier" → the bill of materials says "supplied by Nilgiri Brakes". The plan pulls the name out and searches "Nilgiri Brakes deliveries" → the logistics note: "port congestion added two weeks to their deliveries". A real model does the same by reading the first result; what it cannot do is search for a name it has not seen yet, which is exactly the pipeline\u2019s position.' },
      { type: 'p', text: '**4. An agent that never gives up.** Allow unlimited rewrites and remove the search budget, and the colours question loops: 10 searches, 10 model calls and 15,730 input tokens, stopped by the turn limit with no answer at all. With a 4-search budget the same agent makes 5 calls and answers "I couldn\u2019t find…". Stop conditions are not optional for agents ([Stop Conditions](#/lesson/stop-conditions)).' },
      { type: 'p', text: '**5. Agentic or graph-based?** Module 14\u2019s corrective RAG ([LangGraph](#/lesson/langgraph)) is a fixed graph with one decision (grade, then rewrite or answer). An agent makes every decision itself, which is more flexible and harder to predict. Many systems mix them: a router sends lookups to a plain pipeline and hard questions to an agent, or to [GraphRAG](#/lesson/graphrag) for questions about the whole collection.' },
      {
        type: 'callout',
        kind: 'reality',
        title: 'In reality',
        text: 'A real model decides from the question and results rather than from a script, so it can find paths the script never wrote, and also over-search, pick the wrong collection, stop too early or loop. Measure it on a labelled set of questions of each type, track searches and tokens per question, and set budgets from what you see. Thinking time matters too: each extra model call adds a full round trip before the user sees anything.',
      },
    ],
    visual: [
      { type: 'p', text: 'Pick a question and compare the pipeline with the agent turn by turn. Then allow unlimited rewrites and remove the budget on the colours question.' },
      { type: 'viz', id: 'agentic-rag' },
    ],
    code: [
      { type: 'p', text: 'The playground has `ai.agentic` (questions with plans, the two tools), `ai.searchCollection(which, query, k)`, `ai.routeQuestion`, `ai.isSmallTalk`, `ai.usefulSentence(need, results, key)`, `ai.runRagPipeline({ questionId })`, `ai.runRagAgent({ questionId, maxSearches, rewrites, maxTurns })` and `ai.compareAgentic()`.' },
      {
        type: 'playground',
        examples: [
          {
            id: 'ar-compare',
            title: 'Pipeline vs agent',
            description: 'All seven questions both ways (23 model calls).',
            code: `const r = ai.compareAgentic();
for (const q of r.rows) console.log(q.id.padEnd(11), 'pipeline', q.pipeline.correct ? '✓' : '✗', '| agent', q.agent.correct ? '✓' : '✗', q.agent.queries.join(' → '));
console.log(r.totals);
`,
          },
          {
            id: 'ar-hops',
            title: 'Two searches in a row',
            description: 'The multi-hop question with the agent (3 model calls).',
            code: `const r = ai.runRagAgent({ questionId: 'a-brakes' });
for (const t of r.turns) console.log(t.kind, t.thought ?? '', t.query ?? '', t.results ? t.results.map((x) => x.id) : t.text);
`,
          },
          {
            id: 'ar-budget',
            title: 'With and without a budget',
            description: 'The unanswerable question, unlimited rewrites (15 model calls).',
            code: `const loop = ai.runRagAgent({ questionId: 'a-colours', rewrites: Infinity, maxSearches: Infinity });
console.log('no budget:', loop.stopReason, loop.usage);
const capped = ai.runRagAgent({ questionId: 'a-colours', rewrites: Infinity, maxSearches: 4 });
console.log('budget 4:', capped.stopReason, capped.usage, capped.answer);
`,
          },
        ],
      },
    ],
    tradeoffs: [
      {
        type: 'table',
        head: ['', 'Fixed pipeline', 'Agentic RAG'],
        rows: [
          ['Calls per question', 'Always 1 (plus 1 search)', '1 to many'],
          ['Predictability', 'Same steps every time', 'Depends on the model\u2019s choices'],
          ['Hard questions', 'Misses multi-hop, wrong collection, unanswerable', 'Can handle them'],
          ['Easy questions', 'Cheapest', 'Pays for decisions it did not need'],
          ['Failure modes', 'Answers from irrelevant passages', 'Loops, over-searches, stops early'],
        ],
      },
      { type: 'p', text: 'Start with a pipeline, measure which questions it fails, and add agentic steps for those: a router, a sufficiency check, decomposition. Give the agent a budget and make "I couldn\u2019t find it" a valid answer.' },
    ],
    mistakes: [
      {
        type: 'list',
        items: [
          '**No search budget or turn limit.** One unanswerable question can burn ten calls and still return nothing.',
          '**No sufficiency check.** An agent that never asks "does this answer it?" behaves like the pipeline, with extra cost.',
          '**Merging every collection into one index.** Shared words pull in the wrong documents; route instead.',
          '**Agentic for everything.** Simple lookups get slower and more expensive for no gain.',
          '**Only measuring the final answer.** Count searches, calls and tokens per question type too ([Trajectory Evals](#/lesson/trajectory-evals) goes further).',
        ],
      },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      {
        type: 'list',
        items: [
          'Agentic RAG makes retrieval a tool: whether, where, how often and when to stop are the model\u2019s decisions.',
          'On seven staff questions: pipeline 3 of 7, agent 7 of 7, at 16 vs 7 calls and 8,097 vs 2,125 tokens.',
          'Its wins came from skipping needless searches, routing, two searches in a row, and declining when nothing answered.',
          'Without a budget, an agent that never gives up looped 10 calls and returned nothing; with 4 searches it answered in 5 calls.',
        ],
      },
    ],
  },

  exercises: [
    {
      id: 'ar-thanks',
      type: 'predict',
      difficulty: 'easy',
      title: '"Thanks!"',
      task: 'A staff member writes "Thanks, that\u2019s all for now!". How many searches do the pipeline and the agent make?',
      expected: 'Searches for each.',
      verify: async () => {
        const r = await rowOf('a-thanks');
        return `Pipeline ${r.pipeline.usage.searches}, agent ${r.agent.usage.searches}`;
      },
      options: [
        { text: 'Pipeline 1, agent 0', correct: true, why: 'The pipeline always searches; the agent answers small talk directly.' },
        { text: 'Pipeline 0, agent 0', why: 'A pipeline has no step that decides not to search.' },
        { text: 'Pipeline 1, agent 1', why: 'The agent recognises there is nothing to look up.' },
      ],
      hints: ['Which of the two can decide not to search?'],
      solution: { explanation: 'The pipeline spends a search and builds an answer from irrelevant passages; the agent replies in one call.' },
    },
    {
      id: 'ar-token-ratio',
      type: 'calculate',
      difficulty: 'easy',
      title: 'How many times the tokens?',
      task: 'Over the seven questions the agent used 8,097 tokens and the pipeline 2,125. How many times more is that (one decimal)?',
      expected: 'A ratio.',
      answer: 3.8,
      tolerance: 0.05,
      verify: async () => {
        const t = (await compare()).totals;
        return Math.round((t.agent.tokens / t.pipeline.tokens) * 10) / 10;
      },
      hints: ['8,097 ÷ 2,125.'],
      solution: { explanation: '8,097 ÷ 2,125 ≈ **3.8**, for 4 more correct answers.' },
    },
    {
      id: 'ar-second-query',
      type: 'predict',
      difficulty: 'medium',
      title: 'The second search',
      task: 'For the multi-hop brakes question the agent\u2019s first search finds the bill of materials. What does it search for next?',
      expected: 'The second query.',
      verify: async () => (await rowOf('a-brakes')).agent.searches[1].query,
      options: [
        { text: 'Nilgiri Brakes deliveries', correct: true, why: 'The name comes from the first result: "supplied by Nilgiri Brakes".' },
        { text: 'Trail 500 Gen 2 delivery problems', why: 'That repeats the question\u2019s words, which led the pipeline to the wrong documents.' },
        { text: 'brake rotors port congestion', why: 'The agent does not know about rotors or congestion until it finds the note.' },
      ],
      hints: ['What did the first result name?'],
      solution: { explanation: 'A multi-hop question needs the first answer to build the second query. A single search with the user\u2019s words cannot do that.' },
    },
    {
      id: 'ar-turn-limit',
      type: 'calculate',
      difficulty: 'medium',
      title: 'Calls before the runner gives up',
      task: 'With unlimited rewrites and no search budget, how many model calls does the agent make on "What colours will the Kids 16 come in?" before the 10-turn limit stops it?',
      expected: 'A whole number.',
      answer: 10,
      tolerance: 0,
      verify: async () => runAgent({ llm: await setup(), questionId: 'a-colours', rewrites: Infinity, maxSearches: Infinity }).usage.calls,
      hints: ['Each turn is one call; every turn searches again.'],
      solution: { explanation: '**10** calls, 10 searches, no answer. With a 4-search budget the same agent stops after 5 calls and says it couldn\u2019t find it.' },
    },
    {
      id: 'ar-design-check',
      type: 'design',
      difficulty: 'medium',
      title: 'The cheapest fix for the colours question',
      task: 'Your pipeline answers unanswerable questions with unrelated sentences. You don\u2019t want a full agent. What single step fixes most of it?',
      expected: 'One step.',
      options: [
        { text: 'A sufficiency check before answering: if the passages do not contain the key word, say it could not be found', correct: true, why: 'That is the agent\u2019s check without the loop; corrective RAG adds the same grading step to a pipeline.' },
        { text: 'Retrieve 10 passages instead of 3', why: 'More passages give the answerer more unrelated sentences to quote.' },
        { text: 'A longer system prompt', why: 'The pipeline\u2019s answerer has no step that checks relevance; instructions alone do not add one reliably.' },
      ],
      hints: ['What does the agent do that the pipeline does not, before answering?'],
      solution: { explanation: 'Add the sufficiency check. You can add routing and decomposition the same way, one step at a time, instead of jumping to a free-running agent.' },
    },
    {
      id: 'ar-fix-budget',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'Searching until something turns up',
      task: '`findAnswer(need, key, queries, maxSearches)` tries the queries in turn on the launch documents and returns the first useful sentence. It ignores `maxSearches`, so an unanswerable question makes 100 searches. Fix it to stop after `maxSearches` searches and return `{ answer: null, log }`.',
      expected: 'Colours: no answer after 4 searches. The delay question: answered in 1 search.',
      starter: `function findAnswer(need, key, queries, maxSearches) {
  const log = [];
  for (let i = 0; i < 100; i++) {
    const q = queries[i % queries.length];
    log.push(q);
    const hit = ai.usefulSentence(need, ai.searchCollection('launch', q), key);
    if (hit) return { answer: hit.sentence, log };
  }
  return { answer: null, log };
}

console.log(findAnswer('What colours will the Kids 16 come in?', 'colou', ['Kids 16 colours', 'Kids 16 colour options paint'], 4));
`,
      checkCode: `const none = findAnswer('What colours will the Kids 16 come in?', 'colou', ['Kids 16 colours', 'Kids 16 colour options paint'], 4);
ai.checkEqual('no answer for colours', none.answer, null);
ai.checkEqual('stops after 4 searches', none.log.length, 4);
const found = findAnswer('Why was the Trail 500 Gen 2 launch delayed?', 'delay', ['Trail 500 Gen 2 launch delayed'], 4);
ai.checkEqual('the delay is found in 1 search', found.log.length, 1);
ai.check('the answer mentions the delay', /delayed/.test(found.answer ?? ''), found.answer);`,
      hints: ['The loop bound is the bug.', 'Loop while `i < maxSearches`.'],
      solution: {
        code: `function findAnswer(need, key, queries, maxSearches) {
  const log = [];
  for (let i = 0; i < maxSearches; i++) {
    const q = queries[i % queries.length];
    log.push(q);
    const hit = ai.usefulSentence(need, ai.searchCollection('launch', q), key);
    if (hit) return { answer: hit.sentence, log };
  }
  return { answer: null, log };
}

console.log(findAnswer('What colours will the Kids 16 come in?', 'colou', ['Kids 16 colours', 'Kids 16 colour options paint'], 4));
`,
        explanation: 'The budget is the stop condition, and `null` (said to the user as "I couldn\u2019t find it") is a real outcome. Repeating the same rewrites cannot help once they have failed, so a small budget loses nothing.',
      },
    },
    {
      id: 'ar-build-router',
      type: 'build',
      difficulty: 'hard',
      title: 'A router',
      task: 'Write `route(question)` returning "none" for small talk (use `ai.isSmallTalk`), "launch" when the question mentions the 2027 launches (Gen 2, Cargo, Kids 16, launch, supplier, batch, inspection) and "help" otherwise. Check it on the course\u2019s questions.',
      expected: 'thanks → none; Gen 2 and Kids 16 questions → launch; charging and typo questions → help.',
      starter: `function route(question) {
  return 'help';
}

for (const q of ai.agentic.questions) console.log(q.id, route(q.question));
`,
      checkCode: `const by = Object.fromEntries(ai.agentic.questions.map((q) => [q.id, route(q.question)]));
ai.checkEqual('small talk', by['a-thanks'], 'none');
ai.checkEqual('launch questions', [by['a-why'], by['a-brakes'], by['a-colours']], ['launch', 'launch', 'launch']);
ai.checkEqual('help-centre questions', [by['a-charge'], by['a-typo']], ['help', 'help']);
const r = ai.searchCollection(route('Why was the Trail 500 Gen 2 launch delayed?'), 'Trail 500 Gen 2 launch delayed');
ai.checkEqual('routed search finds the status note', r[0].id, 'd04');`,
      hints: ['Check small talk first.', '/gen 2|cargo|kids 16|launch|supplier|batch|inspection/i'],
      solution: {
        code: `function route(question) {
  if (ai.isSmallTalk(question)) return 'none';
  return /gen 2|cargo|kids 16|launch|supplier|batch|inspection/i.test(question) ? 'launch' : 'help';
}

for (const q of ai.agentic.questions) console.log(q.id, route(q.question));
`,
        explanation: 'A keyword router is cheap and predictable, and fails on questions that use other words. A model makes the same decision with more understanding and occasional mistakes; either way, test it on labelled questions. The two-part question needs both collections, which a single label cannot express: that is what decomposition is for.',
      },
    },
  ],

  quiz: [
    {
      question: 'What makes RAG "agentic"?',
      options: [
        { text: 'The model calls search tools in a loop and decides whether, where and how often to search', correct: true, explain: 'Retrieval becomes a tool the model uses.' },
        { text: 'It uses a vector database', explain: 'Both kinds can.' },
        { text: 'It retrieves more passages', explain: 'Retrieving more is a setting, not agency.' },
      ],
    },
    {
      question: 'Why can no single search answer the multi-hop brakes question?',
      options: [
        { text: 'The document that answers it names the supplier, not the bike, and the supplier\u2019s name is only known after a first search', correct: true, explain: 'The second query is built from the first result.' },
        { text: 'The answer is in an image', explain: 'All documents are text.' },
        { text: 'The question is too long', explain: 'Length is not the problem.' },
      ],
    },
    {
      question: 'What did the agent cost compared with the pipeline on the seven questions?',
      options: [
        { text: '16 vs 7 model calls and about 3.8 times the tokens', correct: true, explain: '8,097 vs 2,125 tokens; it answered 4 more questions correctly.' },
        { text: 'The same', explain: 'Every decision is a model call.' },
        { text: 'Fewer tokens, because it searched less', explain: 'It searched 9 times against 7, and each turn resends the history.' },
      ],
    },
    {
      question: 'What stopped the agent that never gave up?',
      options: [
        { text: 'The runner\u2019s turn limit (10 calls), with no answer', correct: true, explain: 'A search budget of 4 would have made it answer after 5 calls.' },
        { text: 'The model decided to stop', explain: 'Allowed unlimited rewrites, it never did.' },
        { text: 'The search found the colours', explain: 'No document mentions colours.' },
      ],
    },
  ],

  checks: [
    {
      id: 'brakes',
      compute: async () => {
        const r = await rowOf('a-brakes');
        return [r.pipeline.searches[0].results.map((x) => x.id), r.pipeline.grade.correct, r.agent.searches.map((s) => s.query), r.agent.grade.correct, r.agent.usage.calls];
      },
      expected: [['d12', 'd02', 'd04'], false, ['Trail 500 Gen 2 brakes supplier', 'Nilgiri Brakes deliveries'], true, 3],
    },
    {
      id: 'totals',
      compute: async () => {
        const t = (await compare()).totals;
        return [t.pipeline.correct, t.agent.correct, t.pipeline.calls, t.agent.calls, t.pipeline.searches, t.agent.searches, t.pipeline.tokens, t.agent.tokens, Math.round((t.agent.tokens / t.pipeline.tokens) * 10) / 10, Math.round(t.pipeline.ms / 100) / 10, Math.round(t.agent.ms / 100) / 10];
      },
      expected: [3, 7, 7, 16, 7, 9, 2125, 8097, 3.8, 8.6, 18.7],
    },
    {
      id: 'table',
      compute: async () => {
        const rows = (await compare()).rows;
        return rows.map((r) => [r.id, r.pipeline.grade.correct, r.agent.grade.correct, r.agent.usage.calls, r.agent.usage.searches]);
      },
      expected: [
        ['a-charge', true, true, 2, 1],
        ['a-thanks', false, true, 1, 0],
        ['a-why', true, true, 2, 1],
        ['a-brakes', false, true, 3, 2],
        ['a-two-part', true, true, 3, 2],
        ['a-typo', false, true, 2, 1],
        ['a-colours', false, true, 3, 2],
      ],
    },
    {
      id: 'failures',
      compute: async () => {
        const llm = await setup();
        return [runPipeline({ llm, questionId: 'a-typo' }).searches[0].results.map((x) => x.id), runPipeline({ llm, questionId: 'a-colours' }).answer.startsWith('The Kids 16 uses a steel frame'), (await rowOf('a-typo')).agent.searches[0].results.some((x) => x.id === 'trail-warranty')];
      },
      expected: [['faq-shipping', 'd07', 'd08'], true, true],
    },
    {
      id: 'loop',
      compute: async () => {
        const llm = await setup();
        const a = runAgent({ llm, questionId: 'a-colours', rewrites: Infinity, maxSearches: Infinity });
        const b = runAgent({ llm, questionId: 'a-colours', rewrites: Infinity, maxSearches: 4 });
        return [a.stopReason, a.usage.calls, a.usage.searches, a.usage.input_tokens, b.usage.calls, b.usage.searches, b.grade.correct];
      },
      expected: ['max turns', 10, 10, 15730, 5, 4, true],
    },
  ],
};
