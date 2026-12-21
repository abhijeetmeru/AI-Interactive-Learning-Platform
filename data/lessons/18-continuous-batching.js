// Lesson #104 — Continuous Batching.

import { smallBatchRun, batchingComparison, chunkingComparison, budgetSweep, traceBatching } from '../../engine/serving/experiments.js';
import { SMALL_BATCH } from '../../data/serving/workload.js';

const r0 = (x) => Math.round(x);
const r1 = (x) => Math.round(x * 10) / 10;
const small = (policy, chunkedPrefill = true) => smallBatchRun({ policy, chunkedPrefill });
const mean = (xs) => xs.reduce((s, x) => s + x, 0) / xs.length;

export default {
  id: 'continuous-batching',
  topic: 104,
  title: 'Continuous Batching',
  track: 'system-design',
  level: 'advanced',
  module: 18,
  minutes: 30,
  summary: 'Static batching runs a group of requests together until the longest one finishes, so short answers hold their seats and new requests wait outside. Continuous batching (iteration-level scheduling, introduced by Orca) re-forms the batch at every step: finished requests leave, waiting ones join. This lesson steps through both with seven requests, measures them on Acme traffic, and adds chunked prefill, which splits long prompts so they do not freeze the streams already running.',
  objectives: [
    'Explain why request-level (static) batching wastes the GPU and delays new requests, and how iteration-level scheduling fixes it.',
    'Trace a continuous-batching scheduler step by step: decodes first, then admissions within slot and token budgets.',
    'Explain what chunked prefill does to time to first token and to the gaps between tokens.',
  ],
  prerequisites: ['throughput-vs-latency', 'kv-cache'],
  related: ['vllm', 'paged-attention', 'time-to-first-token', 'batch-inference'],
  keyTerms: [
    { term: 'static batching', definition: 'Request-level scheduling: a batch is formed, run until every request in it has finished, then the next batch starts.' },
    { term: 'continuous batching', definition: 'Iteration-level scheduling: the batch is re-formed at every model step, so requests join and leave individually.' },
    { term: 'padding', definition: 'Wasted work: positions computed only to keep a batch\u2019s shape, such as short prompts padded to the longest, or finished requests that still take a row.' },
    { term: 'chunked prefill', definition: 'Splitting a long prompt into chunks processed over several steps, alongside running decodes, so one step never grows too long.' },
    { term: 'token budget', definition: 'The most tokens one engine step may process (vLLM: --max-num-batched-tokens).' },
  ],
  checked: [
    { subject: 'Orca: iteration-level scheduling and selective batching (Yu et al., OSDI \u201922)', version: 'OSDI 2022, pp. 521–538', date: '2026-12-21', source: 'usenix.org/conference/osdi22/presentation/yu (stored copy)' },
    { subject: 'SARATHI: chunked prefills (Agrawal et al., arXiv 2308.16369 v1)', version: 'v1, 31 Aug 2023', date: '2026-12-21', source: 'arxiv.org/pdf/2308.16369 (stored copy)' },
    { subject: 'vLLM chunked prefill and scheduling policy', version: 'vLLM 0.35.0', date: '2026-12-21', source: 'github.com/vllm-project/vllm, v0.35.0: docs/configuration/optimization.md, vllm/config/scheduler.py' },
  ],

  sections: {
    easyExample: [
      { type: 'p', text: 'A restaurant that seats a new guest the moment any seat frees up, instead of waiting for the whole table to leave.' },
      { type: 'p', text: 'If a table of four must all finish before anyone new sits down, the guest who only wanted coffee keeps a chair warm for the one eating three courses, and the queue at the door grows.' },
    ],
    whatIsIt: [
      { type: 'p', text: 'With [[static batching]], the server takes up to N waiting requests, processes their prompts together ([[padding]] each to the longest), and decodes until the longest answer is done. A request that finished early keeps its row, and a request that arrived a moment later waits for the whole batch. The Orca paper describes both problems: finished requests "cannot return to the client", and new ones "have to wait until the current batch completely finishes".' },
      { type: 'p', text: 'With [[continuous batching]], the scheduler runs once per model step. Orca called it iteration-level scheduling; vLLM\u2019s engine loop works this way:' },
      { type: 'list', ordered: true, items: [
        'Every running request that is decoding gets one token of the step.',
        'Running requests still in their prompt get a chunk of it, within the step\u2019s [[token budget]].',
        'Waiting requests are admitted, first come first served, while there is a free slot, budget and KV-cache memory.',
        'After the step, finished requests leave at once and free their slot and memory.',
      ] },
      { type: 'p', text: 'One step can therefore mix prompt work and decoding for different requests. That needs care because prompts and decodes have different shapes; Orca\u2019s answer, "selective batching", batches the operations that can be flattened over all tokens (the linear layers) and runs attention per request.' },
    ],
    whyNeeded: [
      { type: 'list', items: [
        '**New requests start at once.** No waiting for someone else\u2019s long answer to finish.',
        '**No wasted rows.** Finished requests leave; the GPU works only on real tokens.',
        '**Throughput and latency together.** The Orca paper reports 36.9× the throughput of NVIDIA FasterTransformer at the same latency on GPT-3 175B. Every major serving engine now schedules this way.',
      ] },
    ],
    predict: [
      { type: 'predict', question: 'Seven requests (A–D at time 0, E, F and G a few milliseconds later), at most 4 running at once. Static batching takes 20 steps and 70.0 ms. How long does continuous batching take for the same work?', checkId: 'small', options: [
        { text: '14 steps and 48.7 ms', correct: true, explain: 'E starts in step 4, when B finishes, instead of waiting for A until step 13.' },
        { text: 'The same: the same tokens are computed', explain: 'Static batching also computes padding and runs fewer real rows per step.' },
        { text: 'Longer, because the batch changes every step', explain: 'Re-forming the batch is cheap compared with the idle rows it removes.' },
      ] },
    ],
    underTheHood: [
      { type: 'p', text: '**1. Seven requests, step by step** (the module\u2019s simulator: Llama 3.2 1B on the illustrative 24 GB GPU; at most 4 running; a 64-token budget per step for continuous batching):' },
      { type: 'label', kind: 'simulated' },
      { type: 'table', caption: 'Prompt and answer lengths in tokens.', head: ['Request', 'Arrives', 'Prompt', 'Answer'], rows: SMALL_BATCH.map((q) => [q.id, `${q.arrival} ms`, String(q.promptTokens), String(q.outputTokens)]) },
      { type: 'table', caption: 'The same requests under each policy.', head: ['Policy', 'Steps', 'All done at', 'Padding tokens', 'Mean time to first token', 'Mean end-to-end'], rows: [
        ['Static', '20', '70.0 ms', '151', '17.5 ms', '34.4 ms'],
        ['Continuous, chunked prefill', '14', '48.7 ms', '0', '8.6 ms', '25.5 ms'],
        ['Continuous, whole prompts', '13', '45.2 ms', '0', '6.6 ms', '23.5 ms'],
      ] },
      { type: 'p', text: 'Under static batching, B finishes its 3 tokens in step 4 but holds its row until A\u2019s 12th token in step 12; E, F and G, which arrive during the first batch, wait until step 13. Under continuous batching, E joins in step 4 and F and G as soon as slots free up. (With prompts this short, chunking only delays C and D a little; its benefit shows on real traffic below.)' },
      { type: 'p', text: '**2. Acme traffic.** 300 simulated requests at 8 per second, light traffic for this GPU:' },
      { type: 'table', caption: '300 requests at 8 per second.', head: ['Policy', 'Output tokens/s', 'p50 TTFT', 'p95 TTFT', 'Padding tokens'], rows: [
        ['Static, batches of 8', '775', '12,747 ms', '23,090 ms', '585,865'],
        ['Static, batches of 32', '1,159', '3,728 ms', '5,387 ms', '823,189'],
        ['Continuous', '1,264', '17 ms', '64 ms', '0'],
      ] },
      { type: 'p', text: 'All three compute the same 424,131 real prompt tokens, but static batching adds more padding than real prompt work (prompts from 525 to 4,485 tokens, all padded to the longest in their batch) and cannot even keep up with 8 requests per second: requests wait seconds for the batch in front of them. Continuous batching keeps up with p95 TTFT 64 ms. Static batching is fine for offline jobs of similar-length inputs; for interactive traffic it is the wrong tool.' },
      { type: 'p', text: '**3. Chunked prefill.** Without chunking, a 4,000-token prompt is processed in one step, and every running stream waits for that step (about 60 ms here). [[chunked prefill]] cuts it into pieces that fit the token budget, so each step stays short. At 30 requests per second:' },
      { type: 'table', caption: '600 requests at 30 per second.', head: ['', 'p95 gap between tokens', 'Longest gap', 'p95 TTFT'], rows: [
        ['Chunked (2,048-token budget)', '30.2 ms', '33.1 ms', '137 ms'],
        ['Whole prompts', '48.1 ms', '113.1 ms', '135 ms'],
      ] },
      { type: 'p', text: 'Chunking removes the stutters (the longest gap drops from 113 to 33 ms) for a negligible cost in TTFT. The SARATHI paper introduced chunked prefills with "decode-maximal batching" (one prefill chunk plus as many decodes as fit), reporting up to 10× decode throughput on LLaMA-13B and up to 1.33× end to end. In vLLM 0.35.0 chunked prefill is on by default, decodes are scheduled first, and the budget is `--max-num-batched-tokens` (see [vLLM](#/lesson/vllm)).' },
      { type: 'callout', kind: 'reality', title: 'In reality', text: 'Schedulers also handle priorities (vLLM has "fcfs" and "priority" policies), memory pressure (preemption, see [PagedAttention](#/lesson/paged-attention)), and requests that share prefixes. Some deployments go further and run prefill and decode on different GPUs ("disaggregated serving") so they never interfere. The simulator here keeps the core rules and leaves those out.' },
    ],
    visual: [
      { type: 'p', text: 'Each row is a request, each column an engine step: P prompt, ● one new token, · finished but holding a row, … waiting. Switch between static and continuous batching, and chunked prefill on and off.' },
      { type: 'viz', id: 'continuous-batching' },
    ],
    code: [
      { type: 'p', text: '`ai.simulateServing(requests, { policy: \'static\' | \'continuous\', maxNumSeqs, maxBatchedTokens, chunkedPrefill, recordSteps: true })` runs the scheduler; `ai.serving.smallBatch` holds the seven requests.' },
      { type: 'playground', examples: [
        { id: 'cb-small', title: 'Seven requests', description: 'Static and continuous, step by step.', code: `for (const policy of ['static', 'continuous']) {
  const r = ai.simulateServing(ai.serving.smallBatch, { policy, maxNumSeqs: 4, maxBatchedTokens: 64, kvTokens: 4096, maxModelLen: 128, memory: policy === 'static' ? 'contiguous' : 'paged', recordSteps: true });
  console.log(policy, r.summary.steps, 'steps,', r.summary.durationMs.toFixed(1), 'ms, padding', r.summary.paddingTokens);
  for (const s of r.steps.slice(0, 5)) console.log('  ', s.batch.map((b) => b.id + (b.kind === 'prefill' ? ':P' + b.real : b.kind === 'padding' ? ':·' : '')).join(' '));
}
` },
        { id: 'cb-acme', title: 'Acme traffic', description: 'Static vs continuous at 8 requests/s.', code: `for (const r of ai.batchingComparison()) console.log(r.label.padEnd(24), Math.round(r.throughput), 'tok/s, p95 TTFT', Math.round(r.ttftP95), 'ms');
` },
        { id: 'cb-chunk', title: 'Chunked prefill', description: 'Gaps between tokens with and without it.', code: `for (const r of ai.chunkingComparison()) console.log('chunked', r.chunkedPrefill, 'p95 gap', r.itlP95.toFixed(1), 'ms, longest', r.itlMax.toFixed(1), 'ms');
` },
      ] },
    ],
    tradeoffs: [
      { type: 'table', head: ['Choice', 'Gain', 'Cost'], rows: [
        ['Static batching', 'Simple; fine for offline inputs of equal length', 'Padding; new requests wait for the batch'],
        ['Continuous batching', 'Requests join and leave each step', 'A more complex scheduler and attention kernels'],
        ['Chunked prefill', 'Steps stay short: no stutters for running streams', 'A long prompt takes several steps'],
        ['Smaller token budget', 'Smoother streams', 'Slightly higher TTFT'],
      ] },
    ],
    mistakes: [
      { type: 'list', items: [
        '**Hand-rolled batching for chat.** Collecting N requests and running them together is static batching, with all its waiting.',
        '**Padding to a fixed maximum length.** Most rows become padding.',
        '**Disabling chunked prefill to "save steps".** Long prompts then freeze every running stream (113 ms gaps here).',
        '**Measuring only throughput.** Static batching\u2019s problem shows in TTFT, not in tokens per second.',
      ] },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      { type: 'list', items: [
        'Static batching holds finished requests and makes new ones wait for the whole batch.',
        'Continuous batching re-forms the batch every step: decodes first, then admissions within slots, token budget and memory.',
        'On Acme traffic at 8 requests/s: p95 TTFT 64 ms continuous against 5.4 s for static batches of 32.',
        'Chunked prefill splits long prompts so running streams do not stall (longest gap 33 ms instead of 113 ms).',
      ] },
    ],
  },

  exercises: [
    {
      id: 'cb-easy-wait',
      type: 'predict',
      difficulty: 'easy',
      title: 'B is done',
      task: 'Under static batching, request B finishes its 3 tokens in step 4. What happens to its row until step 12?',
      expected: 'One option.',
      options: [
        { text: 'It stays in the batch as padding until the longest request (A) finishes', correct: true, why: 'Static batches only change when every member is done.' },
        { text: 'E takes it at once', why: 'That is continuous batching.' },
        { text: 'The batch shrinks and runs faster', why: 'The batch keeps its shape.' },
      ],
      verify: () => { const s = traceBatching({ policy: 'static' }).steps; return s[4].state.batch.some((b) => b.id === 'B' && b.kind === 'padding') ? 'It stays in the batch as padding until the longest request (A) finishes' : 'E takes it at once'; },
      hints: ['When does a static batch change?'],
      solution: { explanation: 'B holds a padding row from step 4 to step 12; E, F and G wait until step 13.' },
    },
    {
      id: 'cb-easy-padding',
      type: 'calculate',
      difficulty: 'easy',
      title: 'Prompt padding',
      task: 'A static batch holds prompts of 40, 24, 56 and 32 tokens, all padded to the longest. How many padding tokens are processed in the prefill step?',
      expected: 'Tokens.',
      answer: 72,
      tolerance: 0,
      verify: () => [40, 24, 56, 32].reduce((s, p) => s + (56 - p), 0),
      hints: ['Each prompt is padded to 56.'],
      solution: { explanation: '16 + 32 + 0 + 24 = **72** padding tokens next to 152 real ones. The rest of the run\u2019s 151 come from the second batch\u2019s prompts (48) and from finished requests decoding in place (31).' },
    },
    {
      id: 'cb-medium-steps',
      type: 'calculate',
      difficulty: 'medium',
      title: 'Steps saved',
      task: 'The seven requests take 20 steps with static batching and 14 with continuous batching (chunked). What share of the static steps is saved? (percent, whole number)',
      expected: 'Percent.',
      answer: 30,
      tolerance: 0,
      verify: () => r0((1 - small('continuous').summary.steps / small('static').summary.steps) * 100),
      hints: ['1 − 14/20.'],
      solution: { explanation: '1 − 14/20 = **30%** fewer steps, and the run ends at 48.7 ms instead of 70.0 ms.' },
    },
    {
      id: 'cb-medium-budget',
      type: 'design',
      difficulty: 'medium',
      title: 'A stuttering chat',
      task: 'Your chat streams stutter whenever someone pastes a long document. Which scheduler setting addresses it most directly?',
      expected: 'One option.',
      options: [
        { text: 'Chunked prefill with a smaller per-step token budget', correct: true, why: 'Long prompts are cut into small pieces, so each step (and each gap between tokens) stays short.' },
        { text: 'Static batching', why: 'It makes new requests wait instead.' },
        { text: 'A larger token budget', why: 'Bigger chunks mean longer steps: p95 gap 46.9 ms at 8,192 against 30.2 ms at 2,048.' },
      ],
      verify: () => { const b = budgetSweep(); return b[0].itlP95 < b[2].itlP95 ? 'Chunked prefill with a smaller per-step token budget' : 'A larger token budget'; },
      hints: ['A step that processes a whole long prompt makes every stream wait for it.'],
      solution: { explanation: 'Chunking plus a modest budget; the cost is a little TTFT for the long prompt itself.' },
    },
    {
      id: 'cb-medium-maxgap',
      type: 'calculate',
      difficulty: 'medium',
      title: 'The longest stall',
      task: 'At 30 requests/s the longest gap between two tokens of any stream is 113.1 ms without chunked prefill and 33.1 ms with it. How many times longer is the stall without chunking? (one decimal)',
      expected: 'A factor.',
      answer: 3.4,
      tolerance: 0.05,
      verify: () => { const c = chunkingComparison(); return r1(c[1].itlMax / c[0].itlMax); },
      hints: ['113.1 ÷ 33.1.'],
      solution: { explanation: '≈ **3.4×**. A whole long prompt in one step freezes every running stream for that step.' },
    },
    {
      id: 'cb-build-scheduler',
      type: 'build',
      difficulty: 'hard',
      title: 'One scheduler step',
      task: 'Write `scheduleStep(running, waiting, { maxSeqs, budget })`. running: [{ id, remaining }] where remaining > 0 means prompt tokens still to process and 0 means decoding; waiting: [{ id, prompt }]. Return a list of { id, tokens }: first every running request (decoding → 1 token; in prompt → min(remaining, budget left)), then waiting requests in order while there are fewer than maxSeqs running and budget left, each getting min(prompt, budget left). Skip anything that would get 0 tokens.',
      expected: 'scheduleStep([{id:"A",remaining:0},{id:"B",remaining:0}], [{id:"C",prompt:56},{id:"D",prompt:32}], { maxSeqs: 4, budget: 64 }) → A 1, B 1, C 56, D 6.',
      starter: `function scheduleStep(running, waiting, { maxSeqs, budget }) {
  const out = [];
  for (const w of waiting) out.push({ id: w.id, tokens: w.prompt });
  for (const r of running) out.push({ id: r.id, tokens: 1 });
  return out;
}

console.log(scheduleStep([{ id: 'A', remaining: 0 }, { id: 'B', remaining: 0 }], [{ id: 'C', prompt: 56 }, { id: 'D', prompt: 32 }], { maxSeqs: 4, budget: 64 }));
`,
      checkCode: `const s = (r) => r.map((x) => x.id + ':' + x.tokens).join(' ');
ai.checkEqual('step 2 of the lesson', s(scheduleStep([{ id: 'A', remaining: 0 }, { id: 'B', remaining: 0 }], [{ id: 'C', prompt: 56 }, { id: 'D', prompt: 32 }], { maxSeqs: 4, budget: 64 })), 'A:1 B:1 C:56 D:6');
ai.checkEqual('slots full', s(scheduleStep([{ id: 'A', remaining: 0 }, { id: 'B', remaining: 0 }], [{ id: 'C', prompt: 5 }], { maxSeqs: 2, budget: 64 })), 'A:1 B:1');
ai.checkEqual('a prompt still in progress', s(scheduleStep([{ id: 'A', remaining: 0 }, { id: 'D', remaining: 26 }], [{ id: 'E', prompt: 20 }], { maxSeqs: 4, budget: 64 })), 'A:1 D:26 E:20');
ai.checkEqual('budget used up', s(scheduleStep([{ id: 'A', remaining: 100 }], [{ id: 'B', prompt: 10 }], { maxSeqs: 4, budget: 64 })), 'A:64');
const r = ai.simulateServing(ai.serving.smallBatch, { maxNumSeqs: 4, maxBatchedTokens: 64, kvTokens: 4096, maxModelLen: 128, recordSteps: true });
ai.checkEqual('matches the simulator\u2019s step 2', r.steps[1].batch.map((b) => b.id + ':' + b.real).join(' '), 'A:1 B:1 C:56 D:6');`,
      hints: ['Keep `left = budget` and `count = running.length`.', 'Running first: tokens = remaining > 0 ? min(remaining, left) : 1.', 'Then waiting while count < maxSeqs and left > 0; count += 1 for each admitted.'],
      solution: {
        code: `function scheduleStep(running, waiting, { maxSeqs, budget }) {
  const out = [];
  let left = budget;
  for (const r of running) {
    const tokens = r.remaining > 0 ? Math.min(r.remaining, left) : Math.min(1, left);
    if (tokens > 0) {
      out.push({ id: r.id, tokens });
      left -= tokens;
    }
  }
  let count = running.length;
  for (const w of waiting) {
    if (count >= maxSeqs || left <= 0) break;
    const tokens = Math.min(w.prompt, left);
    out.push({ id: w.id, tokens });
    left -= tokens;
    count += 1;
  }
  return out;
}

console.log(scheduleStep([{ id: 'A', remaining: 0 }, { id: 'B', remaining: 0 }], [{ id: 'C', prompt: 56 }, { id: 'D', prompt: 32 }], { maxSeqs: 4, budget: 64 }));
`,
        explanation: 'This is the heart of a continuous-batching scheduler with chunked prefill: decodes first, then prompt chunks fill the remaining budget. The real one also checks KV-cache memory before admitting anyone.',
      },
    },
    {
      id: 'cb-fix-static',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'When does a static batch end?',
      task: '`staticSteps(outputs)` should return how many decode steps a static batch runs: every member decodes until the LONGEST answer is complete, so it is the largest output length minus 1 (the first token comes from the prefill step). It uses the average instead. Fix it, then compute the padding rows: for each member, steps it spends finished.',
      expected: 'staticSteps([12, 3, 6, 4]) → { steps: 11, paddingRows: 23 }.',
      starter: `function staticSteps(outputs) {
  const avg = outputs.reduce((s, x) => s + x, 0) / outputs.length;
  const steps = Math.round(avg) - 1;
  return { steps, paddingRows: 0 };
}

console.log(staticSteps([12, 3, 6, 4]));
`,
      checkCode: `ai.checkEqual('first batch of the lesson', staticSteps([12, 3, 6, 4]), { steps: 11, paddingRows: 23 });
ai.checkEqual('second batch', staticSteps([5, 8, 3]), { steps: 7, paddingRows: 8 });
ai.checkEqual('equal lengths waste nothing', staticSteps([5, 5]).paddingRows, 0);`,
      hints: ['steps = max(outputs) − 1.', 'A member with n tokens decodes n − 1 times, so it pads for steps − (n − 1) steps.'],
      solution: {
        code: `function staticSteps(outputs) {
  const steps = Math.max(...outputs) - 1;
  const paddingRows = outputs.reduce((s, n) => s + (steps - (n - 1)), 0);
  return { steps, paddingRows };
}

console.log(staticSteps([12, 3, 6, 4]));
`,
        explanation: 'For A–D: 11 decode steps; B, C and D pad for 9, 6 and 8 steps = 23 rows. With E–G another 8: 31 padding rows. Add the 72 + 48 prompt-padding tokens and you get the simulator\u2019s 151.',
      },
    },
  ],

  quiz: [
    {
      question: 'What is the main change from static to continuous batching?',
      options: [
        { text: 'The batch is re-formed every model step instead of once per group of requests', correct: true, explain: 'Iteration-level instead of request-level scheduling.' },
        { text: 'Bigger batches', explain: 'Batch size limits can be the same.' },
        { text: 'A faster model', explain: 'The model is unchanged.' },
      ],
    },
    {
      question: 'At 8 requests/s, static batches of 32 gave p95 TTFT 5.4 s, continuous batching 64 ms. Why?',
      options: [
        { text: 'Under static batching new requests wait for the whole batch in front of them to finish', correct: true, explain: 'And padding makes each batch slower.' },
        { text: 'Static batching uses a different model', explain: 'Same model and GPU.' },
        { text: 'Continuous batching skips the prompt', explain: 'Both compute the same 424,131 prompt tokens.' },
      ],
    },
    {
      question: 'What does chunked prefill protect?',
      options: [
        { text: 'The gaps between tokens of streams that are already running', correct: true, explain: 'Longest gap 113 ms without it, 33 ms with it.' },
        { text: 'The KV cache from overflowing', explain: 'That is PagedAttention and preemption.' },
        { text: 'Prompts from being cached', explain: 'Unrelated to prefix caching.' },
      ],
    },
    {
      question: 'Why could Orca batch requests that are in different phases (prompt vs decoding)?',
      options: [
        { text: 'Selective batching: linear layers run on all tokens together, attention per request', correct: true, explain: 'Shapes differ only where tokens of one request interact.' },
        { text: 'It padded every request to the same length', explain: 'That is what it avoided.' },
        { text: 'It processed prompts one token at a time', explain: 'Prompts are processed in parallel.' },
      ],
    },
  ],

  checks: [
    { id: 'small', compute: () => [small('static').summary.steps, r1(small('static').summary.durationMs), small('continuous').summary.steps, r1(small('continuous').summary.durationMs)], expected: [20, 70, 14, 48.7] },
    { id: 'small-table', compute: () => [small('static'), small('continuous'), small('continuous', false)].map((r) => [r.summary.steps, r1(r.summary.durationMs), r.summary.paddingTokens, r1(mean(r.requests.map((q) => q.ttftMs))), r1(mean(r.requests.map((q) => q.e2eMs)))]), expected: [[20, 70, 151, 17.5, 34.4], [14, 48.7, 0, 8.6, 25.5], [13, 45.2, 0, 6.6, 23.5]] },
    { id: 'static-story', compute: () => { const s = traceBatching({ policy: 'static' }).steps; return [s[3].state.batch.find((b) => b.id === 'B').kind, s[11].state.batch.find((b) => b.id === 'A').kind, s[12].state.batch.map((b) => b.id).join('')]; }, expected: ['padding', 'decode', 'EFG'] },
    { id: 'continuous-story', compute: () => { const s = traceBatching().steps; return [s[3].state.batch.find((b) => b.id === 'E').kind, s[1].state.batch.map((b) => `${b.id}${b.real}`).join(' ')]; }, expected: ['prefill', 'A1 B1 C56 D6'] },
    { id: 'acme', compute: () => batchingComparison().map((r) => [r0(r.throughput), r0(r.ttftP50), r0(r.ttftP95), r.paddingTokens, r.prefillComputed]), expected: [[775, 12747, 23090, 585865, 424131], [1159, 3728, 5387, 823189, 424131], [1264, 17, 64, 0, 424131]] },
    { id: 'chunking', compute: () => chunkingComparison().map((r) => [r1(r.itlP95), r1(r.itlMax), r0(r.ttftP95)]), expected: [[30.2, 33.1, 137], [48.1, 113.1, 135]] },
    { id: 'padding-split', compute: () => [[40, 24, 56, 32].reduce((s, p) => s + (56 - p), 0), [20, 48, 28].reduce((s, p) => s + (48 - p), 0), 23 + 8], expected: [72, 48, 31] },
    { id: 'prompt-range', compute: async () => { const { traffic } = await import('../../engine/serving/experiments.js'); const t = traffic({ n: 300, ratePerSec: 8 }); return [Math.min(...t.map((q) => q.promptTokens)), Math.max(...t.map((q) => q.promptTokens))]; }, expected: [525, 4485] },
  ],
};
