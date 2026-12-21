// Streaming responses: the timeline of a streamed answer, the two common
// wire formats (OpenAI-compatible chunks as vLLM sends them, and Anthropic's
// Messages events), network chunks that cut through lines and characters,
// a server-sent-events parser that follows the WHATWG rules, a naive parser
// that does not, and what a client accumulates (text, tool-call arguments,
// usage). Timing comes from the Mock LLM, so it is SIMULATED; the formats and
// the parsing rules are real.

import { STORE_MARK, STORE_RULES } from '../mock-llm/serving-scenarios.js';
import { makeStep } from '../trace.js';
import { createRng, hashString } from '../random.js';

export const STORE_SYSTEM = `${STORE_MARK} ${STORE_RULES}`;
export const STORE_QUESTION = 'How much is the City 300 and how long does delivery take?';
export const ORDER_QUESTION = 'Where is my order AC-10422?';
export const GET_ORDER_TOOL = Object.freeze({
  name: 'get_order',
  description: 'Look up an Acme order by its id.',
  parameters: { type: 'object', properties: { order_id: { type: 'string' }, include: { type: 'array', items: { type: 'string' } } }, required: ['order_id'] },
});

/** The chat request used by the streaming lessons. */
export function storeRequest({ question = STORE_QUESTION, tools = false } = {}) {
  return { messages: [{ role: 'system', content: STORE_SYSTEM }, { role: 'user', content: question }], ...(tools ? { tools: [GET_ORDER_TOOL] } : {}), temperature: 0 };
}

/**
 * When each output token appears, from one Mock LLM response.
 * @param {{ chatSync: Function }} llm
 * @param {object} params chat request
 * @param {(text: string) => string[]} pieces split text into token pieces
 */
export function tokenTimeline(llm, params, pieces) {
  const response = llm.chatSync(params);
  const texts = response.content ? pieces(response.content) : [];
  const ttft = response.latency.ttft_ms;
  const total = response.latency.total_ms;
  const perToken = texts.length ? (total - ttft) / texts.length : 0;
  return { response, ttft, total, perToken, tokens: texts.map((text, k) => ({ k, text, at: ttft + k * perToken })) };
}

const wordCount = (s) => (s.match(/\S+/g) ?? []).length;

/** When the first `words` words are on screen, streamed or not. */
export function visibleAt(tl, { words = 1, streaming = true } = {}) {
  if (!streaming) return tl.total;
  let text = '';
  for (const t of tl.tokens) {
    text += t.text;
    // a word is complete once the next piece starts (or the text ends)
    if (wordCount(text) > words || (wordCount(text) >= words && t.k === tl.tokens.length - 1)) return t.at;
  }
  return tl.total;
}

/** Sentences released only when complete (a buffered output check): when each becomes visible. */
export function sentenceRelease(tl) {
  const out = [];
  let text = '';
  for (const t of tl.tokens) {
    text += t.text;
    if (/[.!?]\s*$/.test(text)) {
      out.push({ text: text.trim(), at: t.at });
      text = '';
    }
  }
  if (text.trim()) out.push({ text: text.trim(), at: tl.tokens.at(-1).at });
  return out;
}

/** The user presses Stop at `atMs`: what they saw and how many tokens were never generated. */
export function cancelAt(tl, atMs) {
  const shown = tl.tokens.filter((t) => t.at <= atMs);
  return { shownTokens: shown.length, text: shown.map((t) => t.text).join(''), notGenerated: tl.tokens.length - shown.length, share: tl.tokens.length ? shown.length / tl.tokens.length : 0 };
}

// ---------- wire formats ----------

/** Split a tool call's JSON arguments into fragments (as a model would stream them). */
export function argumentFragments(args, pieces) {
  return pieces(JSON.stringify(args));
}

/**
 * Server-sent events for one response. Each event carries the time it is sent.
 * @param {{ response: object, tokens: {text: string, at: number}[], ttft: number, total: number }} tl
 * @param {{ format?: 'openai'|'anthropic', includeUsage?: boolean, pieces?: Function }} o
 * @returns {{ text: string, at: number, kind: string }[]}
 */
