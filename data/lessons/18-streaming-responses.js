// Lesson #100 — Streaming Responses.

import { servingSetup } from '../../engine/serving/setup.js';
import { tokenTimeline, storeRequest, visibleAt, sentenceRelease, cancelAt, streamReport, sseEvents, argumentFragments, partialJsonParses, parseSSE, networkChunks, ORDER_QUESTION } from '../../engine/serving/streaming.js';

const setup = async () => {
  const s = await servingSetup();
  return { ...s, tl: tokenTimeline(s.llm, storeRequest(), s.pieces) };
};
const toolSetup = async () => {
  const s = await servingSetup();
  return { ...s, tl: tokenTimeline(s.llm, storeRequest({ question: ORDER_QUESTION, tools: true }), s.pieces) };
};
const r0 = (x) => Math.round(x);
const r1 = (x) => Math.round(x * 10) / 10;

export default {
  id: 'streaming-responses',
  topic: 100,
  title: 'Streaming Responses',
  track: 'system-design',
  level: 'advanced',
  module: 18,
  minutes: 30,
  summary: 'Streaming sends an answer token by token while it is being generated, so the first words appear in a few hundred milliseconds instead of after the whole answer. This lesson follows one answer from the server to the screen: the server-sent events format (OpenAI-compatible chunks as vLLM sends them, and Anthropic\u2019s Messages events), network chunks that cut through events and characters, the parser that puts them back together, tool-call arguments that arrive as JSON fragments, errors in the middle of a stream, stopping early, and what streaming means for output checks.',
  objectives: [
    'Explain what streaming changes (when text appears) and what it does not (how long generation takes).',
    'Read the server-sent events wire format and parse it correctly across network chunks and multi-byte characters.',
    'Handle streamed tool calls, mid-stream errors, cancellation and output checks.',
  ],
  prerequisites: ['kv-cache', 'tool-calling'],
  related: ['time-to-first-token', 'throughput-vs-latency', 'vllm', 'structured-outputs', 'output-validation', 'content-moderation'],
  keyTerms: [
    { term: 'streaming', definition: 'Sending the answer in pieces as it is generated, over one open HTTP response, instead of in one body at the end.' },
    { term: 'server-sent events', definition: 'A text format for a stream of events over HTTP (media type text/event-stream): lines such as "event:" and "data:", each event ended by a blank line. Often shortened to SSE.' },
    { term: 'delta', definition: 'One small piece of the answer inside a streamed event, such as a few characters of text, to append to what arrived before.' },
    { term: 'network chunk', definition: 'A piece of bytes as it arrives from the network. Its boundaries have nothing to do with events: a chunk can end in the middle of an event or of a character.' },
    { term: 'UTF-8', definition: 'The usual text encoding: characters take 1 to 4 bytes. "₹" takes 3, so a chunk can end after the first 1 or 2 of them.' },
    { term: 'backpressure', definition: 'When the reader is slower than the writer, data piles up in buffers. A browser or server must slow the writer down or buffer.' },
  ],
  checked: [
    { subject: 'Server-sent events (WHATWG HTML Living Standard, §9.2)', version: 'Living Standard', date: '2026-12-21', source: 'html.spec.whatwg.org/multipage/server-sent-events.html (stored copy)' },
    { subject: 'Anthropic Messages streaming events', version: 'Claude API docs', date: '2026-12-21', source: 'platform.claude.com/docs/en/build-with-claude/streaming' },
    { subject: 'OpenAI-compatible streaming as vLLM sends it', version: 'vLLM 0.35.0', date: '2026-12-21', source: 'github.com/vllm-project/vllm, v0.35.0: vllm/entrypoints/openai/chat_completion/serving.py; examples/basic/online_serving/openai_chat_completion_client.py' },
  ],

  sections: {
    easyExample: [
      { type: 'p', text: 'Show the answer word by word as it is generated, instead of making the user wait for the whole thing.' },
      { type: 'p', text: 'A friend telling you a story does not stay silent for a minute and then say the whole story at once. You hear the first sentence while they are still thinking of the third. Streaming does the same with a model\u2019s answer.' },
    ],
    whatIsIt: [
      { type: 'p', text: 'A model writes its answer one token at a time (see [KV Cache](#/lesson/kv-cache)). With [[streaming]], the server sends each new piece as soon as it exists, over one HTTP response that stays open. The usual format is [[server-sent events]]: plain text, one event after another, each ended by a blank line. Each event carries a [[delta]], a few characters to append to what is already on screen.' },
      { type: 'worked', title: 'Reading two events by hand', checkId: 'sse-hand', steps: [
        { text: 'Bytes received', value: 'data: {"t":"The"}↵↵data: {"t":" City"}↵↵' },
        { text: 'Cut into lines; a blank line ends an event', value: '2 events' },
        { text: 'Strip "data:" and one space, parse the JSON', value: '{"t":"The"}, {"t":" City"}' },
        { text: 'Append each delta', value: '"The City"' },
      ], result: 'Two events, two deltas, "The City" on screen. A real stream is the same, a hundred times over.' },
      { type: 'p', text: 'Two wire formats are common. **OpenAI-compatible** servers (vLLM serves this one) send `data: {...}` lines whose JSON holds `choices[0].delta.content`, then a final chunk with a `finish_reason`, then `data: [DONE]`. **Anthropic\u2019s Messages API** sends named events (`event: content_block_delta`) of several types, in a fixed order from `message_start` to `message_stop`. The text arrives the same way in both: as small deltas to append.' },
    ],
    whyNeeded: [
      { type: 'list', items: [
        '**The wait users feel.** The store assistant\u2019s 97-token answer (simulated by the Mock LLM) takes 2,370 ms to generate. Without streaming, the screen is empty for all 2,370 ms; with streaming, the first word appears at 273 ms and 20 words are readable by 841 ms.',
        '**Long answers.** Some requests take minutes. A connection that sends nothing for that long can be closed by a proxy or a timeout; a stream keeps sending. Anthropic\u2019s SDKs require streaming for requests with large `max_tokens` for this reason.',
        '**Stopping early.** A user who sees the answer going wrong can press Stop. Stopping at 1 s in the example leaves 62 of the 97 tokens ungenerated.',
        '**Agents and tools.** Long, multi-step work can show progress (which tool is running) instead of a spinner.',
      ] },
      { type: 'callout', kind: 'note', title: 'What streaming does not do', text: 'The last token still arrives at 2,370 ms. Streaming changes when text appears, not how long the model takes. Making generation itself faster is the subject of the rest of this module.' },
    ],
    predict: [
      { type: 'predict', question: 'A client reads the stream with a quick shortcut: decode each network chunk on its own, split it on blank lines, and JSON.parse every "data:" line. Network chunks are 200 to 1,400 bytes. Does the user see the whole answer?', checkId: 'naive', options: [
        { text: 'No: words go missing, because events cut by a chunk boundary fail to parse and are dropped', correct: true, explain: 'In the lesson\u2019s run, 20 of 100 events are lost and the screen shows "The 300 costs ₹,500 and is stock in all three sizes".' },
        { text: 'Yes: each event is much smaller than a chunk, so none is ever cut', explain: 'Chunk boundaries fall anywhere, including inside an event, whatever the sizes.' },
        { text: 'No: nothing appears until the stream ends', explain: 'Most events still parse; the answer appears with holes in it.' },
      ] },
    ],
    underTheHood: [
      { type: 'p', text: '**1. One answer, streamed or not.** The question "How much is the City 300 and how long does delivery take?" to Acme\u2019s store assistant (Mock LLM: about 250 ms before the first token, then about 22 ms per token).' },
      { type: 'label', kind: 'simulated' },
      { type: 'table', caption: 'When text appears on screen.', head: ['', 'Not streamed', 'Streamed'], rows: [
        ['First word', '2,370 ms', '273 ms'],
        ['First 20 words', '2,370 ms', '841 ms'],
        ['Whole answer (97 tokens)', '2,370 ms', '2,370 ms'],
      ] },
      { type: 'p', text: '**2. The wire.** Streaming has a cost in bytes: each delta is wrapped in its own JSON. The 384 bytes of answer text become 100 events and 16,643 bytes in the OpenAI-compatible format, or 103 events and 12,190 bytes as Anthropic events (which repeat less per event). That is rarely a problem, but it explains why a stream is not "just the text".' },
      { type: 'code', lang: 'text', code: `data: {"id":"chatcmpl-demo","object":"chat.completion.chunk","choices":[{"index":0,"delta":{"role":"assistant","content":""},"finish_reason":null}]}

data: {"id":"chatcmpl-demo","object":"chat.completion.chunk","choices":[{"index":0,"delta":{"content":"The"},"finish_reason":null}]}

data: {"id":"chatcmpl-demo","object":"chat.completion.chunk","choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}

data: [DONE]`, notes: [{ line: 1, text: 'vLLM\u2019s first chunk carries the role and empty content.' }, { line: 5, text: 'The last content chunk carries the finish reason.' }, { line: 7, text: 'The end marker. Usage comes in an extra chunk only if the request asks for it (stream_options include_usage).' }] },
      { type: 'code', lang: 'text', code: `event: message_start
data: {"type":"message_start","message":{"id":"msg_demo","role":"assistant","content":[],"usage":{"input_tokens":47,"output_tokens":1}}}

event: content_block_delta
data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"The"}}

event: message_delta
data: {"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":97}}

event: message_stop
data: {"type":"message_stop"}`, notes: [{ line: 4, text: 'content_block_start, ping and content_block_stop events surround the deltas (not shown).' }, { line: 7, text: 'Usage in message_delta is cumulative: the last value is the total.' }] },
      { type: 'p', text: '**3. Network chunks do not respect events.** TCP delivers bytes in [[network chunk]]s of whatever size the network chose. Cutting the OpenAI-style stream into 21 chunks of 200 to 1,400 bytes, a correct parser recovers all 100 events and the exact answer. The naive parser from the prediction recovers 80, fails on 40 fragments and loses 76 characters: "The 300 costs ₹,500 and is stock in all three sizes".' },
      { type: 'p', text: 'A correct parser follows the standard: keep a text buffer across chunks; cut complete lines only (a line may end in CRLF, LF or CR); ignore lines starting with ":"; "data:" lines (one leading space removed) accumulate, joined by newlines; a blank line dispatches the event; an unfinished event at the end is discarded. Text must be decoded as a stream too: "₹" is 3 bytes in [[UTF-8]] (226, 130, 185), and decoding a chunk that ends after the first two of them gives "��38,500" instead of "₹38,500". `new TextDecoder().decode(bytes, { stream: true })` keeps the incomplete bytes for the next chunk.' },
      { type: 'p', text: '**4. Tool calls stream as JSON fragments.** When the model calls `get_order`, its arguments arrive as 20 fragments of `{"order_id":"AC-10422","include":["status","items","delivery_estimate"]}`. Only 1 of the 20 growing prefixes is valid JSON: the complete one. Append the fragments and parse once the block ends (`content_block_stop` for Anthropic, the `finish_reason` chunk for OpenAI-style streams). The same holds for [structured outputs](#/lesson/structured-outputs): a half-received JSON object is not an object yet.' },
      { type: 'p', text: '**5. Errors and stopping.** By the time a stream starts, the HTTP status (200) has already been sent, so a failure in the middle arrives as an event: Anthropic sends an `error` event such as `overloaded_error`. Keep what was shown, mark the answer as incomplete and offer a retry. To stop, abort the request (in JavaScript, an `AbortController`); the server can then stop generating. Whether tokens generated before the stop are billed depends on the provider.' },
      { type: 'p', text: '**6. Streaming and output checks.** A word on screen cannot be taken back. If replies must pass a check first ([Output Validation](#/lesson/output-validation), [Content Moderation](#/lesson/content-moderation)), release text one sentence at a time after checking it. In the example the first sentence is complete at 622 ms, so the first words appear at 622 ms instead of 273 ms: a delay, but still far better than 2,370 ms.' },
      { type: 'callout', kind: 'reality', title: 'In reality', text: 'Browsers have an `EventSource` class for SSE, but it only makes GET requests, so chat clients usually read the stream from `fetch` themselves, as below. Official SDKs parse streams for you and give you text deltas or events; use them where you can. Proxies and load balancers that buffer responses can make a stream arrive all at once at the end: disable response buffering for streaming routes.' },
    ],
    visual: [
      { type: 'p', text: 'Switch between streamed and not streamed, the two wire formats, and the correct and naive parsers. Each step is one network chunk.' },
      { type: 'viz', id: 'streaming-responses' },
    ],
    code: [
      { type: 'p', text: '`ai.tokenTimeline(params)` runs one Mock LLM request (one counted call) and returns when each token appears; `ai.sseEvents(tl, { format })` builds the wire events; `ai.networkChunks(text)`, `ai.parseSSE(chunks)`, `ai.naiveParse(chunks)` and `ai.accumulateStream(events, format)` take them apart again.' },
      { type: 'playground', examples: [
        { id: 'stream-timeline', title: 'When words appear', description: 'Streamed and not streamed, from one answer.', code: `const tl = ai.tokenTimeline(ai.storeRequest());
console.log('tokens', tl.tokens.length, 'first token', tl.ttft, 'ms, last', tl.total, 'ms');
console.log('first word, streamed:', Math.round(ai.visibleAt(tl, { words: 1 })), 'ms');
console.log('20 words, streamed:', Math.round(ai.visibleAt(tl, { words: 20 })), 'ms');
console.log('anything, not streamed:', ai.visibleAt(tl, { streaming: false }), 'ms');
` },
        { id: 'stream-wire', title: 'The wire', description: 'Both formats, and their size.', code: `const tl = ai.tokenTimeline(ai.storeRequest());
for (const format of ['openai', 'anthropic']) {
  const events = ai.sseEvents(tl, { format });
  const wire = events.map((e) => e.text).join('');
  console.log(format, events.length, 'events,', new TextEncoder().encode(wire).length, 'bytes');
  console.log(wire.slice(0, 300));
}
` },
        { id: 'stream-parse', title: 'Chunks and parsers', description: 'The correct parser and the naive one on the same chunks.', code: `const tl = ai.tokenTimeline(ai.storeRequest());
const wire = ai.sseEvents(tl).map((e) => e.text).join('');
const chunks = ai.networkChunks(wire);
const good = ai.accumulateStream(ai.parseSSE(chunks));
const bad = ai.accumulateStream(ai.naiveParse(chunks).events);
console.log(chunks.length, 'chunks');
console.log('correct:', good.text === tl.response.content);
console.log('naive:  ', bad.text);
` },
      ] },
      { type: 'p', text: 'Reading an OpenAI-compatible stream (for example from a vLLM server) with `fetch` in JavaScript, using the same rules as the course\u2019s parser:' },
      { type: 'code', lang: 'js', code: `const res = await fetch('http://localhost:8000/v1/chat/completions', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ model, messages, stream: true }),
  signal: controller.signal,
});
const reader = res.body.getReader();
const decoder = new TextDecoder();
let buffer = '';
for (;;) {
  const { value, done } = await reader.read();
  if (done) break;
  buffer += decoder.decode(value, { stream: true });
  let end;
  while ((end = buffer.indexOf('\\n\\n')) >= 0) {
    const event = buffer.slice(0, end);
    buffer = buffer.slice(end + 2);
    const data = event.split('\\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trimStart()).join('\\n');
    if (data === '[DONE]') return;
    const delta = JSON.parse(data).choices[0]?.delta?.content;
    if (delta) showOnScreen(delta);
  }
}`, notes: [{ line: 5, text: 'controller = new AbortController(); controller.abort() is the Stop button.' }, { line: 13, text: 'stream: true keeps a cut multi-byte character for the next chunk.' }, { line: 15, text: 'Only complete events (ended by a blank line) leave the buffer. vLLM ends events with \\n\\n; a general parser also accepts CR and CRLF.' }] },
      { type: 'code', lang: 'python', readOnly: 'Python — read-only, run locally (vLLM 0.35.0 examples/basic/online_serving/openai_chat_completion_client.py)', code: `from openai import OpenAI

client = OpenAI(api_key="EMPTY", base_url="http://localhost:8000/v1")
model = client.models.list().data[0].id

chat_completion = client.chat.completions.create(
    messages=messages,
    model=model,
    stream=True,
)
for c in chat_completion:
    print(c)`, notes: [{ line: 3, text: 'The official OpenAI client pointed at a vLLM server.' }, { line: 11, text: 'Each c is one parsed chunk; the SDK does the SSE parsing.' }] },
    ],
    tradeoffs: [
      { type: 'table', head: ['Choice', 'Gain', 'Cost'], rows: [
        ['Stream', 'First words in about the time to first token; can stop early', 'More client code; errors arrive mid-stream; more bytes on the wire'],
        ['Do not stream', 'One JSON body, simplest code', 'The user waits for the whole answer'],
        ['Stream, release by sentence after a check', 'Checks see whole sentences before users do', 'First words wait for the end of the first sentence'],
        ['Stream tool-call arguments', 'Show that a tool call is coming', 'Arguments are unusable until complete'],
        ['SDK stream helpers', 'Parsing done for you', 'Less control over raw events'],
      ] },
    ],
    mistakes: [
      { type: 'list', items: [
        '**Parsing each network chunk on its own.** 20 of 100 events lost in the lesson\u2019s run. Buffer until a blank line.',
        '**Decoding each chunk without `{ stream: true }`.** A cut "₹" becomes "��".',
        '**Parsing tool arguments before the block ends.** 19 of 20 prefixes are not valid JSON.',
        '**Treating HTTP 200 as success.** Errors can arrive as events after the stream started.',
        '**A buffering proxy in front of the server.** The whole stream arrives at the end, as if it were not streamed.',
        '**Assuming streaming made generation faster.** The last token arrives at the same time.',
      ] },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      { type: 'list', items: [
        'Streaming sends tokens as they are generated: first words after the time to first token (273 ms here) instead of after the whole answer (2,370 ms).',
        'Server-sent events: "data:" lines, events ended by a blank line; OpenAI-compatible chunks end with [DONE], Anthropic events with message_stop.',
        'Network chunks cut through events and characters: buffer lines, decode UTF-8 as a stream, dispatch on blank lines.',
        'Tool-call arguments arrive as JSON fragments: parse when the block ends.',
        'Errors can arrive mid-stream; Stop aborts the request; output checks need sentence buffering.',
      ] },
    ],
  },

  exercises: [
    {
      id: 'stream-easy-earlier',
      type: 'calculate',
      difficulty: 'easy',
      title: 'How much sooner?',
      task: 'Not streamed, the first word appears at 2,370 ms. Streamed, it appears at 273 ms (rounded). How many milliseconds sooner does the user see something?',
      expected: 'Milliseconds.',
      answer: 2097,
      tolerance: 1,
      verify: async () => { const { tl } = await setup(); return Math.round(tl.total - visibleAt(tl, { words: 1 })); },
      hints: ['2,370 − 273.'],
      solution: { explanation: '2,370 − 273 = **2,097 ms** sooner. The whole answer still arrives at 2,370 ms.' },
    },
    {
      id: 'stream-easy-blank',
      type: 'predict',
      difficulty: 'easy',
      title: 'Where does an event end?',
      task: 'In a server-sent events stream, what marks the end of one event?',
      expected: 'One option.',
      options: [
        { text: 'A blank line', correct: true, why: 'The standard dispatches the buffered event when it reads an empty line.' },
        { text: 'The end of each network chunk', why: 'Chunks have nothing to do with events.' },
        { text: 'A closing brace }', why: 'The data can be anything, including several lines; only the blank line counts.' },
      ],
      verify: () => (parseSSE([new TextEncoder().encode('data: a\n\ndata: b\n')]).length === 1 ? 'A blank line' : 'The end of each network chunk'),
      hints: ['What separates the events in the worked example?'],
      solution: { explanation: 'A blank line. Without it, the last event is never dispatched: an unfinished event at the end of the stream is discarded.' },
    },
    {
      id: 'stream-medium-overhead',
      type: 'calculate',
      difficulty: 'medium',
      title: 'Bytes on the wire',
      task: 'The OpenAI-style stream of the 384-byte answer is 16,643 bytes. How many bytes travel per byte of answer text? (one decimal)',
      expected: 'A ratio.',
      answer: 43.3,
      tolerance: 0.05,
      verify: async () => { const { tl, pieces } = await setup(); const r = streamReport(tl, { format: 'openai', pieces }); return r1(r.bytes / r.textBytes); },
      hints: ['16,643 ÷ 384.'],
      solution: { explanation: '16,643 / 384 ≈ **43.3**. Each event repeats the id, object type and model, and wraps a few characters of text in JSON. Compression on the connection shrinks this a lot.' },
    },
    {
      id: 'stream-medium-tool',
      type: 'design',
      difficulty: 'medium',
      title: 'When to run the tool',
      task: 'A streamed answer contains a tool call whose arguments arrive in 20 fragments. When should the client JSON.parse the arguments and run the tool?',
      expected: 'One option.',
      options: [
        { text: 'After the tool-call block ends (content_block_stop, or the finish_reason chunk)', correct: true, why: 'Only the complete string is valid JSON.' },
        { text: 'After every fragment, running the tool as soon as parsing succeeds', why: 'A prefix could parse by accident (for example a complete number before more digits arrive) and run the tool with wrong arguments.' },
        { text: 'After the first fragment, to save time', why: '"{\\"order_id\\"" is not JSON.' },
      ],
      verify: async () => { const { tl, pieces } = await toolSetup(); const p = partialJsonParses(argumentFragments(tl.response.tool_calls[0].arguments, pieces)); return p.parsed === 1 ? 'After the tool-call block ends (content_block_stop, or the finish_reason chunk)' : 'After the first fragment, to save time'; },
      hints: ['How many of the growing prefixes parse?'],
      solution: { explanation: 'Wait for the end of the block. In the lesson\u2019s example only 1 of 20 prefixes parses: the whole thing.' },
    },
    {
      id: 'stream-fix-lines',
      type: 'fix-bug',
      difficulty: 'medium',
      title: 'A parser that forgets',
      task: '`parseData(chunks)` should return the data of every event in a stream that arrives as several strings. It splits each chunk into events on its own, so an event cut by a chunk boundary is lost. Fix it so it keeps the unfinished part for the next chunk.',
      expected: 'parseData(["data: a\\n\\nda", "ta: b\\n\\n"]) → ["a", "b"].',
      starter: `function parseData(chunks) {
  const out = [];
  for (const chunk of chunks) {
    for (const event of chunk.split('\\n\\n')) {
      if (event.startsWith('data: ')) out.push(event.slice(6));
    }
  }
  return out;
}

console.log(parseData(['data: a\\n\\nda', 'ta: b\\n\\n']));
`,
      checkCode: `ai.checkEqual('cut event', parseData(['data: a\\n\\nda', 'ta: b\\n\\n']), ['a', 'b']);
ai.checkEqual('unfinished last event is dropped', parseData(['data: x\\n\\ndata: y']), ['x']);
const tl = ai.tokenTimeline(ai.storeRequest());
const wire = ai.sseEvents(tl).map((e) => e.text).join('');
const chunks = ai.networkChunks(wire).map((b) => new TextDecoder().decode(b));
const wanted = ai.parseSSE(ai.networkChunks(wire)).map((e) => e.data);
ai.checkEqual('the real stream: every event', parseData(chunks).length, wanted.length);`,
      hints: ['Keep a buffer string outside the loop.', 'Add each chunk to the buffer, take out complete events (ending in a blank line) and keep the rest.'],
      solution: {
        code: `function parseData(chunks) {
  const out = [];
  let buffer = '';
  for (const chunk of chunks) {
    buffer += chunk;
    let end;
    while ((end = buffer.indexOf('\\n\\n')) >= 0) {
      const event = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      if (event.startsWith('data: ')) out.push(event.slice(6));
    }
  }
  return out;
}

console.log(parseData(['data: a\\n\\nda', 'ta: b\\n\\n']));
`,
        explanation: 'The buffer carries the cut "da" into the next chunk, where it becomes "data: b". Whatever is left in the buffer at the end never got its blank line and is dropped, as the standard says. (Decoding the chunks to strings first is safe here because the check decodes each chunk; with real bytes, decode with { stream: true }.)',
      },
    },
    {
      id: 'stream-build-reader',
      type: 'build',
      difficulty: 'hard',
      title: 'Read the bytes',
      task: 'Write `readAnswer(chunks)`: chunks are Uint8Arrays of an OpenAI-style stream. Decode them as a stream, cut complete events, skip "data: [DONE]", JSON.parse the rest and join every `choices[0].delta.content`. It must return exactly the answer, ₹ signs included.',
      expected: 'readAnswer(chunks) === tl.response.content for the lesson\u2019s answer, also with tiny 7-byte chunks.',
      starter: `function readAnswer(chunks) {
  let text = '';
  for (const c of chunks) {
    for (const event of new TextDecoder().decode(c).split('\\n\\n')) {
      try { text += JSON.parse(event.slice(6)).choices[0].delta.content ?? ''; } catch {}
    }
  }
  return text;
}

const tl = ai.tokenTimeline(ai.storeRequest());
const wire = ai.sseEvents(tl).map((e) => e.text).join('');
console.log(readAnswer(ai.networkChunks(wire)));
`,
      checkCode: `const tl = ai.tokenTimeline(ai.storeRequest());
const wire = ai.sseEvents(tl).map((e) => e.text).join('');
ai.checkEqual('normal chunks', readAnswer(ai.networkChunks(wire)), tl.response.content);
ai.checkEqual('7-byte chunks', readAnswer(ai.networkChunks(wire, { min: 7, max: 7 })), tl.response.content);
ai.check('the ₹ survives', readAnswer(ai.networkChunks(wire, { min: 1, max: 3 })).includes('₹38,500'));`,
      hints: ['One TextDecoder for the whole stream, with { stream: true }.', 'A buffer; take out text up to each "\\n\\n".', 'Skip [DONE]; use ?? \'\' when a chunk has no content.'],
      solution: {
        code: `function readAnswer(chunks) {
  const decoder = new TextDecoder();
  let buffer = '';
  let text = '';
  for (const c of chunks) {
    buffer += decoder.decode(c, { stream: true });
    let end;
    while ((end = buffer.indexOf('\\n\\n')) >= 0) {
      const event = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      const data = event.split('\\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trimStart()).join('\\n');
      if (!data || data === '[DONE]') continue;
      text += JSON.parse(data).choices[0]?.delta?.content ?? '';
    }
  }
  return text;
}

const tl = ai.tokenTimeline(ai.storeRequest());
const wire = ai.sseEvents(tl).map((e) => e.text).join('');
console.log(readAnswer(ai.networkChunks(wire)));
`,
        explanation: 'Two buffers do the work: the decoder keeps incomplete UTF-8 bytes, and the string buffer keeps incomplete events. With 1- to 3-byte chunks almost every "₹" is cut, and the answer still comes out exact.',
      },
    },
    {
      id: 'stream-hard-stop',
      type: 'calculate',
      difficulty: 'hard',
      title: 'Press Stop',
      task: 'The user presses Stop at 1,000 ms. Tokens appear at 251 ms, then every 21.85 ms (97 tokens, token k at 251 + 21.85 × k for k = 0 … 96). How many tokens were never generated?',
      expected: 'A whole number.',
      answer: 62,
      tolerance: 0,
      verify: async () => { const { tl } = await setup(); return cancelAt(tl, 1000).notGenerated; },
      hints: ['Tokens shown: k with 251 + 21.85 k ≤ 1,000, so k ≤ 34.3: k = 0 … 34.', '97 − 35.'],
      solution: { explanation: 'k = 0 … 34 are shown (35 tokens), so **62** are never generated if the server stops when the client disconnects. The screen shows the answer up to "…free on orders over ₹".' },
    },
  ],

  quiz: [
    {
      question: 'What does streaming change?',
      options: [
        { text: 'When the first words appear; the last token arrives at the same time', correct: true, explain: '273 ms against 2,370 ms for the first word; 2,370 ms for the last either way.' },
        { text: 'How fast the model generates tokens', explain: 'Generation speed is unchanged.' },
        { text: 'How many tokens are billed', explain: 'The same answer has the same tokens.' },
      ],
    },
    {
      question: 'Why must a client decode bytes with TextDecoder\u2019s { stream: true }?',
      options: [
        { text: 'A network chunk can end inside a multi-byte character such as ₹', correct: true, explain: 'Decoded alone, the pieces become replacement characters.' },
        { text: 'Without it, decoding is slower', explain: 'It is about correctness, not speed.' },
        { text: 'Server-sent events are not UTF-8', explain: 'They must be UTF-8.' },
      ],
    },
    {
      question: 'A stream returns HTTP 200, then halfway through sends an error event. What should the client do?',
      options: [
        { text: 'Keep what was shown, mark the answer incomplete, offer a retry', correct: true, explain: 'The status was sent before the failure, so the error arrives as an event.' },
        { text: 'Treat the answer as complete, since the status was 200', explain: 'The status was decided before the error.' },
        { text: 'Hide everything already shown', explain: 'Users already read it; say what happened instead.' },
      ],
    },
    {
      question: 'Replies must pass a content check before users see them. What works with streaming?',
      options: [
        { text: 'Check and release one sentence at a time', correct: true, explain: 'First words at 622 ms instead of 273 ms in the example, but every sentence is checked first.' },
        { text: 'Stream every token, then check the whole answer', explain: 'Users have already read anything the check would block.' },
        { text: 'Checks cannot be combined with streaming', explain: 'Sentence buffering combines them.' },
      ],
    },
  ],

  checks: [
    { id: 'sse-hand', compute: () => parseSSE([new TextEncoder().encode('data: {"t":"The"}\n\ndata: {"t":" City"}\n\n')]).map((e) => JSON.parse(e.data).t).join(''), expected: 'The City' },
    { id: 'timeline', compute: async () => { const { tl } = await setup(); return [tl.tokens.length, tl.ttft, tl.total, r0(visibleAt(tl, { words: 1 })), r0(visibleAt(tl, { words: 20 })), r0(visibleAt(tl, { streaming: false }))]; }, expected: [97, 251, 2370, 273, 841, 2370] },
    { id: 'per-token', compute: async () => { const { tl } = await setup(); return Math.round(tl.perToken * 100) / 100; }, expected: 21.85 },
    { id: 'cancel', compute: async () => { const { tl } = await setup(); const c = cancelAt(tl, 1000); return [c.shownTokens, c.notGenerated, c.text.endsWith('orders over ₹')]; }, expected: [35, 62, true] },
    { id: 'wire', compute: async () => { const { tl, pieces } = await setup(); const a = streamReport(tl, { format: 'openai', pieces }); const b = streamReport(tl, { format: 'anthropic', pieces }); return [a.textBytes, a.events, a.bytes, b.events, b.bytes]; }, expected: [384, 100, 16643, 103, 12190] },
    { id: 'naive', compute: async () => { const { tl, pieces } = await setup(); const r = streamReport(tl, { format: 'openai', pieces }); return [r.chunks, r.parsed, r.correctText, r.naiveEvents, r.naiveErrors, r.naiveMissingChars, r.naiveText.slice(0, 51)]; }, expected: [21, 100, true, 80, 40, 76, 'The 300 costs ₹,500 and is stock in all three sizes'] },
    { id: 'utf8', compute: () => { const b = new TextEncoder().encode('₹38,500'); const d = new TextDecoder(); return [[...b.slice(0, 3)], new TextDecoder().decode(b.slice(0, 2)) + new TextDecoder().decode(b.slice(2)), d.decode(b.slice(0, 2), { stream: true }) + d.decode(b.slice(2))]; }, expected: [[226, 130, 185], '��38,500', '₹38,500'] },
    { id: 'tool-fragments', compute: async () => { const { tl, pieces } = await toolSetup(); const a = tl.response.tool_calls[0].arguments; const p = partialJsonParses(argumentFragments(a, pieces)); return [JSON.stringify(a), p.fragments, p.parsed]; }, expected: ['{"order_id":"AC-10422","include":["status","items","delivery_estimate"]}', 20, 1] },
    { id: 'sentence-buffer', compute: async () => { const { tl } = await setup(); return r0(sentenceRelease(tl)[0].at); }, expected: 622 },
    { id: 'events-format', compute: async () => { const { tl, pieces } = await setup(); const ev = sseEvents(tl, { format: 'openai', pieces }); const an = sseEvents(tl, { format: 'anthropic', pieces }); return [ev.at(-1).text, an[0].kind, an.at(-1).kind, tl.response.usage.input_tokens, tl.response.usage.output_tokens]; }, expected: ['data: [DONE]\n\n', 'message_start', 'message_stop', 47, 97] },
    { id: 'chunk-sizes', compute: async () => { const { tl, pieces } = await setup(); const wire = sseEvents(tl, { pieces }).map((e) => e.text).join(''); const c = networkChunks(wire); return [Math.min(...c.slice(0, -1).map((x) => x.length)) >= 200, Math.max(...c.map((x) => x.length)) <= 1400]; }, expected: [true, true] },
  ],
};
