// Lesson #6 — Temperature and Top-p.

import { applyTemperature, topPFilter, sampleMany, softmax } from '../../engine/sampling.js';
import { FRUIT_LOGITS } from '../../engine/mock-llm/scenarios.js';

export default {
  id: 'temperature-top-p',
  topic: 6,
  title: 'Temperature and Top-p',
  track: 'llm',
  level: 'beginner',
  module: 2,
  minutes: 30,
  summary: 'Two dials that decide how the next token is picked: temperature reshapes the probabilities (sharper or flatter), top-p cuts off the unlikely tail. Together they trade predictability against variety.',
  objectives: [
    'Explain how temperature changes a probability distribution, including temperature 0.',
    'Apply top-p by hand: sort, accumulate, cut, renormalise.',
    'Choose sensible settings for extraction, chat and brainstorming tasks.',
    'Explain why the same prompt can give different answers — and when it shouldn’t.',
  ],
  prerequisites: ['orientation', 'transformer-architecture'],
  related: ['orientation', 'structured-outputs', 'hallucinations', 'reasoning-models', 'golden-datasets'],
  keyTerms: [
    { term: 'logit', definition: 'The raw score a model gives each possible next token before softmax.' },
    { term: 'softmax', definition: 'Turns a list of scores into probabilities that add up to 1: raise e to each score and divide by the total.' },
    { term: 'temperature', definition: 'A number that divides the logits before softmax. Below 1 makes likely tokens even likelier; above 1 spreads probability to unlikely tokens; 0 means always take the top token.' },
    { term: 'top-p', definition: 'Also called nucleus sampling: keep only the most likely tokens whose probabilities add up to at least p, then pick among them.' },
    { term: 'greedy decoding', definition: 'Always choosing the single most likely next token (what temperature 0 means).' },
    { term: 'seed', definition: 'A number that fixes the random draws, so the same settings give the same picks.' },
  ],
  checked: [],

  sections: {
    easyExample: [
      { type: 'p', text: 'Ask a model to **"Name a fruit"** many times. At [[temperature]] 0 it says "apple" every single time. Turn the temperature up and it starts to say "banana", "mango"… and occasionally even "dragon fruit".' },
      { type: 'p', text: '[[top-p|Top-p]] adds a guard rail: with top-p 0.9 the model only chooses among the most likely fruits that together make up 90% of the probability — rare oddities are never picked, however high the temperature.' },
      { type: 'callout', kind: 'reality', title: 'In reality', text: 'The model is choosing tokens, not whole words, and it does this at every step of an answer. A small change early in a sentence can send the rest of the answer in a different direction.' },
    ],
    whatIsIt: [
      { type: 'p', text: 'At each step the model gives every token in its vocabulary a score, a [[logit]]. [[softmax|Softmax]] turns scores into probabilities. Then the next token is **drawn at random** according to those probabilities — like spinning a wheel where each token’s slice is its probability.' },
      {
        type: 'table',
        caption: 'Probability of "apple" and "dragon fruit" for "Name a fruit" at different temperatures (illustrative scores from the course’s Mock LLM).',
        head: ['Temperature', '"apple"', '"dragon fruit"', 'Effect'],
        rows: [
          ['0', '100%', '0%', 'Always the top token (greedy)'],
          ['0.5', '61.5%', '0.02%', 'Sharper: the favourite dominates'],
          ['1', '36.6%', '0.61%', 'The model’s own distribution'],
          ['2', '22.3%', '2.87%', 'Flatter: unlikely tokens get a real chance'],
        ],
      },
      { type: 'label', kind: 'illustrative' },
      { type: 'p', text: 'Top-p then removes the tail: sort tokens from most to least likely, keep adding until the total reaches p, drop the rest, and rescale the survivors to add up to 1 again.' },
    ],
    whyNeeded: [
      { type: 'p', text: 'Always picking the single most likely token ([[greedy decoding]]) sounds safest, and for some tasks it is. But for open-ended writing it tends to produce bland, repetitive text — the most likely continuation of a sentence is often a cliché, and loops ("I think that I think that…") can appear. A little randomness makes text more natural and varied.' },
      { type: 'p', text: 'Too much randomness, though, lets low-probability tokens through — and one odd token early on can derail a whole answer. Temperature and top-p let you pick the balance for each task.' },
    ],
    predict: [
      {
        type: 'predict',
        question: 'You ask "Name a fruit" 100 times at temperature 1.5 with top-p 0.9. How often will the model say "dragon fruit"?',
        checkId: 'dragon-cut',
        options: [
          { text: 'About 2 times in 100 — its probability at temperature 1.5 is about 1.8%', explain: 'That would be true without top-p. But top-p 0.9 removes the least likely tokens before the draw.' },
          { text: 'Never', correct: true, explain: 'Right. At temperature 1.5 the 7 most likely fruits already make up 90% of the probability; dragon fruit is outside that nucleus, so it can’t be picked.' },
          { text: 'About 10 times — high temperature makes every fruit equally likely', explain: 'High temperature flattens the distribution but never makes it uniform, and top-p cuts the tail anyway.' },
        ],
      },
    ],
    underTheHood: [
      { type: 'p', text: 'Temperature T divides every logit before softmax:' },
      { type: 'math', formula: 'p_i = e^(z_i / T) / Σ_j e^(z_j / T)', explain: 'z_i is the logit of token i. Smaller T stretches the gaps between scores; larger T shrinks them.' },
      {
        type: 'worked',
        title: 'Temperature by hand: scores [2, 1, 0]',
        checkId: 'temp-hand',
        steps: [
          { text: 'T = 1: softmax([2, 1, 0]) = e² : e¹ : e⁰ = 7.389 : 2.718 : 1, divided by 11.107', value: '[0.665, 0.245, 0.090]' },
          { text: 'T = 0.5: softmax([4, 2, 0]) (scores doubled)', value: '[0.867, 0.117, 0.016]' },
          { text: 'T = 2: softmax([1, 0.5, 0]) (scores halved)', value: '[0.507, 0.307, 0.186]' },
        ],
        result: 'Low temperature → the top token takes almost everything; high temperature → probabilities even out.',
      },
      { type: 'p', text: '**Temperature 0** would mean dividing by zero, so it is defined as "always take the highest-scoring token". Top-p then works on the (temperature-adjusted) probabilities:' },
      {
        type: 'worked',
        title: 'Top-p by hand: p = 0.9',
        checkId: 'topp-hand',
        steps: [
          { text: 'Probabilities, sorted: [0.50, 0.30, 0.15, 0.05]' },
          { text: 'Running total: 0.50 → 0.80 → 0.95 (reached 0.9 at the 3rd token)', value: 'keep 3' },
          { text: 'Drop the 4th; renormalise: 0.50/0.95, 0.30/0.95, 0.15/0.95', value: '[0.526, 0.316, 0.158]' },
        ],
        result: 'The draw happens only among the 3 survivors.',
      },
      { type: 'p', text: '**Order matters:** temperature is applied first, then top-p. Higher temperature spreads probability out, so the same p keeps more tokens (at T = 1 top-p 0.9 keeps 6 fruits; at T = 1.5 it keeps 7).' },
      { type: 'callout', kind: 'note', title: 'Principle vs product', text: 'Providers differ: allowed ranges (often 0–2), default values, whether temperature 0 is exactly greedy, and extra options like top-k (keep the k most likely tokens). Some reasoning models fix or ignore these settings. Check your provider’s documentation.' },
      { type: 'callout', kind: 'reality', title: 'In reality', text: 'Even at temperature 0, real APIs are not always perfectly repeatable: requests are batched with others and floating-point arithmetic on GPUs can differ slightly, occasionally changing a close call between two tokens. Don’t build tests that assume byte-identical outputs from a hosted model.' },
    ],
    visual: [
      { type: 'p', text: 'Step through one draw, then move the sliders. Watch the bars sharpen or flatten with temperature, and watch top-p strike out the tail. The "20 draws" chart shows how often each fruit comes out at the current settings.' },
      { type: 'viz', id: 'sampling' },
    ],
    code: [
      { type: 'p', text: 'In the playground, `ai.chat` accepts `temperature`, `top_p` and `seed` just like real chat APIs.' },
      {
        type: 'playground',
        examples: [
          {
            id: 'temp-sweep',
            title: 'Sweep temperature and top-p',
            description: 'Count which fruits appear in 12 draws at each setting (4 settings × 12 = 48 calls, under the playground\u2019s 50-call limit).',
            code: `async function tally(temperature, top_p) {
  const counts = {};
  for (let seed = 1; seed <= 12; seed++) {
    const r = await ai.chat({ messages: [{ role: 'user', content: 'Name a fruit' }], temperature, top_p, seed });
    counts[r.content] = (counts[r.content] ?? 0) + 1;
  }
  return counts;
}
for (const [t, p] of [[0, 1], [0.7, 1], [1.5, 1], [1.5, 0.5]]) {
  console.log(\`temperature \${t}, top_p \${p}:\`, await tally(t, p));
}
`,
          },
          {
            id: 'temp-by-hand',
            title: 'Softmax with temperature, by hand',
            description: 'The same maths the model uses.',
            code: `function probabilities(logits, temperature) {
  if (temperature === 0) {                       // greedy: all probability on the top score
    const best = logits.indexOf(Math.max(...logits));
    return logits.map((_, i) => (i === best ? 1 : 0));
  }
  const scaled = logits.map((z) => z / temperature);
  const max = Math.max(...scaled);
  const exps = scaled.map((z) => Math.exp(z - max)); // subtracting max avoids overflow
  const sum = exps.reduce((a, b) => a + b, 0);
  return exps.map((e) => e / sum);
}
for (const t of [0, 0.5, 1, 2]) console.log('T =', t, probabilities([2, 1, 0], t).map((p) => p.toFixed(3)));
`,
          },
        ],
      },
      { type: 'p', text: '**Line by line** — one sampling step:' },
      {
        type: 'code',
        lang: 'javascript',
        code: `let probs = softmax(logits.map((z) => z / temperature));
const order = probs.map((p, i) => i).sort((a, b) => probs[b] - probs[a]);
let total = 0;
const kept = [];
for (const i of order) { kept.push(i); total += probs[i]; if (total >= topP) break; }
const token = drawFrom(kept, probs, rng());`,
        notes: [
          { line: 1, text: 'Temperature first: divide the logits, then softmax.' },
          { line: 2, text: 'Sort token indices from most to least likely.' },
          { line: 5, text: 'Keep adding tokens until their probabilities reach top-p — the token that crosses the line is kept.' },
          { line: 6, text: 'Renormalise the kept probabilities and draw one with a random number. A fixed seed makes the draw repeatable.' },
        ],
      },
    ],
    tradeoffs: [
      {
        type: 'table',
        head: ['Task', 'Typical settings', 'Why'],
        rows: [
          ['Extraction, classification, structured output', 'Temperature 0 (or very low)', 'You want the single most likely, consistent answer'],
          ['Support chat, Q&A, summaries', 'Low to moderate (e.g. 0.2–0.7)', 'Natural wording, but stay close to the facts'],
          ['Brainstorming, creative writing, many alternatives', 'Higher (e.g. 0.8–1.2), top-p ~0.9–0.95', 'Variety matters; top-p keeps out nonsense'],
        ],
      },
      { type: 'label', kind: 'illustrative' },
      { type: 'p', text: 'These are starting points, not rules — measure on your own examples. A common recommendation is to adjust temperature **or** top-p, not both at once, so you know which change had which effect.' },
    ],
    mistakes: [
      {
        type: 'list',
        items: [
          '**"Temperature 0 makes the model correct."** It makes it consistent. If the most likely answer is wrong, you get the wrong answer every time.',
          '**"High temperature makes it more creative and smarter."** It makes it more random. Past a point, quality drops and nonsense appears.',
          '**Expecting byte-identical outputs from a hosted model** at temperature 0 — small variations can still happen.',
          '**Testing a prompt once at temperature 1** and concluding it works. Sample several times or test at the temperature you will ship with.',
          '**Using high temperature for JSON or extraction** — one unlucky token breaks the structure ([Structured Outputs](#/lesson/structured-outputs)).',
        ],
      },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      {
        type: 'list',
        items: [
          'The next token is drawn at random from a probability distribution computed by softmax over logits.',
          'Temperature divides the logits: < 1 sharpens, > 1 flattens, 0 means always take the top token.',
          'Top-p keeps the smallest set of top tokens reaching probability p, then renormalises.',
          'Low temperature for extraction and facts, moderate for chat, higher (with top-p) for brainstorming — and measure.',
        ],
      },
    ],
  },

  exercises: [
    {
      id: 'temp-zero',
      type: 'predict',
      difficulty: 'easy',
      title: 'Temperature 0',
      task: 'You ask "Name a fruit" 10 times at temperature 0 (with different seeds). What happens?',
      expected: 'What the 10 answers look like.',
      options: [
        { text: '"Apple" all 10 times', correct: true, why: 'Temperature 0 is greedy: the top token every time, so the seed doesn’t matter.' },
        { text: 'A mix of fruits, mostly apple', why: 'That happens at moderate temperatures, not at 0.' },
        { text: 'A different fruit each time', why: 'That would need high randomness — the opposite of temperature 0.' },
      ],
      verify: () => {
        const m = sampleMany({ ...FRUIT_LOGITS, temperature: 0, n: 10, seed: 3 });
        return m.counts.apple === 10 ? '"Apple" all 10 times' : 'no';
      },
      hints: ['What does temperature 0 mean for the choice?'],
      solution: { explanation: 'Greedy decoding always takes the highest-probability token.' },
    },
    {
      id: 'temp-topp-count',
      type: 'calculate',
      difficulty: 'easy',
      title: 'How many tokens survive top-p?',
      task: 'Sorted probabilities are [0.50, 0.30, 0.15, 0.05]. With **top-p = 0.9**, how many tokens are kept?',
      expected: 'A whole number.',
      answer: 3,
      tolerance: 0,
      verify: () => topPFilter([0.5, 0.3, 0.15, 0.05], 0.9).kept.length,
      hints: ['Add probabilities from the top until the total reaches 0.9.', '0.50, then 0.80, then 0.95.'],
      solution: { explanation: 'The running total reaches 0.95 ≥ 0.9 at the third token, so **3** are kept.' },
    },
    {
      id: 'temp-high',
      type: 'calculate',
      difficulty: 'medium',
      title: 'Softmax at temperature 2',
      task: 'Logits are [2, 1, 0]. At **temperature 2**, what is the probability of the first token? Answer to 3 decimals.',
      expected: 'A probability.',
      answer: 0.507,
      tolerance: 0.002,
      verify: () => applyTemperature([2, 1, 0], 2)[0],
      hints: ['Divide each logit by 2: [1, 0.5, 0].', 'e¹ = 2.718, e^0.5 = 1.649, e⁰ = 1.', '2.718 / (2.718 + 1.649 + 1).'],
      solution: { explanation: '2.718 / 5.367 ≈ **0.507** (versus 0.665 at temperature 1).' },
    },
    {
      id: 'temp-design',
      type: 'design',
      difficulty: 'medium',
      title: 'Settings for two features',
      task: 'Acme builds (1) a feature that extracts the order number and product name from support emails into JSON, and (2) a tool that suggests 10 names for a new bike. Which settings fit best?',
      expected: 'One setting per feature.',
      options: [
        { text: '(1) temperature 0; (2) temperature ~1 with top-p ~0.9', correct: true, why: 'Extraction needs the single most likely, consistent answer; naming needs variety without nonsense.' },
        { text: '(1) temperature 1.5; (2) temperature 0', why: 'Backwards: high randomness risks broken JSON, and temperature 0 gives the same few names every time.' },
        { text: 'Temperature 0.7 for both — one setting is simpler', why: 'Possible, but each feature would be worse than with settings matched to its goal.' },
      ],
      hints: ['Which task needs consistency, and which needs variety?'],
      solution: { explanation: 'Match randomness to the goal: deterministic for extraction, varied (with a top-p guard) for brainstorming.' },
    },
    {
      id: 'temp-build',
      type: 'build',
      difficulty: 'hard',
      title: 'Write softmax with temperature',
      task: 'Write `applyTemperature(logits, T)`: for T = 0 return a one-hot array (1 at the first highest logit, 0 elsewhere); otherwise return softmax of logits / T. Subtract the maximum before exponentiating.',
      expected: 'applyTemperature([2, 1, 0], 2) ≈ [0.507, 0.307, 0.186]; applyTemperature([1, 3, 3], 0) = [0, 1, 0].',
      starter: `function applyTemperature(logits, T) {
  // your code here
}

console.log(applyTemperature([2, 1, 0], 2));
`,
      checkCode: `if (typeof applyTemperature !== 'function') ai.check('defines applyTemperature()', false, 'Define function applyTemperature(logits, T).');
else {
  const a = applyTemperature([2, 1, 0], 2);
  ai.checkClose('T = 2, first probability', a[0], 0.5065, 0.001);
  ai.checkClose('probabilities add up to 1', a.reduce((s, x) => s + x, 0), 1, 1e-9);
  ai.checkEqual('T = 0 is greedy (first max wins)', applyTemperature([1, 3, 3], 0), [0, 1, 0]);
  ai.check('stable for large logits', applyTemperature([1000, 999], 1).every(Number.isFinite), 'Subtract the max before Math.exp.');
}`,
      hints: ['Handle T === 0 first with indexOf(Math.max(...logits)).', 'scaled = logits.map((z) => z / T); m = Math.max(...scaled).', 'exps = scaled.map((z) => Math.exp(z - m)); divide by their sum.'],
      solution: {
        explanation: 'Greedy for 0; otherwise a numerically stable softmax of the scaled logits.',
        code: `function applyTemperature(logits, T) {
  if (T === 0) {
    const best = logits.indexOf(Math.max(...logits));
    return logits.map((_, i) => (i === best ? 1 : 0));
  }
  const scaled = logits.map((z) => z / T);
  const m = Math.max(...scaled);
  const exps = scaled.map((z) => Math.exp(z - m));
  const sum = exps.reduce((a, b) => a + b, 0);
  return exps.map((e) => e / sum);
}

console.log(applyTemperature([2, 1, 0], 2));
`,
      },
    },
    {
      id: 'temp-fix-topp',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'Fix the bug: top-p keeps too little',
      task: 'This top-p filter returns the indices to keep. With probabilities [0.5, 0.3, 0.15, 0.05] and p = 0.4 it keeps **nothing**, and with p = 0.9 it keeps only 2. Fix it so the token that makes the total reach p is kept.',
      expected: 'topP([0.5,0.3,0.15,0.05], 0.4) → [0]; topP(…, 0.9) → [0, 1, 2]; topP(…, 1) → all four.',
      starter: `function topP(probs, p) {
  const order = probs.map((_, i) => i).sort((a, b) => probs[b] - probs[a]);
  const kept = [];
  let total = 0;
  for (const i of order) {
    if (total + probs[i] > p) break;
    kept.push(i);
    total += probs[i];
  }
  return kept;
}

console.log(topP([0.5, 0.3, 0.15, 0.05], 0.9));
`,
      checkCode: `if (typeof topP !== 'function') ai.check('defines topP()', false, 'Keep the function name.');
else {
  const pr = [0.5, 0.3, 0.15, 0.05];
  ai.checkEqual('p = 0.4 keeps the top token', topP(pr, 0.4), [0]);
  ai.checkEqual('p = 0.9 keeps three', topP(pr, 0.9), [0, 1, 2]);
  ai.checkEqual('p = 1 keeps all four', topP(pr, 1).length, 4);
  ai.checkEqual('works on unsorted input', topP([0.1, 0.6, 0.3], 0.7), [1, 2]);
}`,
      hints: ['The check happens before adding the token — so the token that crosses p is thrown away.', 'Add the token first, then stop once the total has reached p. (Allow for floating-point: total >= p - 1e-12.)'],
      solution: {
        explanation: 'Keep the token, add its probability, and only then stop if the total has reached p. The nucleus always includes the token that crosses the threshold, so it is never empty.',
        code: `function topP(probs, p) {
  const order = probs.map((_, i) => i).sort((a, b) => probs[b] - probs[a]);
  const kept = [];
  let total = 0;
  for (const i of order) {
    kept.push(i);
    total += probs[i];
    if (total >= p - 1e-12) break;
  }
  return kept;
}

console.log(topP([0.5, 0.3, 0.15, 0.05], 0.9));
`,
      },
    },
  ],

  quiz: [
    {
      question: 'What does raising the temperature above 1 do?',
      options: [
        { text: 'Flattens the distribution, giving unlikely tokens more chance', correct: true, explain: 'Dividing logits by T > 1 shrinks the gaps between them.' },
        { text: 'Makes the model more accurate', explain: 'It makes the output more random, not more accurate.' },
        { text: 'Removes unlikely tokens', explain: 'That is what top-p does.' },
      ],
    },
    {
      question: 'Which settings suit extracting an order number into JSON?',
      options: [
        { text: 'Temperature 0 (or very low)', correct: true, explain: 'You want the single most likely, consistent output.' },
        { text: 'Temperature 1.5 with top-p 1', explain: 'High randomness risks wrong or malformed output.' },
        { text: 'It doesn’t matter', explain: 'Randomness can break structure and consistency.' },
      ],
    },
    {
      question: 'With top-p = 0.9, which tokens can be picked?',
      options: [
        { text: 'Any token with probability above 0.9', explain: 'Top-p is about a cumulative total, not a per-token threshold.' },
        { text: 'The smallest set of most-likely tokens whose probabilities add up to at least 0.9', correct: true, explain: 'Then the draw happens among them after renormalising.' },
        { text: 'The top 9 tokens', explain: 'That is top-k with k = 9.' },
      ],
    },
    {
      question: 'You test a prompt once at temperature 1 and it works. What should you conclude?',
      options: [
        { text: 'It will always work', explain: 'At temperature 1 the next run can take a different path.' },
        { text: 'Little — run it several times (or at your production settings) on several inputs', correct: true, explain: 'One random sample says little about the distribution of outputs.' },
        { text: 'It will work at any temperature', explain: 'Behaviour changes with temperature.' },
      ],
    },
  ],

  checks: [
    {
      id: 'table-temps',
      compute: () => [0, 0.5, 1, 2].map((T) => {
        const p = applyTemperature(FRUIT_LOGITS.logits, T);
        return [p[0], p[9]];
      }),
      expected: [[1, 0], [0.615, 0.0002], [0.366, 0.0061], [0.223, 0.0287]],
      tolerance: 0.0006,
    },
    {
      id: 'dragon-cut',
      compute: () => {
        const p = applyTemperature(FRUIT_LOGITS.logits, 1.5);
        const nucleus = topPFilter(p, 0.9);
        return [p[9], nucleus.kept.length, nucleus.kept.includes(9), sampleMany({ ...FRUIT_LOGITS, temperature: 1.5, topP: 0.9, n: 100, seed: 1 }).counts['dragon fruit']];
      },
      expected: [0.0176, 7, false, 0],
      tolerance: 0.0005,
    },
    {
      id: 'temp-hand',
      compute: () => [softmax([2, 1, 0]), applyTemperature([2, 1, 0], 0.5), applyTemperature([2, 1, 0], 2)],
      expected: [[0.665, 0.245, 0.09], [0.867, 0.117, 0.016], [0.507, 0.307, 0.186]],
      tolerance: 0.001,
    },
    { id: 'topp-hand', compute: () => topPFilter([0.5, 0.3, 0.15, 0.05], 0.9).probs.slice(0, 3), expected: [0.526, 0.316, 0.158], tolerance: 0.001 },
    { id: 'kept-by-temp', compute: () => [topPFilter(applyTemperature(FRUIT_LOGITS.logits, 1), 0.9).kept.length, topPFilter(applyTemperature(FRUIT_LOGITS.logits, 1.5), 0.9).kept.length], expected: [6, 7] },
  ],
};
