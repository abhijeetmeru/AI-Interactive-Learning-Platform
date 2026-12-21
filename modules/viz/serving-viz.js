// Module 18 visualizations: streaming, time to first token, throughput vs
// latency, vLLM, continuous batching, PagedAttention, speculative decoding
// and prefix caching.

import { h, replaceChildren } from '../dom.js';
import { createPlayer } from '../player.js';
import { field } from '../form.js';
import { servingSetup } from '../../engine/serving/setup.js';
import { tokenTimeline, storeRequest, traceStreaming, STREAM_CODE, ORDER_QUESTION } from '../../engine/serving/streaming.js';
import { traceSpeculative, SPEC_CODE, DRAFT_LABELS } from '../../engine/serving/speculative.js';
import { traceThroughput, THROUGHPUT_CODE, traceTtft, TTFT_CODE, traceBatching, BATCH_CODE, tracePaging, PAGING_CODE, tracePrefix, PREFIX_CODE, LAYOUTS, traceVllm, VLLM_CODE } from '../../engine/serving/experiments.js';
import { renderStreaming, renderTtft, renderThroughput, renderVllm, renderBatching, renderPaging, renderSpeculative, renderPrefix } from '../../visualizations/serving.js';

const select = (label, options, { value, hint } = {}) => field(label, h('select', {}, options.map(([v, l]) => h('option', { value: v, selected: v === value }, l))), { hint });
const loading = (container) => replaceChildren(container, h('p', { class: 'muted' }, 'Loading…'));
const shell = (container, intro, controls, playerSlot, note) =>
  replaceChildren(container, h('p', { class: 'viz-intro' }, intro), h('div', { class: 'viz-controls' }, ...controls.map((c) => c.element)), playerSlot, note && h('p', { class: 'field-hint' }, note));
const on = (controls, update) => controls.forEach((c) => c.input.addEventListener('change', update));
const SIM_NOTE = 'Simulated: Llama 3.2 1B\u2019s real shape on an illustrative GPU (24 GB, 1,000 GB/s memory bandwidth, 150 TFLOP/s), invented Acme traffic. The scheduling and memory rules are the real ones; the absolute times are not measurements.';

export async function mountStreamingViz(container) {
  loading(container);
  const { llm, pieces } = await servingSetup();
  const mode = select('Response', [['stream', 'Streamed'], ['wait', 'Not streamed']], { value: 'stream' });
  const format = select('Wire format', [['openai', 'OpenAI-compatible chunks (as vLLM sends them)'], ['anthropic', 'Anthropic Messages events']], { value: 'openai' });
  const parser = select('Client parser', [['correct', 'Correct: buffers partial lines and characters'], ['naive', 'Naive: parses each network chunk on its own']], { value: 'correct' });
  const question = select('Question', [['answer', 'City 300 price and delivery (text answer)'], ['tool', `"${ORDER_QUESTION}" (tool call)`]], { value: 'answer' });
  const player = createPlayer({ title: 'Stream an answer over server-sent events', render: renderStreaming, codeLines: STREAM_CODE, label: 'simulated', legend: ['selected', 'relevant'] });
  const update = () => {
    const tl = tokenTimeline(llm, storeRequest({ tools: question.input.value === 'tool', question: question.input.value === 'tool' ? ORDER_QUESTION : undefined }), pieces);
    player.setTrace(traceStreaming({ tl, format: format.input.value, streaming: mode.input.value === 'stream', parser: parser.input.value, pieces }).steps, { startAt: 'end' });
  };
  on([mode, format, parser, question], update);
  shell(container, 'The same answer sent all at once or streamed token by token. Step through the network chunks: each one may end in the middle of an event, and the client must put the pieces back together.', [mode, format, parser, question], player.element, 'Timing comes from the Mock LLM (simulated: about 250 ms to the first token, then about 22 ms per token). The event formats and the parsing rules are the real ones; network chunks are cut at random (seeded) sizes of 200 to 1,400 bytes.');
  update();
  return { destroy: player.destroy };
}