export function sseEvents(tl, { format = 'openai', includeUsage = false, pieces = (s) => s.match(/.{1,6}/gs) ?? [] } = {}) {
  const r = tl.response;
  const calls = r.tool_calls ?? [];
  const out = [];
  const end = tl.total;
  if (format === 'openai') {
    const base = { id: 'chatcmpl-demo', object: 'chat.completion.chunk', created: 0, model: r.model };
    const chunk = (choices, extra = {}) => `data: ${JSON.stringify({ ...base, choices, ...extra })}\n\n`;
    out.push({ kind: 'role', at: tl.ttft, text: chunk([{ index: 0, delta: { role: 'assistant', content: '' }, finish_reason: null }]) });
    for (const t of tl.tokens) out.push({ kind: 'delta', at: t.at, text: chunk([{ index: 0, delta: { content: t.text }, finish_reason: null }]) });
    calls.forEach((c, i) => {
      out.push({ kind: 'tool-start', at: tl.ttft, text: chunk([{ index: 0, delta: { tool_calls: [{ index: i, id: c.id, type: 'function', function: { name: c.name, arguments: '' } }] }, finish_reason: null }]) });
      const frags = argumentFragments(c.arguments, pieces);
      const step = frags.length ? (end - tl.ttft) / frags.length : 0;
      frags.forEach((f, k) => out.push({ kind: 'tool-delta', at: tl.ttft + (k + 1) * step, text: chunk([{ index: 0, delta: { tool_calls: [{ index: i, function: { arguments: f } }] }, finish_reason: null }]) }));
    });
    out.push({ kind: 'finish', at: end, text: chunk([{ index: 0, delta: {}, finish_reason: calls.length ? 'tool_calls' : r.finish_reason }]) });
    if (includeUsage) out.push({ kind: 'usage', at: end, text: chunk([], { usage: { prompt_tokens: r.usage.input_tokens, completion_tokens: r.usage.output_tokens, total_tokens: r.usage.total_tokens } }) });
    out.push({ kind: 'done', at: end, text: 'data: [DONE]\n\n' });
    return out;
  }
  // Anthropic Messages streaming events (the model field is the Mock LLM's)
  const ev = (type, data) => `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`;
  out.push({ kind: 'message_start', at: tl.ttft, text: ev('message_start', { message: { id: 'msg_demo', type: 'message', role: 'assistant', content: [], model: r.model, stop_reason: null, stop_sequence: null, usage: { input_tokens: r.usage.input_tokens, output_tokens: 1 } } }) });
  let index = 0;
  if (tl.tokens.length) {
    out.push({ kind: 'content_block_start', at: tl.ttft, text: ev('content_block_start', { index, content_block: { type: 'text', text: '' } }) });
    out.push({ kind: 'ping', at: tl.ttft, text: ev('ping', {}) });
    for (const t of tl.tokens) out.push({ kind: 'content_block_delta', at: t.at, text: ev('content_block_delta', { index, delta: { type: 'text_delta', text: t.text } }) });
    out.push({ kind: 'content_block_stop', at: end, text: ev('content_block_stop', { index }) });
    index += 1;
  }
  for (const c of calls) {
    out.push({ kind: 'content_block_start', at: tl.ttft, text: ev('content_block_start', { index, content_block: { type: 'tool_use', id: c.id, name: c.name, input: {} } }) });
    const frags = argumentFragments(c.arguments, pieces);
    const step = frags.length ? (end - tl.ttft) / frags.length : 0;
    frags.forEach((f, k) => out.push({ kind: 'content_block_delta', at: tl.ttft + (k + 1) * step, text: ev('content_block_delta', { index, delta: { type: 'input_json_delta', partial_json: f } }) }));
    out.push({ kind: 'content_block_stop', at: end, text: ev('content_block_stop', { index }) });
    index += 1;
  }
  out.push({ kind: 'message_delta', at: end, text: ev('message_delta', { delta: { stop_reason: calls.length ? 'tool_use' : r.finish_reason === 'length' ? 'max_tokens' : 'end_turn', stop_sequence: null }, usage: { output_tokens: r.usage.output_tokens } }) });
  out.push({ kind: 'message_stop', at: end, text: ev('message_stop', {}) });
  return out;
}

/** Cut the bytes of a stream into network chunks of random sizes (seeded). */
export function networkChunks(text, { min = 200, max = 1400, seed = 'net' } = {}) {
  const bytes = new TextEncoder().encode(text);
  const rng = createRng(hashString(seed));
  const chunks = [];
  for (let i = 0; i < bytes.length; ) {
    const n = min + Math.floor(rng() * (max - min + 1));
    chunks.push(bytes.slice(i, i + n));
    i += n;
  }
  return chunks;
}

