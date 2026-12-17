// Lesson #1 — Tokenization.

import { loadRealTokenizer } from '../../engine/tokenizer/real.js';
import { trainBPE, encodeWord, countPairs, TOY_CORPUS, END } from '../../engine/tokenizer/bpe.js';
import { allPassages } from '../acme/corpus.js';

const tk = () => loadRealTokenizer();

export default {
  id: 'tokenization',
  topic: 1,
  title: 'Tokenization',
  track: 'llm',
  level: 'beginner',
  module: 1,
  minutes: 30,
  summary: 'Models don’t read letters or words — they read tokens: chunks of text mapped to numbers. Tokens decide what a model costs, how much fits in its context, and why some tasks are oddly hard.',
  objectives: [
    'Explain what a token, a vocabulary and a token ID are.',
    'Estimate token counts and recognise what makes them higher (other languages, numbers, code, JSON).',
    'Describe how Byte-Pair Encoding builds a vocabulary by merging frequent pairs.',
    'Count and limit text in tokens rather than characters.',
  ],
  prerequisites: ['orientation'],
  related: ['embeddings', 'token-pricing', 'context-windows', 'transformer-architecture', 'prompt-caching'],
  keyTerms: [
    { term: 'token', definition: 'A chunk of text — a whole word, part of a word, a space plus a word, a digit group or a symbol — that a model reads and writes as one unit.' },
    { term: 'tokenizer', definition: 'The program that splits text into tokens and turns them into token IDs (and back).' },
    { term: 'vocabulary', definition: 'The fixed list of all tokens a tokenizer knows. Modern vocabularies have around 100,000 to 200,000 entries.' },
    { term: 'token ID', definition: 'The number a token has in the vocabulary. The model only ever sees these numbers.' },
    { term: 'Byte-Pair Encoding', definition: 'A way to build a vocabulary: start from single characters (or bytes) and repeatedly merge the most frequent neighbouring pair into a new token. Often shortened to BPE.' },
  ],
  checked: [{ subject: 'js-tiktoken (JavaScript example, o200k_base)', version: '1.0.21', date: '2026-12-17', source: 'Vendored package source (assets/vendor/js-tiktoken) — getEncoding export and token IDs verified by running it' }],

  sections: {
    easyExample: [
      { type: 'p', text: 'Read "unbelievable" slowly and you might split it into **un** + **believ** + **able** — pieces you recognise from other words like "undo", "believe" and "readable". That is exactly what a [[tokenizer]] does: it cuts text into familiar chunks called [[token|tokens]].' },
      { type: 'p', text: 'Models read tokens, not words — and providers bill per token. A rough rule of thumb for English is **about 4 characters per token** (roughly ¾ of a word).' },
      {
        type: 'callout',
        kind: 'reality',
        title: 'In reality',
        text: 'Each tokenizer has its own vocabulary, so the split depends on the model. OpenAI’s o200k_base tokenizer actually splits "unbelievable" into **un** + **bel** + **ievable**: three tokens, but not the pieces a human would pick. The pieces come from statistics, not grammar.',
      },
    ],
    whatIsIt: [
      { type: 'p', text: 'A [[tokenizer]] splits text into [[token|tokens]] from a fixed list called the [[vocabulary]]. Each token has a [[token ID]] — its position in that list. The model never sees letters; it sees a sequence of IDs.' },
      {
        type: 'table',
        caption: 'Real splits from the o200k_base tokenizer (· marks a space that belongs to the token).',
        head: ['Text', 'Tokens', 'Count'],
        rows: [
          ['Hello world', 'Hello | ·world', '2'],
          ['unbelievable', 'un | bel | ievable', '3'],
          ['Acme Cycles', 'Ac | me | ·Cy | cles', '4'],
          ['E1042', 'E | 104 | 2', '3'],
          ['🚲', '2 tokens of raw bytes', '2'],
        ],
      },
      {
        type: 'list',
        items: [
          '**Spaces are part of tokens.** " world" (with its space) is one token, different from "world".',
          '**Common words are one token; rare words are several.** "Acme" isn’t common enough to be a single token.',
          '**Numbers are split into digit groups** — "1234567" becomes 123 | 456 | 7 — which is one reason models can stumble on arithmetic.',
          '**Emoji and some scripts split into bytes.** The bicycle emoji is 4 bytes and becomes 2 tokens that are meaningless on their own.',
        ],
      },
    ],
    whyNeeded: [
      { type: 'p', text: 'A model needs a fixed list of inputs it can turn into numbers. Why not use words or letters?' },
      {
        type: 'table',
        head: ['Option', 'Problem'],
        rows: [
          ['Whole words', 'Infinite: new names, typos, codes like "E1042". Any word not in the list would be unreadable.'],
          ['Single characters', 'Always works, but sequences get very long — the model has to process ~4× more steps for the same text.'],
          ['Tokens (sub-words)', 'Common words stay whole, rare words are built from pieces, and anything can be spelled with bytes. The best of both.'],
        ],
      },
      { type: 'p', text: 'Tokens then matter in practice because **everything is measured in them**: price per million tokens ([Token Pricing](#/lesson/token-pricing)), the context window ([Context Windows](#/lesson/context-windows)), output limits (`max_tokens`) and speed (tokens per second).' },
    ],
    predict: [
      {
        type: 'predict',
        question: 'The greeting "Hello, how are you?" (19 characters) is translated into Hindi: "नमस्ते, आप कैसे हैं?" (20 characters). With the o200k_base tokenizer, which needs more tokens?',
        checkId: 'english-vs-hindi',
        options: [
          { text: 'About the same — the character counts are almost equal', explain: 'Character counts don’t decide token counts; how common the pieces are in the tokenizer’s training text does.' },
          { text: 'The English version', explain: 'English is the most common language in most tokenizers’ training data, so English words are usually single tokens.' },
          { text: 'The Hindi version', correct: true, explain: 'Right: 9 tokens versus 6. "नमस्ते" alone splits into four pieces. Less common scripts usually need more tokens — so the same message costs more and fills the context faster.' },
        ],
      },
    ],
    underTheHood: [
      { type: 'p', text: 'Most modern tokenizers use [[Byte-Pair Encoding]] (BPE). The vocabulary is **learned** from a big pile of text before the model is trained:' },
      {
        type: 'flow',
        steps: [
          { label: '1. Start small', detail: 'Every character (really: every byte) is a token.' },
          { label: '2. Count pairs', detail: 'Count every pair of neighbouring tokens in the training text.' },
          { label: '3. Merge', detail: 'The most frequent pair becomes one new token.' },
          { label: '4. Repeat', detail: 'Until the vocabulary reaches its target size (e.g. ~200,000).' },
        ],
      },
      {
        type: 'worked',
        title: 'BPE by hand on "low low lower"',
        checkId: 'bpe-low',
        steps: [
          { text: 'Split into characters, marking word ends with _: l o w _ (twice) and l o w e r _' },
          { text: 'Count neighbouring pairs (weighted by how often each word appears): "l o" 3, "o w" 3, "w _" 2, "w e" 1, "e r" 1, "r _" 1', value: 'tie: l o / o w' },
          { text: 'Merge 1: "l"+"o" (tie broken alphabetically)', value: 'lo' },
          { text: 'Merge 2: "lo"+"w" (now 3 times)', value: 'low' },
          { text: 'Merge 3: "low"+"_" (2 times)', value: 'low_' },
          { text: 'Encode "lower" with these merges', value: 'low | e | r | _' },
        ],
        result: 'Frequent words become single tokens ("low_"); rarer words ("lower") are built from pieces.',
      },
      { type: 'p', text: 'To **encode** new text, the tokenizer applies the learned merges in the same order. To **decode**, it looks up each ID and joins the pieces. Real tokenizers add two details:' },
      {
        type: 'list',
        items: [
          '**Bytes, not characters.** Text is first turned into UTF-8 bytes (256 possible values), so any text — emoji, any language, binary garbage — can always be encoded.',
          '**Pre-splitting.** A regular expression first splits text into rough chunks (words with their leading space, digit groups, punctuation), and merges never cross those chunks.',
        ],
      },
      {
        type: 'worked',
        title: 'Measuring the "4 characters per token" rule',
        checkId: 'chars-per-token',
        steps: [
          { text: 'All Acme Cycles passages in this course, tokenized with o200k_base' },
          { text: 'Characters per token', value: '≈ 4.7' },
          { text: 'Words per token', value: '≈ 0.8' },
        ],
        result: 'Close to the rule of thumb for plain English. Code, numbers, JSON and other languages usually need more tokens per character.',
      },
    ],
    visual: [
      { type: 'p', text: 'Type your own text to see real tokens and their IDs, then step through BPE learning its vocabulary on a toy corpus.' },
      { type: 'viz', id: 'tokenizer' },
    ],
    code: [
      { type: 'p', text: 'In the playground, `ai.tokenize(text)` returns real o200k_base tokens and `ai.countTokens(text)` their number.' },
      {
        type: 'playground',
        examples: [
          {
            id: 'tok-basics',
            title: 'See the tokens',
            description: 'Tokens, IDs and counts for a few kinds of text.',
            code: `for (const text of ['Hello world', 'unbelievable', 'E1042', '1234567', 'नमस्ते']) {
  const tokens = ai.tokenize(text);
  console.log(JSON.stringify(text), '→', tokens.length, 'tokens:', tokens.map((t) => \`\${t.text}(\${t.id})\`).join(' | '));
}
`,
          },
          {
            id: 'tok-json',
            title: 'Format changes the count',
            description: 'The same information as JSON and as plain text.',
            code: `const asJson = '{"name": "Asha", "email": "asha@example.com"}';
const asText = 'Name: Asha, email: asha@example.com';
console.log('JSON:', ai.countTokens(asJson), 'tokens');
console.log('Text:', ai.countTokens(asText), 'tokens');
// Quotes, braces and colons are tokens too.
`,
          },
          {
            id: 'tok-budget',
            title: 'Cut text to a token budget',
            description: 'Keep the first N tokens of a text — not the first N×4 characters.',
            code: `function firstTokens(text, maxTokens) {
  return ai.tokenize(text).slice(0, maxTokens).map((t) => t.text).join('');
}
const text = ai.documents.text('handbook');
const short = firstTokens(text, 20);
console.log(short);
console.log('tokens:', ai.countTokens(short));
`,
          },
        ],
      },
      { type: 'p', text: '**Run it for real (optional).** The same tokenizer is available from npm as js-tiktoken:' },
      {
        type: 'code',
        lang: 'javascript',
        readOnly: 'JavaScript — run locally (npm install js-tiktoken)',
        code: `import { getEncoding } from 'js-tiktoken';

const enc = getEncoding('o200k_base');
const ids = enc.encode('unbelievable');
console.log(ids);             // [373, 9880, 45794]
console.log(enc.decode(ids)); // "unbelievable"`,
        notes: [
          { line: 3, text: 'Load a tokenizer by name. Other model families publish their own tokenizers; counts will differ.' },
          { line: 4, text: 'Text → token IDs. These three numbers are all the model sees.' },
          { line: 6, text: 'IDs → text. Decoding all IDs gives back the original exactly.' },
        ],
      },
    ],
    tradeoffs: [
      {
        type: 'table',
        head: ['Choice', 'Trade-off'],
        rows: [
          ['Bigger vocabulary', 'Fewer tokens per text (cheaper, more fits in the context) but a bigger embedding table and rarer tokens that are seen less in training.'],
          ['Smaller vocabulary', 'A smaller model input layer, but longer sequences (slower, more expensive).'],
          ['JSON vs plain text', 'JSON is easy for code to read but costs more tokens (quotes, braces). Worth it when a program consumes the output ([Structured Outputs](#/lesson/structured-outputs)).'],
          ['English vs other languages', 'The same message can cost noticeably more in less-represented scripts — budget for it in multilingual apps.'],
        ],
      },
      { type: 'p', text: 'You don’t choose the tokenizer — it comes with the model. What you choose is how compactly you write prompts and how you count: **always count with the model’s own tokenizer** when cost or limits matter.' },
    ],
    mistakes: [
      {
        type: 'list',
        items: [
          '**Counting words or characters.** "4 characters per token" is only an average for English; budgets and limits must use real token counts.',
          '**Assuming all models tokenize the same way.** Counting with one provider’s tokenizer and paying another’s prices gives wrong estimates.',
          '**Cutting text by characters to fit a limit.** You may still exceed the token limit (especially for non-English text) or cut a multi-byte character in half. Cut by tokens.',
          '**Forgetting the hidden tokens.** Chat formats add a few tokens per message for roles and separators; tool definitions cost tokens too.',
          '**Expecting letter-level skills.** "How many r’s are in strawberry?" is hard for a model that sees tokens like "str" + "awberry", not letters.',
        ],
      },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      {
        type: 'list',
        items: [
          'Models read and write tokens — sub-word chunks with numeric IDs from a fixed vocabulary.',
          'BPE builds the vocabulary by repeatedly merging the most frequent neighbouring pair; working on bytes means any text can be encoded.',
          'English averages about 4 characters per token; numbers, code, JSON and many other languages need more.',
          'Cost, context limits, output limits and speed are all measured in tokens — count with the model’s own tokenizer.',
        ],
      },
    ],
  },

  exercises: [
    {
      id: 'tok-hello-world',
      type: 'predict',
      difficulty: 'easy',
      title: 'How many tokens?',
      task: 'How many o200k_base tokens is **"Hello world"**?',
      expected: 'The real token count.',
      options: [
        { text: '1', why: 'The two words are not merged into one token.' },
        { text: '2', correct: true, why: '"Hello" and " world" (with its leading space) are each one token.' },
        { text: '11', why: 'That is the number of characters. Common words are single tokens.' },
      ],
      verify: async () => String((await tk()).count('Hello world')),
      hints: ['Common English words are usually one token each.', 'The space belongs to the following word.'],
      solution: { explanation: '2 tokens: "Hello" + " world".' },
    },
    {
      id: 'tok-estimate',
      type: 'calculate',
      difficulty: 'easy',
      title: 'Estimate with the rule of thumb',
      task: 'Using the rule of thumb of 4 characters per token, roughly how many tokens is an English email of **2,000 characters**?',
      expected: 'An estimated token count.',
      answer: 500,
      tolerance: 0,
      verify: () => 2000 / 4,
      hints: ['Divide characters by characters-per-token.'],
      solution: { explanation: '2,000 ÷ 4 = **500** tokens — a quick estimate. For a budget or a bill, count with the real tokenizer.' },
    },
    {
      id: 'tok-pair-count',
      type: 'calculate',
      difficulty: 'medium',
      title: 'Count a BPE pair',
      task: 'The corpus is "low low lower", split into characters with _ marking word ends. How many times does the pair **"o" followed by "w"** appear (counting every occurrence in every word)?',
      inputs: 'l o w _ · l o w _ · l o w e r _',
      expected: 'A whole number.',
      answer: 3,
      tolerance: 0,
      verify: () => countPairs([{ symbols: ['l', 'o', 'w', END], count: 2 }, { symbols: ['l', 'o', 'w', 'e', 'r', END], count: 1 }]).get('o\u0000w'),
      hints: ['"low" appears twice and "lower" once.', 'Each of the three words contains "o w" exactly once.'],
      solution: { explanation: '"o w" appears once in each of the three words: **3**. It ties with "l o", which is why the tie-break rule matters.' },
    },
    {
      id: 'tok-acme-split',
      type: 'predict',
      difficulty: 'medium',
      title: 'Which text needs the most tokens?',
      task: 'Each of these is 5–6 characters. Which needs the **most** o200k_base tokens?',
      expected: 'The text with the highest real token count.',
      options: [
        { text: '" ships"', why: 'A common English word with its leading space: 1 token.' },
        { text: '"E1042"', correct: true, why: 'An error code is split into E | 104 | 2: 3 tokens. Codes, IDs and numbers are token-hungry.' },
        { text: '"world"', why: 'A very common word: 1 token.' },
      ],
      verify: async () => {
        const t = await tk();
        return ['" ships"', '"E1042"', '"world"'].sort((a, b) => t.count(JSON.parse(b)) - t.count(JSON.parse(a)))[0];
      },
      hints: ['Which of these would appear least often in ordinary text?'],
      solution: { explanation: '"E1042" — 3 tokens. Rare strings are built from smaller pieces.' },
    },
    {
      id: 'tok-build-merge',
      type: 'build',
      difficulty: 'hard',
      title: 'Write the BPE merge step',
      task: 'Write `mergePair(symbols, a, b)`: return a new array where every place `a` is directly followed by `b` is replaced by the single string `a + b`. Scan left to right; a merged pair is not reused.',
      inputs: 'An array of strings and two strings a, b.',
      expected: "mergePair(['l','o','w','l','o'], 'l', 'o') → ['lo','w','lo']; mergePair(['a','a','a'], 'a', 'a') → ['aa','a'].",
      starter: `function mergePair(symbols, a, b) {
  const out = [];
  // your code here
  return out;
}

console.log(mergePair(['l', 'o', 'w', 'l', 'o'], 'l', 'o'));
`,
      checkCode: `if (typeof mergePair !== 'function') ai.check('defines mergePair()', false, 'Define function mergePair(symbols, a, b).');
else {
  ai.checkEqual('merges every occurrence', mergePair(['l', 'o', 'w', 'l', 'o'], 'l', 'o'), ['lo', 'w', 'lo']);
  ai.checkEqual('does not reuse a merged symbol', mergePair(['a', 'a', 'a'], 'a', 'a'), ['aa', 'a']);
  ai.checkEqual('leaves other pairs alone', mergePair(['o', 'l'], 'l', 'o'), ['o', 'l']);
  ai.checkEqual('works on multi-letter symbols', mergePair(['lo', 'w', '_'], 'lo', 'w'), ['low', '_']);
}`,
      hints: ['Use a for loop with an index i so you can skip ahead.', 'If symbols[i] === a and symbols[i + 1] === b, push a + b and increase i by an extra 1.', 'Otherwise push symbols[i].'],
      solution: {
        explanation: 'Walk left to right; when the pair matches, emit the merged symbol and skip the second half so it isn’t used twice.',
        code: `function mergePair(symbols, a, b) {
  const out = [];
  for (let i = 0; i < symbols.length; i++) {
    if (i < symbols.length - 1 && symbols[i] === a && symbols[i + 1] === b) {
      out.push(a + b);
      i++; // skip the b we just used
    } else {
      out.push(symbols[i]);
    }
  }
  return out;
}

console.log(mergePair(['l', 'o', 'w', 'l', 'o'], 'l', 'o'));
`,
      },
    },
    {
      id: 'tok-fix-truncate',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'Fix the bug: the "token" limit is measured in characters',
      task: 'This function should return the start of `text` using **at most** `maxTokens` tokens — and exactly `maxTokens` when the text is longer. It uses the 4-characters rule instead, so Hindi text blows past the limit. Fix it.',
      inputs: 'Any text and a token limit.',
      expected: 'ai.countTokens(result) ≤ maxTokens, equal to it when the text is longer, and result is the beginning of text.',
      starter: `function truncateToTokens(text, maxTokens) {
  return text.slice(0, maxTokens * 4); // "about 4 characters per token"
}

console.log(truncateToTokens('नमस्ते, आप कैसे हैं? मैं ठीक हूँ, धन्यवाद।', 5));
`,
      checkCode: `if (typeof truncateToTokens !== 'function') ai.check('defines truncateToTokens()', false, 'Keep the function name.');
else {
  const hindi = 'नमस्ते, आप कैसे हैं? मैं ठीक हूँ, धन्यवाद।';
  const r1 = truncateToTokens(hindi, 5);
  ai.check('Hindi text stays within 5 tokens', ai.countTokens(r1) <= 5, \`got \${ai.countTokens(r1)} tokens\`);
  const doc = ai.documents.text('handbook');
  const r2 = truncateToTokens(doc, 30);
  ai.check('uses exactly 30 tokens of a long English text', ai.countTokens(r2) === 30, \`got \${ai.countTokens(r2)} tokens\`);
  ai.check('returns the beginning of the text', doc.startsWith(r2), 'The result should be a prefix of the input.');
  ai.checkEqual('short text is returned unchanged', truncateToTokens('Hi there', 50), 'Hi there');
}`,
      hints: ['You have ai.tokenize(text), which returns [{ id, text }].', 'Keep the first maxTokens tokens and join their text.'],
      solution: {
        explanation: 'Count in tokens: tokenize, keep the first maxTokens, and join their text. (For production, decode the kept IDs with the same tokenizer.)',
        code: `function truncateToTokens(text, maxTokens) {
  return ai.tokenize(text).slice(0, maxTokens).map((t) => t.text).join('');
}

console.log(truncateToTokens('नमस्ते, आप कैसे हैं? मैं ठीक हूँ, धन्यवाद।', 5));
`,
      },
    },
  ],

  quiz: [
    {
      question: 'What does the model actually receive as input?',
      options: [
        { text: 'The letters of the text', explain: 'Letters are turned into tokens first.' },
        { text: 'A sequence of token IDs (numbers)', correct: true, explain: 'Each token is looked up in the vocabulary and replaced by its ID.' },
        { text: 'The words of the text', explain: 'Many words are split into several tokens, and spaces are part of tokens.' },
      ],
    },
    {
      question: 'Why do modern tokenizers work on bytes rather than characters or words?',
      options: [
        { text: 'So that any text at all — any language, emoji, typos — can be encoded', correct: true, explain: 'With 256 byte values as the base, nothing is ever "unknown".' },
        { text: 'Because bytes are always cheaper than characters', explain: 'Bytes can actually mean more tokens (emoji become 2+). The benefit is coverage.' },
        { text: 'Because models can only multiply bytes', explain: 'Models work with vectors of numbers, not raw bytes; tokens are mapped to vectors.' },
      ],
    },
    {
      question: 'You must keep a prompt under 1,000 tokens. What is the safest way?',
      options: [
        { text: 'Keep it under 4,000 characters', explain: 'The 4-characters rule is an English average; other text can blow past the limit.' },
        { text: 'Count with the model’s own tokenizer', correct: true, explain: 'Only the model’s tokenizer gives the real count.' },
        { text: 'Keep it under 1,000 words', explain: 'English words average more than one token each, so this exceeds the limit.' },
      ],
    },
    {
      question: 'Why can a model struggle to count the letters in a word?',
      options: [
        { text: 'It sees tokens like "str" + "awberry", not individual letters', correct: true, explain: 'Letter-level questions need information the model never sees directly.' },
        { text: 'It deletes vowels to save tokens', explain: 'Nothing is deleted; tokenization is lossless (decoding gives back the exact text).' },
        { text: 'Counting is disabled in language models', explain: 'Nothing is disabled; the difficulty comes from tokens hiding individual letters.' },
      ],
    },
    {
      question: 'In BPE training, what becomes the next new token?',
      options: [
        { text: 'The longest word in the corpus', explain: 'Length doesn’t matter; frequency does.' },
        { text: 'The most frequent pair of neighbouring tokens', correct: true, explain: 'Each round merges the pair that appears most often.' },
        { text: 'A random pair', explain: 'BPE is deterministic: it always picks the most frequent pair.' },
      ],
    },
  ],

  checks: [
    {
      id: 'english-vs-hindi',
      compute: async () => {
        const t = await tk();
        return [t.count('Hello, how are you?'), t.count('नमस्ते, आप कैसे हैं?')];
      },
      expected: [6, 9],
    },
    {
      id: 'table-splits',
      compute: async () => {
        const t = await tk();
        return ['Hello world', 'unbelievable', 'Acme Cycles', 'E1042', '🚲', '1234567'].map((s) => t.tokenize(s).map((x) => x.text).join('|'));
      },
      expected: ['Hello| world', 'un|bel|ievable', 'Ac|me| Cy|cles', 'E|104|2', '�|�', '123|456|7'],
    },
    { id: 'unbelievable-ids', compute: async () => (await tk()).encode('unbelievable'), expected: [373, 9880, 45794] },
    {
      id: 'bpe-low',
      compute: () => {
        const r = trainBPE('low low lower', 3);
        return [r.merges.map((m) => m.a + m.b).join(','), encodeWord('lower', r.merges).join('|')];
      },
      expected: ['lo,low,low_', 'low|e|r|_'],
    },
    { id: 'toy-unbelievable', compute: () => encodeWord('unbelievable', trainBPE(TOY_CORPUS, 17).merges).join('|'), expected: 'un|believ|able_' },
    {
      id: 'chars-per-token',
      compute: async () => {
        const t = await tk();
        const text = allPassages().map((p) => p.text).join(' ');
        const n = t.count(text);
        return [text.length / n, text.split(/\s+/).length / n];
      },
      expected: [4.7, 0.8],
      tolerance: 0.05,
    },
    {
      id: 'json-vs-text',
      compute: async () => {
        const t = await tk();
        return [t.count('{"name": "Asha", "email": "asha@example.com"}'), t.count('Name: Asha, email: asha@example.com')];
      },
      expected: [15, 11],
    },
  ],
};