export async function mountTtftViz(container) {
  const prompt = select('Prompt', [['885', '885 tokens (system prompt + order details)'], ['3000', '3,000 tokens (retrieved pages)'], ['8000', '8,000 tokens (a long document)']], { value: '885' });
  const cached = select('Already in the prefix cache', [['0', 'nothing'], ['496', 'the shared 496-token system prompt and tools']], { value: '0' });
  const load = select('Server load', [['0', 'idle'], ['30', '30 requests/s (p95 queue wait)'], ['40', '40 requests/s (p95 queue wait)']], { value: '0' });
  const reasoning = select('Model', [['0', 'answers at once'], ['400', 'reasons first (400 hidden tokens)']], { value: '0' });
  const player = createPlayer({ title: 'Where the time to first token goes', render: renderTtft, codeLines: TTFT_CODE, label: 'simulated', legend: ['selected', 'relevant'] });
  const update = () => player.setTrace(traceTtft({ promptTokens: Number(prompt.input.value), cachedTokens: Number(cached.input.value), ratePerSec: Number(load.input.value), reasoningTokens: Number(reasoning.input.value) }).steps, { startAt: 'end' });
  on([prompt, cached, load, reasoning], update);
  shell(container, 'Follow one request from the user\u2019s click to the first token on screen: the network, the queue, prefill and (for a reasoning model) hidden thinking tokens.', [prompt, cached, load, reasoning], player.element, `${SIM_NOTE} The 50 ms network round trip is illustrative too.`);
  update();
  return { destroy: player.destroy };
}

export async function mountThroughputViz(container) {
  const view = select('Experiment', [['batch', 'Decode speed by batch size'], ['load', 'Traffic: arrival rate vs latency']], { value: 'batch' });
  const gpu = select('GPU (illustrative)', [['gpu-24', '24 GB, 1,000 GB/s, 150 TFLOP/s'], ['gpu-80', '80 GB, 3,000 GB/s, 600 TFLOP/s']], { value: 'gpu-24', hint: 'Used by the batch-size experiment.' });
  const player = createPlayer({ title: 'Throughput vs latency', render: renderThroughput, codeLines: THROUGHPUT_CODE, label: 'simulated', legend: ['selected', 'relevant'] });
  const update = () => player.setTrace(traceThroughput({ view: view.input.value, gpu: gpu.input.value }).steps, { startAt: 'end' });
  on([view, gpu], update);
  shell(container, 'Batching makes the server produce more tokens per second, and each user\u2019s tokens come a little slower. Then real traffic: past a certain arrival rate, requests queue and the wait for the first token explodes.', [view, gpu], player.element, SIM_NOTE);
  update();
  return { destroy: player.destroy };
}

export async function mountVllmViz(container) {
  const util = select('--gpu-memory-utilization', [['0.9', '0.9'], ['0.4', '0.4'], ['0.3', '0.3'], ['0.25', '0.25']], { value: '0.9' });
  const seqs = select('--max-num-seqs', [['256', '256'], ['64', '64'], ['16', '16']], { value: '256' });
  const budget = select('--max-num-batched-tokens', [['2048', '2048'], ['512', '512'], ['8192', '8192']], { value: '2048' });
  const player = createPlayer({ title: 'A simulated vLLM server under load', render: renderVllm, codeLines: VLLM_CODE, label: 'simulated', legend: ['selected', 'attack'] });
  const update = () => player.setTrace(traceVllm({ gpuMemoryUtilization: Number(util.input.value), maxNumSeqs: Number(seqs.input.value), maxBatchedTokens: Number(budget.input.value) }).steps, { startAt: 'end' });
  on([util, seqs, budget], update);
  shell(container, 'Start a vLLM-like server for Llama 3.2 1B with three real flags and send it 600 Acme requests at 30 per second. Watch the metrics vLLM exports: requests running and waiting, KV-cache usage, preemptions.', [util, seqs, budget], player.element, `${SIM_NOTE} Blocks of 64 tokens (vLLM 0.35.0\u2019s configuration default); activations are given a fixed 1 GB, where vLLM measures them.`);
  update();
  return { destroy: player.destroy };
}