/**
 * An incremental server-sent-events parser following the WHATWG rules:
 * UTF-8 decoded across chunk boundaries, lines ending in CRLF, LF or CR,
 * ':' comments, event/data/id fields, one leading space removed, several
 * data lines joined with \n, a blank line dispatches, an unfinished event at
 * the end is discarded.
 */
export function createSSEParser() {
  const decoder = new TextDecoder('utf-8');
  let buf = '';
  let data = [];
  let type = '';
  let lastId = '';
  let started = false;
  let out = [];
  const line = (l) => {
    if (l === '') {
      if (data.length) out.push({ event: type || 'message', data: data.join('\n'), id: lastId });
      data = [];
      type = '';
      return;
    }
    if (l[0] === ':') return;
    const c = l.indexOf(':');
    const field = c < 0 ? l : l.slice(0, c);
    let value = c < 0 ? '' : l.slice(c + 1);
    if (value[0] === ' ') value = value.slice(1);
    if (field === 'data') data.push(value);
    else if (field === 'event') type = value;
    else if (field === 'id' && !value.includes('\0')) lastId = value;
  };
  const feed = (text) => {
    buf += text;
    for (;;) {
      const m = buf.search(/\r\n|\n|\r/);
      if (m < 0) break;
      if (buf[m] === '\r' && m === buf.length - 1) break; // a CRLF may be split across chunks
      const len = buf[m] === '\r' && buf[m + 1] === '\n' ? 2 : 1;
      line(buf.slice(0, m));
      buf = buf.slice(m + len);
    }
  };
  return {
    push(bytes) {
      out = [];
      let text = decoder.decode(bytes, { stream: true });
      if (!started && text.length) {
        if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
        started = true;
      }
      feed(text);
      return out;
    },
    end() {
      out = [];
      feed(decoder.decode());
      if (buf.endsWith('\r')) {
        line(buf.slice(0, -1));
        buf = '';
      }
      return out; // whatever is still buffered was never terminated by a blank line: discarded
    },
  };
}

/** Parse all chunks with the correct parser. */
export function parseSSE(chunks) {
  const p = createSSEParser();
  const events = [];
  for (const c of chunks) events.push(...p.push(c));
  events.push(...p.end());
  return events;
}

/**
 * A naive parser often written in a hurry: decode each chunk on its own,
 * split it on blank lines, JSON.parse every data line. Breaks whenever a
 * chunk ends in the middle of an event or of a multi-byte character.
 */
export function naiveParse(chunks) {
  const events = [];
  let errors = 0;
  for (const c of chunks) {
    const text = new TextDecoder().decode(c);
    for (const part of text.split('\n\n')) {
      const dataLine = part.split('\n').find((l) => l.startsWith('data:'));
      if (!dataLine) {
        if (part.trim()) errors += 1;
        continue;
      }
      const d = dataLine.slice(5).trim();
      if (d === '[DONE]') {
        events.push({ event: 'message', data: d });
        continue;
      }
      try {
        JSON.parse(d);
        events.push({ event: (part.match(/^event: (.*)$/m) ?? [])[1] ?? 'message', data: d });
      } catch {
        errors += 1;
      }
    }
  }
  return { events, errors };
}

const tryJSON = (s) => {
  try {
    return { ok: true, value: JSON.parse(s) };
  } catch {
    return { ok: false, value: null };
  }
};

/**
 * What a client builds from parsed events: the text, tool calls (arguments
 * parsed only when complete), usage and the stop reason.
 */
