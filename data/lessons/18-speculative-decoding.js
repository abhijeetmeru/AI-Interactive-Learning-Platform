// Lesson #106 — Speculative Decoding.

import { speculativeModels, generate, expectedTokens, improvementFactor, bestGamma, distributionCheck, timing, batchSpeedup, promptLookup, EDIT_TASK, withTemperature } from '../../engine/serving/speculative.js';
import { loadRealTokenizer } from '../../engine/tokenizer/real.js';

const r2 = (x) => Math.round(x * 100) / 100;
const r3 = (x) => Math.round(x * 1000) / 1000;
const run = (draft, temperature = 1) => generate({ draft, gamma: 4, tokens: 300, temperature });
const rearDists = () => {
  const m = speculativeModels();
  const ctx = ['the', 'rear'].map((w) => m.target.index.get(w));
  const p = m.target.dist(ctx);
  const q = m.drafts.bigram.dist(ctx);
  const at = (w) => m.target.index.get(w);
  return { p, q, at };
};
const editLookup = async () => {
  const tk = await loadRealTokenizer();
  return promptLookup({ source: tk.encode(EDIT_TASK.source), output: tk.encode(EDIT_TASK.output) });
};

export default {
  id: 'speculative-decoding',
  topic: 106,
  title: 'Speculative Decoding',
  track: 'system-design',
  level: 'advanced',
  module: 18,
  minutes: 35,
  summary: 'A large model generates one token per step, and each step is limited by reading its weights, not by arithmetic, so checking several tokens costs about as much as generating one. Speculative decoding lets a small, fast draft model guess a few tokens, and the large model checks them all in one pass, keeping the ones it agrees with. A rejection-sampling rule guarantees the output follows the large model\u2019s distribution exactly. This lesson runs the real algorithm on two small n-gram models built from the Acme corpus, checks the distribution, measures acceptance and speed, and shows why the gain fades on a busy server.',
  objectives: [
    'Explain why verifying several tokens costs about one decode step, and walk through draft, verify, accept and resample.',
    'Apply the acceptance rule and the formulas for tokens per pass and walltime improvement.',
    'Judge when speculative decoding helps (low load, a draft that agrees often) and when it does not (large batches), and name draft methods that need no draft model.',
  ],
  prerequisites: ['throughput-vs-latency', 'temperature-top-p'],
  related: ['vllm', 'time-to-first-token', 'distillation', 'quantization', 'continuous-batching'],
  keyTerms: [
    { term: 'draft model', definition: 'A small, fast model (or another cheap method) that proposes the next few tokens.' },
    { term: 'target model', definition: 'The large model whose outputs you want; it verifies the draft.' },
    { term: 'acceptance rate', definition: 'The chance that the target keeps a drafted token, α. Over a whole distribution, α = Σ min(p, q).' },
    { term: 'rejection sampling', definition: 'Keep a drafted token with probability min(1, p ÷ q); on rejection draw from the leftover distribution max(0, p − q), normalized.' },
    { term: 'γ', definition: 'The number of tokens drafted per pass (written γ in Leviathan et al., K in Chen et al.).' },
    { term: 'prompt lookup', definition: 'Drafting without a model: find the last few output tokens earlier in the prompt and propose the tokens that followed them there.' },
  ],
  checked: [
    { subject: 'Leviathan et al., "Fast Inference from Transformers via Speculative Decoding" (arXiv 2211.17192 v2, ICML 2023)', version: 'v2, 18 May 2023', date: '2026-12-21', source: 'arxiv.org/abs/2211.17192v2 and ar5iv.labs.arxiv.org/html/2211.17192 (stored copies)' },
    { subject: 'Chen et al., "Accelerating Large Language Model Decoding with Speculative Sampling" (arXiv 2302.01318 v1)', version: 'v1, 2 Feb 2023', date: '2026-12-21', source: 'arxiv.org/pdf/2302.01318 (stored copy)' },
    { subject: 'vLLM speculative decoding (methods, --speculative-config)', version: 'vLLM 0.35.0', date: '2026-12-21', source: 'github.com/vllm-project/vllm, v0.35.0: docs/features/speculative_decoding/README.md, draft_model.md, n_gram.md' },
  ],

  sections: {
    easyExample: [
      { type: 'p', text: 'A small fast model drafts the next few tokens; the big model checks them all at once and keeps the correct ones — same quality, faster.' },
      { type: 'p', text: 'A junior writes a paragraph, and a senior editor reads it in one go, keeping every sentence up to the first one they would have written differently, then writes that one themselves. Reading is much faster than writing, so the two together finish sooner than the senior alone.' },
    ],
    whatIsIt: [
      { type: 'p', text: 'In [Throughput vs Latency](#/lesson/throughput-vs-latency), one decode step on its own was memory-bound: the GPU reads every weight to make one token. Running the [[target model]] on 5 tokens instead of 1 reads the same weights, so it costs about the same: 3.488 ms for 1 token and 3.488 ms for 5 on the simulated GPU. Speculative decoding uses that spare arithmetic:' },
      { type: 'list', ordered: true, items: [
        'The [[draft model]] proposes [[γ]] tokens, one after another (cheap).',
        'The target runs once over all of them and gives its own distribution p at every position, plus one more.',
        'Going left to right, each drafted token x is kept with probability min(1, p(x) ÷ q(x)), where q is the draft\u2019s distribution ([[rejection sampling]]).',
        'At the first rejection, a replacement is drawn from max(0, p − q), normalized, and the pass ends. If all γ are kept, one more token is drawn from p.',
      ] },
      { type: 'worked', title: 'After "the rear" (the course\u2019s toy models)', checkId: 'rear', steps: [
        { text: 'Target p: "wheel" 0.85, "lights" 0.10; draft q: "wheel" 0.35, "lights" 0.35', value: '' },
        { text: 'Draft says "wheel": p ≥ q', value: 'always kept' },
        { text: 'Draft says "lights": keep with probability 0.10 ÷ 0.35', value: '0.29' },
        { text: 'Chance the drafted token is kept: α = Σ min(p, q)', value: '0.50' },
      ], result: 'If "lights" is rejected, the replacement comes from max(0, p − q): almost all of it is "wheel". Over many draws, the text follows p exactly, whatever q is.' },
      { type: 'p', text: 'Each pass yields between 1 and γ + 1 tokens. If each drafted token is kept with chance α independently, the expected number is a capped geometric series (Leviathan et al.):' },
      { type: 'math', formula: 'tokens per target pass = (1 − α^(γ+1)) ÷ (1 − α)', explain: 'With α = 0.8 and γ = 4: (1 − 0.8⁵) ÷ 0.2 = 3.36 tokens per pass instead of 1.' },
    ],
    whyNeeded: [
      { type: 'list', items: [
        '**Faster for each user, same outputs.** The papers report 2×–3× on T5-XXL "with identical outputs" (Leviathan et al.) and 2–2.5× on the 70-billion-parameter Chinchilla, preserving the target\u2019s distribution "within hardware numerics" (Chen et al.).',
        '**No retraining of the target.** It works with an existing model.',
        '**Long, predictable outputs gain most.** Code, edits, structured text and quotes are easy to guess.',
      ] },
    ],
    predict: [
      { type: 'predict', question: 'With a weak draft that is often wrong, what happens to the text speculative decoding produces?', checkId: 'distribution', options: [
        { text: 'It follows the target\u2019s distribution exactly; only the speed suffers', correct: true, explain: 'Rejected drafts are replaced from the leftover distribution, so every token still follows p. With the weak unigram draft, a pass yields only 1.12 tokens.' },
        { text: 'It drifts towards the draft\u2019s style', explain: 'The acceptance rule removes the draft\u2019s influence on which tokens appear.' },
        { text: 'It becomes greedy', explain: 'Sampling at temperature 1 stays sampling; greedy decoding is a separate setting.' },
      ] },
    ],
    underTheHood: [
      { type: 'p', text: 'The two "models" are word n-gram models trained on the Acme corpus (1,346 words, 563 distinct): the target is a trigram model, the drafts a bigram model (decent) and a unigram model (weak). They are far smaller than real models, but they are real probability distributions, and the algorithm is exactly the papers\u2019.' },
      { type: 'label', kind: 'simulated' },
      { type: 'p', text: '**1. Acceptance and tokens per pass.** 300 words generated with γ = 4:' },
      { type: 'table', caption: 'Measured over 300 words; "formula" uses the measured α.', head: ['Draft', 'Sampling', 'α measured', 'Tokens per pass', 'Formula', 'Target passes'], rows: [
        ['Bigram', 'temperature 1', '0.564', '2.18', '2.16', '138'],
        ['Bigram', 'greedy', '0.495', '1.98', '1.92', '152'],
        ['Unigram', 'temperature 1', '0.103', '1.12', '1.12', '269'],
        ['Draft = target', 'temperature 1', '1.000', '5.00', '5.00', '60'],
      ] },
      { type: 'p', text: 'Without speculation, 300 words take 300 target passes. The formula matches the measurement closely; the small gaps exist because acceptance is not really independent from token to token.' },
      { type: 'p', text: '**2. The same distribution.** From "the rear", 20,000 first tokens drawn with speculative decoding and the bigram draft, compared with the target p and the draft q by total variation distance (0 = identical, 1 = nothing in common): 0.019 from p, 0.507 from q. Drawing 20,000 tokens straight from p differs from p by 0.017 just through chance, so the 0.019 is sampling noise. With greedy decoding the guarantee is simpler: a drafted token is kept only if it is the target\u2019s top choice, and the 60-word greedy text is word for word the same with and without speculation.' },
      { type: 'p', text: '**3. Walltime.** A draft step costs a fraction c of a target step. Leviathan et al.\u2019s improvement factor is (1 − α^(γ+1)) ÷ ((1 − α)(γc + 1)); they note c "was always less than 0.05" in their experiments. With c = 0.05:' },
      { type: 'table', caption: 'Expected improvement for two acceptance rates.', head: ['γ', 'α = 0.5', 'α = 0.8'], rows: [
        ['2', '1.59×', '2.22×'],
        ['4', '1.61×', '2.80×'],
        ['8', '1.43×', '3.09×'],
      ] },
      { type: 'p', text: 'More drafted tokens help only when they are likely to be kept: the best γ is 3 at α = 0.5 and 8 at α = 0.8 (of 1–12). Timing the bigram run with the simulated GPU at batch 1: 300 words take 1,046 ms plainly and 578 ms with speculation, 1.81× faster.' },
      { type: 'p', text: '**4. A busy server.** The trick spends spare arithmetic. When many requests are already batched, there is none to spare: verification of γ + 1 tokens for every sequence makes each step compute-bound. With α = 0.564 and γ = 4:' },
      { type: 'table', caption: 'Time per token with and without speculation (500 tokens of context each).', head: ['Sequences in the batch', 'Plain', 'Speculative', 'Speedup'], rows: [
        ['1', '3.49 ms', '1.94 ms', '1.80×'],
        ['32', '4.00 ms', '2.22 ms', '1.80×'],
        ['64', '4.52 ms', '2.97 ms', '1.52×'],
        ['128', '5.57 ms', '5.15 ms', '1.08×'],
        ['256', '7.67 ms', '9.53 ms', '0.81× (slower)'],
      ] },
      { type: 'p', text: 'This is why vLLM\u2019s documentation presents speculative decoding as a way to "reduce inter-token latency under medium-to-low QPS, memory-bound workloads", and offers dynamic methods that adjust to load.' },
      { type: 'p', text: '**5. Drafts without a draft model.** [[prompt lookup]] (vLLM\u2019s "ngram" method) takes the draft from the prompt itself. Asking a model to fix the spelling in a 117-token support reply, the corrected reply has 112 tokens; looking up the last 3 output tokens in the prompt and proposing the next 5 tokens found there, greedy verification needs 35 target passes instead of 112 (3.2 tokens per pass): 77 of the 85 proposed tokens are kept. Other methods train small extra heads on the target to draft from its own hidden states (EAGLE, multi-token prediction) or use a separate small model of the same family; vLLM 0.35.0 lists EAGLE, MTP, draft models, n-gram and suffix decoding among others.' },
      { type: 'callout', kind: 'reality', title: 'In reality', text: 'The draft and the target must share a tokenizer (or the draft must produce the target\u2019s tokens), the draft uses GPU memory of its own, and acceptance varies by task and by temperature: a draft distilled from the target ([Distillation](#/lesson/distillation)) agrees more often. Measure on your own traffic; vLLM reports draft and accepted token counts in its metrics.' },
    ],
    visual: [
      { type: 'p', text: 'Pass by pass: the draft\u2019s γ words, which the big model kept (✓), the first it rejected (✗) and the token it supplied itself (+). Try the weak draft, a perfect draft, and greedy decoding.' },
      { type: 'viz', id: 'speculative-decoding' },
    ],
    code: [
      { type: 'p', text: '`ai.nextWords(\'target\' | \'bigram\' | \'unigram\', words)`, `ai.speculativeStep(words, { draft, gamma, seed })`, `ai.generateText({ method, draft, gamma, tokens, temperature })`, `ai.expectedTokens(α, γ)`, `ai.improvementFactor(α, γ, c)`, `ai.bestGamma(α, c)`, `ai.distributionCheck()`, `ai.batchSpeedup({ alpha })` and `ai.promptLookup({ source, output })` are in the playground.' },
      { type: 'playground', examples: [
        { id: 'sd-dists', title: 'Two distributions', description: 'What target and draft expect after "the rear".', code: `console.log('target', ai.nextWords('target', ['the', 'rear'], { top: 3 }));
console.log('draft ', ai.nextWords('bigram', ['the', 'rear'], { top: 3 }));
for (const seed of [1, 2, 3]) console.log(ai.speculativeStep(['the', 'rear'], { seed }));
` },
        { id: 'sd-run', title: 'Generate', description: 'Passes and acceptance for each draft.', code: `for (const draft of ['bigram', 'unigram', 'same']) {
  const g = ai.generateText({ draft, gamma: 4, tokens: 300 });
  console.log(draft.padEnd(8), 'passes', g.targetCalls, 'alpha', g.alpha.toFixed(3), 'tokens/pass', g.tokensPerTargetCall.toFixed(2), 'formula', ai.expectedTokens(g.alpha, 4).toFixed(2));
}
console.log(ai.generateText({ draft: 'bigram', tokens: 40 }).text);
` },
        { id: 'sd-gamma', title: 'Choosing γ', description: 'Improvement by γ and α, and the best γ.', code: `for (const a of [0.3, 0.5, 0.8, 0.9]) {
  const row = [1, 2, 4, 8].map((g) => ai.improvementFactor(a, g, 0.05).toFixed(2));
  console.log('alpha', a, row.join('  '), ' best', JSON.stringify(ai.bestGamma(a, 0.05)));
}
` },
      ] },
      { type: 'code', lang: 'python', readOnly: 'Python — read-only, run locally (vLLM 0.35.0 docs/features/speculative_decoding/draft_model.md)', code: `from vllm import LLM, SamplingParams

prompts = ["The future of AI is"]
sampling_params = SamplingParams(temperature=0.8, top_p=0.95)

llm = LLM(
    model="Qwen/Qwen3-8B",
    tensor_parallel_size=1,
    speculative_config={
        "model": "Qwen/Qwen3-0.6B",
        "num_speculative_tokens": 5,
        "method": "draft_model",
    },
)
outputs = llm.generate(prompts, sampling_params)`, notes: [{ line: 10, text: 'A small model of the same family as the draft.' }, { line: 11, text: 'γ = 5.' }, { line: 9, text: 'For a server: vllm serve <target> --speculative-config \'{"model": …, "num_speculative_tokens": 5, "method": "draft_model"}\'. The n-gram method needs no draft model: {"method": "ngram", "num_speculative_tokens": 5, "prompt_lookup_max": 4}.' }] },
    ],
    tradeoffs: [
      { type: 'table', head: ['Choice', 'Gain', 'Cost'], rows: [
        ['Separate draft model', 'Large gains when it agrees often', 'Its own memory and compute; must match the tokenizer'],
        ['Draft heads on the target (EAGLE, MTP)', 'High acceptance, little extra memory', 'Need training, or a model that ships them'],
        ['Prompt lookup (n-gram)', 'Free; strong for edits and quotes', 'Little help for new text'],
        ['Larger γ', 'More tokens per pass when α is high', 'Wasted drafting when α is low'],
        ['Speculation at high load', '—', 'Can be slower than plain decoding (0.81× at 256 sequences)'],
      ] },
    ],
    mistakes: [
      { type: 'list', items: [
        '**Expecting a speedup on a saturated server.** The spare compute it relies on is gone at large batches.',
        '**A draft with a different tokenizer.** Its tokens cannot be verified one for one.',
        '**Accepting drafts that merely look close.** Only the exact rule (or exact greedy match) keeps the target\u2019s outputs; "lossy" verifiers trade quality for speed and must be chosen knowingly.',
        '**Setting γ high with a weak draft.** At α = 0.5, γ = 8 is slower than γ = 3.',
      ] },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      { type: 'list', items: [
        'Verifying γ + 1 tokens costs about one memory-bound decode step; that is the whole trick.',
        'Keep a drafted token with probability min(1, p/q); on rejection draw from max(0, p − q): the output follows p exactly.',
        'Tokens per pass = (1 − α^(γ+1)) / (1 − α); improvement = that ÷ (γc + 1).',
        'Gains fade as batches grow (1.80× at batch 1, 0.81× at 256 here).',
        'Prompt lookup drafts from the prompt for free: 3.2 tokens per pass on a spelling fix.',
      ] },
    ],
  },

  exercises: [
    {
      id: 'sd-easy-expected',
      type: 'calculate',
      difficulty: 'easy',
      title: 'Tokens per pass',
      task: 'α = 0.8 and γ = 4. How many tokens does one target pass produce on average? (two decimals)',
      expected: 'Tokens.',
      answer: 3.36,
      tolerance: 0.005,
      verify: () => r2(expectedTokens(0.8, 4)),
      hints: ['(1 − 0.8⁵) ÷ (1 − 0.8).'],
      solution: { explanation: '(1 − 0.32768) / 0.2 = **3.36**.' },
    },
    {
      id: 'sd-easy-all',
      type: 'predict',
      difficulty: 'easy',
      title: 'Everything accepted',
      task: 'The draft proposes γ = 4 tokens and the target keeps all four. How many tokens does that pass add?',
      expected: 'One option.',
      options: [
        { text: '5', correct: true, why: 'The pass also computed the target\u2019s distribution after the 4th token, so one more token comes free.' },
        { text: '4', why: 'The extra position is already computed.' },
        { text: '1', why: 'That is plain decoding.' },
      ],
      verify: () => (generate({ draft: 'same', gamma: 4, tokens: 20 }).tokensPerTargetCall === 5 ? '5' : '4'),
      hints: ['How many positions does the target score?'],
      solution: { explanation: 'γ + 1 = 5, the maximum per pass, as with the perfect draft in the table.' },
    },
    {
      id: 'sd-medium-accept',
      type: 'calculate',
      difficulty: 'medium',
      title: 'Keep "lights"?',
      task: 'After "the rear", the target gives "lights" probability 0.10 and the draft 0.35. The draft proposed "lights". With what probability is it kept? (two decimals)',
      expected: 'A probability.',
      answer: 0.29,
      tolerance: 0.005,
      verify: () => { const { p, q, at } = rearDists(); return r2(Math.min(1, p[at('lights')] / q[at('lights')])); },
      hints: ['min(1, p ÷ q).'],
      solution: { explanation: '0.10 / 0.35 ≈ **0.29**. The draft over-proposes "lights", so most of those proposals are rejected and replaced, mostly by "wheel".' },
    },
    {
      id: 'sd-medium-factor',
      type: 'calculate',
      difficulty: 'medium',
      title: 'Expected improvement',
      task: 'α = 0.5, γ = 4, and a draft step costs c = 0.05 of a target step. What walltime improvement does Leviathan et al.\u2019s formula give? (two decimals)',
      expected: 'A factor.',
      answer: 1.61,
      tolerance: 0.005,
      verify: () => r2(improvementFactor(0.5, 4, 0.05)),
      hints: ['(1 − 0.5⁵) / ((1 − 0.5)(4 × 0.05 + 1)).'],
      solution: { explanation: '(1 − 0.03125) / 0.5 = 1.9375 tokens per pass; drafting 4 tokens adds 4 × 0.05 = 0.2 of a step, so 1.9375 / 1.2 = **1.61×**.' },
    },
    {
      id: 'sd-medium-when',
      type: 'design',
      difficulty: 'medium',
      title: 'Turn it on?',
      task: 'Your server runs Acme\u2019s chat at about 256 sequences per batch all day. A colleague proposes speculative decoding with a draft that agrees 56% of the time. What do you expect?',
      expected: 'One option.',
      options: [
        { text: 'Little or no gain, possibly slower: at this load verification is compute-bound', correct: true, why: '0.81× at 256 sequences in the simulation.' },
        { text: 'About 1.8× faster, as at batch 1', why: 'That needs spare compute, which a full batch does not have.' },
        { text: 'Lower quality answers', why: 'The outputs keep the target\u2019s distribution; only speed changes.' },
      ],
      verify: () => (batchSpeedup({ alpha: 0.564, batches: [256] })[0].speedup < 1 ? 'Little or no gain, possibly slower: at this load verification is compute-bound' : 'About 1.8× faster, as at batch 1'),
      hints: ['Look at the batch table.'],
      solution: { explanation: 'Use it where the server is lightly loaded or latency-critical, or with methods that switch off under load.' },
    },
    {
      id: 'sd-fix-residual',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'The leftover distribution',
      task: '`residual(p, q)` should return the distribution to sample from after a rejection: max(0, p − q) for every word, divided by its sum. p and q are objects word → probability. It subtracts the wrong way round and forgets to normalize. Fix it.',
      expected: 'residual({ a: 0.6, b: 0.4 }, { a: 0.2, b: 0.8 }) → { a: 1, b: 0 }.',
      starter: `function residual(p, q) {
  const out = {};
  for (const w of Object.keys(p)) out[w] = Math.max(0, q[w] - p[w]);
  return out;
}

console.log(residual({ a: 0.6, b: 0.4 }, { a: 0.2, b: 0.8 }));
`,
      checkCode: `const r1 = residual({ a: 0.6, b: 0.4 }, { a: 0.2, b: 0.8 });
ai.checkClose('a', r1.a, 1, 1e-12);
ai.checkClose('b', r1.b, 0, 1e-12);
const r2 = residual({ a: 0.5, b: 0.3, c: 0.2 }, { a: 0.2, b: 0.2, c: 0.6 });
ai.checkClose('three words: a', r2.a, 0.75, 1e-12);
ai.checkClose('three words: b', r2.b, 0.25, 1e-12);
ai.checkClose('sums to 1', Object.values(r2).reduce((s, x) => s + x, 0), 1, 1e-12);`,
      hints: ['The leftover is where the target wants MORE than the draft gave: p − q.', 'Divide every value by the total.'],
      solution: {
        code: `function residual(p, q) {
  const out = {};
  let sum = 0;
  for (const w of Object.keys(p)) sum += out[w] = Math.max(0, p[w] - (q[w] ?? 0));
  for (const w of Object.keys(out)) out[w] /= sum;
  return out;
}

console.log(residual({ a: 0.6, b: 0.4 }, { a: 0.2, b: 0.8 }));
`,
        explanation: 'Accepting with probability min(1, p/q) gives each word min(p, q) of probability; the rejection branch must add exactly the missing max(0, p − q). That is why the output follows p.',
      },
    },
    {
      id: 'sd-build-greedy',
      type: 'build',
      difficulty: 'hard',
      title: 'Greedy verification',
      task: 'Write `verifyGreedy(drafted, targetTop)`: drafted is the draft\u2019s γ tokens; targetTop[i] is the target\u2019s most likely token at position i (length γ + 1). Keep drafted tokens while they equal targetTop; at the first mismatch emit targetTop at that position and stop; if all match, also emit targetTop[γ]. Return `{ accepted, emitted }`.',
      expected: 'verifyGreedy(["the","rear","light"], ["the","rear","wheel","is"]) → { accepted: 2, emitted: ["the","rear","wheel"] }.',
      starter: `function verifyGreedy(drafted, targetTop) {
  return { accepted: drafted.length, emitted: drafted };
}

console.log(verifyGreedy(['the', 'rear', 'light'], ['the', 'rear', 'wheel', 'is']));
`,
      checkCode: `ai.checkEqual('mismatch at 3', verifyGreedy(['the', 'rear', 'light'], ['the', 'rear', 'wheel', 'is']), { accepted: 2, emitted: ['the', 'rear', 'wheel'] });
ai.checkEqual('all match', verifyGreedy(['a', 'b'], ['a', 'b', 'c']), { accepted: 2, emitted: ['a', 'b', 'c'] });
ai.checkEqual('first wrong', verifyGreedy(['x', 'b'], ['a', 'b', 'c']), { accepted: 0, emitted: ['a'] });
const top = (words) => ai.nextWords('target', words, { temperature: 0, top: 1 })[0].word;
const plain = ai.generateText({ method: 'plain', tokens: 30, temperature: 0 }).words;
ai.checkEqual('your rule reproduces greedy text', (() => { const out = ['the', 'city']; while (out.length < 32) { const d = []; for (let i = 0; i < 4; i++) d.push(ai.nextWords('bigram', [...out, ...d], { temperature: 0, top: 1 })[0].word); const t = []; for (let i = 0; i <= 4; i++) t.push(top([...out, ...d.slice(0, i)])); out.push(...verifyGreedy(d, t).emitted); } return out.slice(2, 32); })(), plain);`,
      hints: ['Loop i from 0 while i < drafted.length and drafted[i] === targetTop[i].', 'Emitted = drafted.slice(0, i) plus targetTop[i].'],
      solution: {
        code: `function verifyGreedy(drafted, targetTop) {
  let i = 0;
  while (i < drafted.length && drafted[i] === targetTop[i]) i += 1;
  return { accepted: i, emitted: [...drafted.slice(0, i), targetTop[i]] };
}

console.log(verifyGreedy(['the', 'rear', 'light'], ['the', 'rear', 'wheel', 'is']));
`,
        explanation: 'With greedy decoding the target\u2019s output is fixed, so keeping exactly its top tokens reproduces it word for word; the check builds 30 words with your rule and the bigram draft and compares them with plain greedy generation.',
      },
    },
  ],

  quiz: [
    {
      question: 'Why can the target check several drafted tokens for about the price of one?',
      options: [
        { text: 'A decode step is limited by reading the weights; scoring 5 positions reads them once, like 1', correct: true, explain: '3.488 ms either way on the simulated GPU at batch 1.' },
        { text: 'The draft does most of the target\u2019s work', explain: 'The target still computes its full distribution at every position.' },
        { text: 'Checking is done on the CPU', explain: 'It runs on the GPU in one pass.' },
      ],
    },
    {
      question: 'What makes speculative sampling produce the target\u2019s distribution exactly?',
      options: [
        { text: 'Keeping drafts with probability min(1, p/q) and replacing rejections from max(0, p − q)', correct: true, explain: 'Proved in both papers; 0.019 total variation from p in the lesson\u2019s 20,000 draws, at the noise level.' },
        { text: 'Using a draft trained on the same data', explain: 'A good draft raises speed, not correctness.' },
        { text: 'Greedy decoding', explain: 'It holds for sampling too.' },
      ],
    },
    {
      question: 'With α = 0.5, which γ gives the best improvement (c = 0.05)?',
      options: [
        { text: '3', correct: true, explain: 'Longer drafts are mostly thrown away at this acceptance rate.' },
        { text: '8', explain: 'Best at α = 0.8, not 0.5.' },
        { text: '12', explain: 'Most drafted tokens would be rejected.' },
      ],
    },
    {
      question: 'Which task suits prompt-lookup (n-gram) drafting best?',
      options: [
        { text: 'Correcting the spelling of a text the model must mostly copy', correct: true, explain: '3.2 tokens per pass on the lesson\u2019s edit.' },
        { text: 'Writing a new poem', explain: 'Little of it appears in the prompt.' },
        { text: 'A one-word answer', explain: 'Nothing to speed up.' },
      ],
    },
  ],

  checks: [
    { id: 'rear', compute: () => { const { p, q, at } = rearDists(); let a = 0; for (let w = 0; w < p.length; w++) a += Math.min(p[w], q[w]); return [r2(p[at('wheel')]), r2(p[at('lights')]), r2(q[at('wheel')]), r2(q[at('lights')]), r2(p[at('lights')] / q[at('lights')]), r2(a)]; }, expected: [0.85, 0.1, 0.35, 0.35, 0.29, 0.5] },
    { id: 'formula', compute: () => r2(expectedTokens(0.8, 4)), expected: 3.36 },
    { id: 'verify-cost', compute: () => { const t = timing({ targetCalls: 1, tokens: 1, method: 'speculative', gamma: 4, c: 0 }); return [r3(t.decodeMs), r3(t.verifyMs)]; }, expected: [3.488, 3.488] },
    { id: 'models', compute: () => { const m = speculativeModels(); return [m.tokens.length, m.target.V]; }, expected: [1346, 563] },
    { id: 'runs', compute: () => [run('bigram'), run('bigram', 0), run('unigram'), run('same')].map((g) => [r3(g.alpha), r2(g.tokensPerTargetCall), r2(expectedTokens(g.alpha, 4)), g.targetCalls]), expected: [[0.564, 2.18, 2.16, 138], [0.495, 1.98, 1.92, 152], [0.103, 1.12, 1.12, 269], [1, 5, 5, 60]] },
    { id: 'plain', compute: () => generate({ method: 'plain', tokens: 300 }).targetCalls, expected: 300 },
    { id: 'distribution', compute: () => { const d = distributionCheck(); return [d.samples, r3(d.tvToTarget), r3(d.tvToDraft), r3(d.tvDirect)]; }, expected: [20000, 0.019, 0.507, 0.017] },
    { id: 'greedy-same', compute: () => { const a = generate({ draft: 'bigram', tokens: 60, temperature: 0 }); const b = generate({ method: 'plain', tokens: 60, temperature: 0 }); return [a.words.length, a.text === b.text]; }, expected: [60, true] },
    { id: 'gamma-table', compute: () => [2, 4, 8].map((g) => [r2(improvementFactor(0.5, g, 0.05)), r2(improvementFactor(0.8, g, 0.05))]), expected: [[1.59, 2.22], [1.61, 2.8], [1.43, 3.09]] },
    { id: 'best-gamma', compute: () => [bestGamma(0.5, 0.05).gamma, bestGamma(0.8, 0.05).gamma], expected: [3, 8] },
    { id: 'walltime', compute: () => { const g = run('bigram'); const s = timing({ targetCalls: g.targetCalls, tokens: 300, method: 'speculative', gamma: 4, c: 0.05 }); const p = timing({ targetCalls: 300, tokens: 300, method: 'plain' }); return [Math.round(p.ms), Math.round(s.ms), r2(p.ms / s.ms)]; }, expected: [1046, 578, 1.81] },
    { id: 'batch', compute: () => batchSpeedup({ alpha: 0.564, batches: [1, 32, 64, 128, 256] }).map((r) => [r.batch, r2(r.plainMs), r2(r.specMs), r2(r.speedup)]), expected: [[1, 3.49, 1.94, 1.8], [32, 4, 2.22, 1.8], [64, 4.52, 2.97, 1.52], [128, 5.57, 5.15, 1.08], [256, 7.67, 9.53, 0.81]] },
    { id: 'edit', compute: async () => { const tk = await loadRealTokenizer(); const r = await editLookup(); return [tk.encode(EDIT_TASK.source).length, r.tokens, r.passes, r.proposed, r.accepted, Math.round(r.tokensPerPass * 10) / 10]; }, expected: [117, 112, 35, 85, 77, 3.2] },
    { id: 'temperature', compute: () => { const t0 = withTemperature(new Float64Array([0.2, 0.5, 0.3]), 0); return [...t0]; }, expected: [0, 1, 0] },
  ],
};