export async function mountBatchingViz(container) {
  const policy = select('Scheduling', [['continuous', 'Continuous batching'], ['static', 'Static batching']], { value: 'continuous' });
  const chunked = select('Chunked prefill', [['yes', 'on (64-token budget per step)'], ['no', 'off (whole prompts)']], { value: 'yes', hint: 'Applies to continuous batching.' });
  const player = createPlayer({ title: 'Seven requests, step by step', render: renderBatching, codeLines: BATCH_CODE, label: 'simulated', legend: ['relevant', 'attack'] });
  const update = () => player.setTrace(traceBatching({ policy: policy.input.value, chunkedPrefill: chunked.input.value === 'yes' }).steps, { startAt: 'end' });
  on([policy, chunked], update);
  shell(container, 'Seven requests with different prompt and answer lengths, four arriving at once and three a little later. Compare a batch that runs until its longest request ends with a scheduler that refills free slots at every step.', [policy, chunked], player.element, SIM_NOTE);
  update();
  return { destroy: player.destroy };
}

export async function mountPagingViz(container) {
  const memory = select('KV-cache memory', [['paged', 'Paged: blocks of 16 on demand'], ['contiguous', 'Contiguous: reserve up front']], { value: 'paged' });
  const maxTokens = select('Client sends max_tokens', [['yes', 'yes, 16'], ['no', 'no (reserve up to max_model_len = 128)']], { value: 'yes', hint: 'Only contiguous allocation reserves for it.' });
  const player = createPlayer({ title: 'KV-cache memory, block by block', render: renderPaging, codeLines: PAGING_CODE, label: 'simulated', legend: ['relevant', 'attack'] });
  const update = () => player.setTrace(tracePaging({ memory: memory.input.value, maxTokensSet: maxTokens.input.value === 'yes' }).steps, { startAt: 'end' });
  on([memory, maxTokens], update);
  shell(container, 'The same seven requests in a tiny KV cache of 320 token slots. Contiguous allocation reserves the most a request might need; paging hands out 16-slot blocks only as tokens arrive.', [memory, maxTokens], player.element, SIM_NOTE);
  update();
  return { destroy: player.destroy };
}

export async function mountSpeculativeViz(container) {
  const draft = select('Draft model', Object.entries(DRAFT_LABELS), { value: 'bigram' });
  const gamma = select('Draft tokens per pass (γ)', [['2', '2'], ['4', '4'], ['8', '8']], { value: '4' });
  const temp = select('Sampling', [['1', 'temperature 1'], ['0', 'greedy (temperature 0)']], { value: '1' });
  const player = createPlayer({ title: 'Speculative decoding, pass by pass', render: renderSpeculative, codeLines: SPEC_CODE, label: 'simulated', legend: ['relevant', 'attack'] });
  const update = () => player.setTrace(traceSpeculative({ draft: draft.input.value, gamma: Number(gamma.input.value), temperature: Number(temp.input.value) }).steps, { startAt: 'end' });
  on([draft, gamma, temp], update);
  shell(container, 'A small draft model guesses γ words; the big model checks them all in one pass and keeps the ones it would have produced itself. The text that comes out follows the big model\u2019s distribution exactly.', [draft, gamma, temp], player.element, 'Both "models" are word n-gram models built from the Acme corpus (a trigram target and a cruder draft), so the text is clumsy; the acceptance rule is the real algorithm from Leviathan et al. and Chen et al.');
  update();
  return { destroy: player.destroy };
}

export async function mountPrefixViz(container) {
  const layout = select('Prompt layout', Object.entries(LAYOUTS), { value: 'customer-in-system' });
  const caching = select('Prefix caching', [['yes', 'on'], ['no', 'off']], { value: 'yes' });
  const salt = select('Cache salt', [['no', 'none (one shared cache)'], ['yes', 'one salt per customer']], { value: 'no' });
  const player = createPlayer({ title: 'Prefix caching, request by request', render: renderPrefix, codeLines: PREFIX_CODE, label: 'simulated', legend: ['relevant', 'attack'] });
  const update = () => player.setTrace(tracePrefix({ layout: layout.input.value, prefixCaching: caching.input.value === 'yes', salted: salt.input.value === 'yes' }).steps, { startAt: 'end' });
  on([layout, caching, salt], update);
  shell(container, 'Eight support requests from three customers. Each prompt starts with the support agent\u2019s system prompt and tool definitions (Module 16). See which 16-token blocks are found in the cache, and how the order of the prompt decides it.', [layout, caching, salt], player.element, `${SIM_NOTE} Token counts of the prompt pieces are real (course tokenizer).`);
  update();
  return { destroy: player.destroy };
}