export function accumulate(events, format = 'openai') {
  let text = '';
  const calls = [];
  let usage = null;
  let stop = null;
  let sawDone = false;
  const kinds = {};
  for (const e of events) {
    if (format === 'openai') {
      if (e.data === '[DONE]') {
        sawDone = true;
        continue;
      }
      const j = tryJSON(e.data).value;
      if (!j) continue;
      const ch = j.choices?.[0];
      if (j.usage) usage = { input: j.usage.prompt_tokens, output: j.usage.completion_tokens };
      if (!ch) continue;
      if (ch.delta?.content) text += ch.delta.content;
      for (const tc of ch.delta?.tool_calls ?? []) {
        calls[tc.index] ??= { name: '', argsText: '' };
        if (tc.function?.name) calls[tc.index].name = tc.function.name;
        if (tc.function?.arguments) calls[tc.index].argsText += tc.function.arguments;
      }
      if (ch.finish_reason) stop = ch.finish_reason;
    } else {
      kinds[e.event] = (kinds[e.event] ?? 0) + 1;
      const j = tryJSON(e.data).value;
      if (!j) continue;
      if (j.type === 'message_start') usage = { input: j.message.usage.input_tokens, output: j.message.usage.output_tokens };
      if (j.type === 'content_block_start' && j.content_block.type === 'tool_use') calls[j.index] = { name: j.content_block.name, argsText: '' };
      if (j.type === 'content_block_delta' && j.delta.type === 'text_delta') text += j.delta.text;
      if (j.type === 'content_block_delta' && j.delta.type === 'input_json_delta') calls[j.index].argsText += j.delta.partial_json;
      if (j.type === 'message_delta') {
        stop = j.delta.stop_reason;
        usage = { ...(usage ?? {}), output: j.usage.output_tokens };
      }
      if (j.type === 'message_stop') sawDone = true;
    }
  }
  const toolCalls = calls.filter(Boolean).map((c) => ({ name: c.name, argsText: c.argsText, args: tryJSON(c.argsText).value }));
  return { text, toolCalls, usage, stop, sawDone, kinds };
}

/** How many prefixes of a streamed JSON argument string already parse (usually only the last). */
export function partialJsonParses(fragments) {
  let acc = '';
  let parsed = 0;
  for (const f of fragments) {
    acc += f;
    if (tryJSON(acc).ok) parsed += 1;
  }
  return { fragments: fragments.length, parsed };
}

/** Stream statistics for one setup: wire bytes, chunks, events and what each parser recovered. */
export function streamReport(tl, { format = 'openai', includeUsage = false, pieces, chunk = { min: 200, max: 1400, seed: 'net' } } = {}) {
  const events = sseEvents(tl, { format, includeUsage, pieces });
  const wire = events.map((e) => e.text).join('');
  const chunks = networkChunks(wire, chunk);
  const good = parseSSE(chunks);
  const naive = naiveParse(chunks);
  const a = accumulate(good, format);
  const b = accumulate(naive.events, format);
  return {
    events: events.length,
    bytes: new TextEncoder().encode(wire).length,
    textBytes: new TextEncoder().encode(tl.response.content ?? '').length,
    chunks: chunks.length,
    parsed: good.length,
    correctText: a.text === (tl.response.content ?? ''),
    naiveEvents: naive.events.length,
    naiveErrors: naive.errors,
    naiveText: b.text,
    naiveGarbled: (b.text.match(/\uFFFD/g) ?? []).length,
    naiveMissingChars: (tl.response.content ?? '').length - b.text.length,
    accumulated: a,
    wire,
  };
}

export const STREAM_CODE = [
  'send the request with stream: true',
  'read bytes as they arrive: decoder.decode(chunk, { stream: true })',
  'buffer text; cut complete lines; a blank line ends an event',
  'parse each event\u2019s data as JSON; append delta text to the screen',
  'tool-call arguments: append fragments, JSON.parse only at the end',
  'stop at [DONE] (OpenAI-style) or message_stop (Anthropic)',
];

/**
 * Trace of one streamed response arriving over the network.
 * @param {{ tl: object, format?: string, streaming?: boolean, parser?: 'correct'|'naive', pieces?: Function, chunk?: object }} o
 */
export function traceStreaming({ tl, format = 'openai', streaming = true, parser = 'correct', pieces, chunk = { min: 200, max: 1400, seed: 'net' } }) {
  const events = streaming ? sseEvents(tl, { format, pieces }) : [];
  const steps = [];
  const answer = tl.response.content ?? '';
  if (!streaming) {
    const body = JSON.stringify({ id: 'chatcmpl-demo', object: 'chat.completion', model: tl.response.model, choices: [{ index: 0, message: { role: 'assistant', content: answer }, finish_reason: tl.response.finish_reason }], usage: { prompt_tokens: tl.response.usage.input_tokens, completion_tokens: tl.response.usage.output_tokens } });
    steps.push(makeStep({ state: { at: 0, screen: '', wire: '', events: [], streaming, waiting: true, total: tl.total, ttft: tl.ttft }, operation: 'request sent', codeLine: 1, metrics: { 'time (ms)': 0, 'on screen': 'nothing' }, explanation: `The request is sent without streaming. The server generates all ${tl.tokens.length} tokens before it replies.` }));
    steps.push(makeStep({ state: { at: tl.ttft, screen: '', wire: '', events: [], streaming, waiting: true, total: tl.total, ttft: tl.ttft }, operation: 'first token generated', codeLine: 1, metrics: { 'time (ms)': Math.round(tl.ttft), 'on screen': 'nothing' }, explanation: `At ${Math.round(tl.ttft)} ms the first token exists on the server, but the user still sees a spinner: nothing is sent until the answer is complete.` }));
    steps.push(makeStep({ state: { at: tl.total, screen: answer, wire: body, events: [], streaming, waiting: false, total: tl.total, ttft: tl.ttft }, operation: 'whole answer arrives', codeLine: 4, metrics: { 'time (ms)': Math.round(tl.total), 'on screen': `${wordCount(answer)} words`, 'first words visible at (ms)': Math.round(tl.total) }, explanation: `After ${Math.round(tl.total)} ms the complete answer arrives in one JSON body and appears all at once.` }));
    return { steps, result: { firstVisible: tl.total, text: answer } };
  }
  const wire = events.map((e) => e.text).join('');
  const chunks = networkChunks(wire, chunk);
  // arrival time of a chunk = send time of the event its last byte belongs to
  const enc = new TextEncoder();
  const ends = [];
  let off = 0;
  for (const e of events) {
    off += enc.encode(e.text).length;
    ends.push({ end: off, at: e.at });
  }
  const p = createSSEParser();
  const naiveAll = [];
  let errors = 0;
  let garbled = 0;
  let parsedEvents = [];
  let byteOff = 0;
  let firstVisible = null;
  steps.push(makeStep({ state: { at: 0, screen: '', wire: '', events: [], streaming, waiting: true, total: tl.total, ttft: tl.ttft }, operation: 'request sent', codeLine: 1, metrics: { 'time (ms)': 0, chunks: 0, events: 0 }, explanation: `The request is sent with streaming on (${format === 'openai' ? 'OpenAI-compatible chunks, as vLLM sends them' : 'Anthropic Messages events'}). The connection stays open and events arrive as tokens are generated.` }));
  chunks.forEach((c, i) => {
    byteOff += c.length;
    const at = ends.find((x) => x.end >= byteOff)?.at ?? tl.total;
    let newEvents;
    if (parser === 'correct') newEvents = p.push(c);
    else {
      const n = naiveParse([c]);
      errors += n.errors;
      newEvents = n.events;
    }
    if (i === chunks.length - 1 && parser === 'correct') newEvents = [...newEvents, ...p.end()];
    parsedEvents = [...parsedEvents, ...newEvents];
    naiveAll.push(...newEvents);
    const acc = accumulate(parsedEvents, format);
    garbled = (acc.text.match(/\uFFFD/g) ?? []).length;
    if (firstVisible === null && acc.text.trim()) firstVisible = at;
    const shownChunk = new TextDecoder().decode(c);
    steps.push(
      makeStep({
        state: { at, screen: acc.text, wire: shownChunk, events: newEvents.map((e) => ({ event: e.event, data: e.data.length > 90 ? `${e.data.slice(0, 90)}…` : e.data })), streaming, waiting: false, total: tl.total, ttft: tl.ttft, toolArgs: acc.toolCalls.map((t) => t.argsText), done: acc.sawDone },
        operation: `chunk ${i + 1} of ${chunks.length} (${c.length} bytes)`,
        codeLine: newEvents.length ? 4 : 3,
        highlights: [i],
        metrics: { 'time (ms)': Math.round(at), chunks: i + 1, events: parsedEvents.length, ...(parser === 'naive' ? { 'parse errors': errors, 'broken characters': garbled } : {}), 'first words visible at (ms)': firstVisible === null ? '—' : Math.round(firstVisible) },
        explanation: newEvents.length
          ? `${c.length} bytes arrive and complete ${newEvents.length} event${newEvents.length > 1 ? 's' : ''}; the screen now shows ${wordCount(acc.text)} words.${acc.sawDone ? ' The end-of-stream marker has arrived.' : ''}`
          : parser === 'correct'
            ? `${c.length} bytes arrive but end in the middle of an event, so the parser keeps them in its buffer and waits for the rest.`
            : `${c.length} bytes arrive; the naive parser tries to read them on their own and ${errors ? 'fails on the pieces of a cut event' : 'finds no complete event'}.`,
      }),
    );
  });
  const acc = accumulate(parsedEvents, format);
  return { steps, result: { firstVisible, text: acc.text, errors, garbled, chunks: chunks.length, events: parsedEvents.length } };
}
