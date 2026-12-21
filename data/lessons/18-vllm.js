// Lesson #103 — Inference Serving with vLLM.

import { vllmStartup, memorySweep, run, STANDARD, budgetSweep, metricsText, traceVllm } from '../../engine/serving/experiments.js';
import { MODEL, kvCapacity } from '../../engine/serving/hardware.js';

const r0 = (x) => Math.round(x);
const r2 = (x) => Math.round(x * 100) / 100;
const seqs = (m) => run(STANDARD, { maxNumSeqs: m, blockSize: 64 }).summary;

export default {
  id: 'vllm',
  topic: 103,
  title: 'Inference Serving with vLLM',
  track: 'system-design',
  level: 'advanced',
  module: 18,
  minutes: 35,
  summary: 'vLLM is an open-source engine and server for running open models on your own GPUs, with an OpenAI-compatible API. This lesson starts a server, explains what happens at start-up (load weights, measure memory, size the KV cache) and in every step (continuous batching, paged KV blocks, preemption), the handful of flags that matter most (--max-model-len, --gpu-memory-utilization, --max-num-seqs, --max-num-batched-tokens), how to read its metrics, and what to secure. A simulated vLLM-like server shows each flag\u2019s effect on Acme traffic.',
  objectives: [
    'Start a vLLM server, call it with an OpenAI client, and explain its processes and request path.',
    'Work out the KV-cache budget and maximum concurrency from GPU memory, weights and max_model_len, as vLLM\u2019s start-up log reports it.',
    'Choose and tune the main flags from symptoms in vLLM\u2019s metrics (queueing, preemptions, stutters), and secure the server.',
  ],
  prerequisites: ['throughput-vs-latency', 'open-vs-closed-models'],
  related: ['continuous-batching', 'paged-attention', 'prefix-caching', 'speculative-decoding', 'quantization', 'gpu-vs-api-cost', 'tracing'],
  keyTerms: [
    { term: 'inference server', definition: 'A program that keeps a model loaded on GPUs and answers requests over an API, batching them for throughput.' },
    { term: 'OpenAI-compatible API', definition: 'HTTP endpoints shaped like OpenAI\u2019s (/v1/chat/completions, /v1/completions, /v1/models), so existing clients work by changing the base URL.' },
    { term: 'max_model_len', definition: 'The longest sequence (prompt + output, in tokens) the server accepts. Set with --max-model-len.' },
    { term: 'KV-cache budget', definition: 'GPU memory left for the KV cache after the weights and activations: what decides how many tokens can be in flight.' },
    { term: 'preemption', definition: 'Taking a running request off the GPU when KV-cache blocks run out; vLLM V1 recomputes it later from its prompt and the tokens it already produced.' },
    { term: 'tensor parallelism', definition: 'Splitting each layer\u2019s weights across several GPUs so a larger model fits, or more memory is left for the KV cache.' },
  ],
  checked: [
    { subject: 'vLLM', version: '0.35.0 (PyPI, 2026-12-08)', date: '2026-12-21', source: 'pypi.org/project/vllm; github.com/vllm-project/vllm at tag v0.35.0: docs/getting_started/quickstart.md, docs/design/arch_overview.md, docs/configuration/optimization.md, docs/configuration/conserving_memory.md, docs/usage/metrics.md, docs/serving/online_serving/' },
    { subject: 'vLLM defaults (block size, memory utilization, prefix caching, chunked prefill, batch limits)', version: '0.35.0', date: '2026-12-21', source: 'vllm/config/cache.py, vllm/config/scheduler.py, vllm/engine/arg_utils.py (get_batch_defaults), vllm/v1/core/kv_cache_utils.py (start-up log)' },
    { subject: 'vLLM metric names', version: '0.35.0', date: '2026-12-21', source: 'vllm/v1/metrics/loggers.py' },
    { subject: 'PagedAttention paper (Kwon et al., arXiv 2309.06180 v1, SOSP 2023)', version: 'v1, 12 Sep 2023', date: '2026-12-21', source: 'arxiv.org/abs/2309.06180 (stored copy)' },
  ],

  sections: {
    easyExample: [
      { type: 'p', text: 'An open-source server for running open models efficiently on your own GPUs.' },
      { type: 'p', text: 'You could run a model with a simple loop: one request, one answer, next request. vLLM is the difference between a home kitchen and a restaurant kitchen: the same recipes, but organized so that one stove feeds a full dining room.' },
    ],
    whatIsIt: [
      { type: 'p', text: 'vLLM is an [[inference server]] and engine for open models. It is used two ways: offline, from Python (`LLM(model=...)` and `llm.generate(prompts)`), and online, as a server with an [[OpenAI-compatible API]] started by one command. Inside, it combines the techniques of this module: continuous batching, the KV cache in pages (PagedAttention, which the vLLM project introduced), automatic prefix caching, chunked prefill and speculative decoding.' },
      { type: 'code', lang: 'bash', readOnly: 'Shell — read-only, run locally (adapted from vLLM 0.35.0 docs/usage/metrics.md and the quickstart)', code: `vllm serve unsloth/Llama-3.2-1B-Instruct --max-model-len 8192

curl http://localhost:8000/v1/models
curl http://localhost:8000/metrics`, notes: [{ line: 1, text: 'Downloads the model and starts the server at localhost:8000.' }, { line: 3, text: 'Lists the served model.' }, { line: 4, text: 'Prometheus metrics.' }] },
      { type: 'p', text: 'In vLLM\u2019s V1 architecture a request passes through three kinds of process: an **API server** (HTTP, tokenizing the prompt, streaming results back), an **engine core** (a loop that schedules requests and manages the KV cache) and one **GPU worker** per GPU (loads weights, runs the model). The engine core\u2019s loop is the scheduler of [Continuous Batching](#/lesson/continuous-batching): every step, decode the running requests, then fill the step\u2019s token budget with prompt chunks of waiting ones.' },
      { type: 'worked', title: 'Start-up: how much KV cache? (Llama 3.2 1B, 24 GB GPU, illustrative)', checkId: 'startup', steps: [
        { text: 'Memory vLLM may use: 24 GB × 0.9', value: '21.6 GB' },
        { text: 'Minus weights (16-bit) and activations (1 GB, illustrative)', value: '21.6 − 2.47 − 1 = 18.13 GB' },
        { text: 'KV bytes per token: 2 × 16 layers × 8 KV heads × 64 × 2 bytes', value: '32,768' },
        { text: 'Tokens: 18.13 GB ÷ 32,768, in whole blocks of 64', value: '553,216' },
        { text: 'Requests of max_model_len 8,192 that fit', value: '67.53' },
      ], result: 'vLLM reports this at start-up as: "GPU KV cache size: 553,216 tokens, Maximum concurrency for 8,192 tokens per request: 67.53x". Most requests are far shorter than 8,192 tokens, so far more than 67 can run at once.' },
    ],
    whyNeeded: [
      { type: 'list', items: [
        '**Throughput.** A plain loop serves one request at a time; vLLM keeps the GPU busy with hundreds. The PagedAttention paper reports 2–4× the throughput of the earlier systems FasterTransformer and Orca at the same latency.',
        '**Drop-in API.** Apps written for OpenAI\u2019s API switch to your own model by changing the base URL.',
        '**Control.** Your model, your data on your hardware, your latency and cost trade-offs ([Open vs Closed Models](#/lesson/open-vs-closed-models), [GPU vs API Cost](#/lesson/gpu-vs-api-cost)).',
        '**Operations.** Health checks, Prometheus metrics, API keys and many deployment options come built in.',
      ] },
    ],
    predict: [
      { type: 'predict', question: 'At 30 requests/s, the simulated server runs fine with --gpu-memory-utilization 0.9. You lower it to 0.3 to share the GPU with another job. What happens to p95 time to first token?', checkId: 'memory', options: [
        { text: 'It rises from 137 ms to about 1.8 s, with 172 preemptions', correct: true, explain: 'The KV cache shrinks to 113,728 tokens; requests are preempted and recomputed, and others queue.' },
        { text: 'Nothing: the model is the same size', explain: 'The weights fit, but the KV cache that holds requests in flight shrinks to a fifth.' },
        { text: 'The server refuses to start', explain: '113,728 tokens still hold 13 full-length requests, enough to start.' },
      ] },
    ],
    underTheHood: [
      { type: 'p', text: 'A simulated vLLM-like server (the module\u2019s simulator with blocks of 64 tokens, chunked prefill, FCFS scheduling and recompute preemption) on the illustrative 24 GB GPU, receiving 600 Acme requests at 30 per second.' },
      { type: 'label', kind: 'simulated' },
      { type: 'p', text: '**1. `--gpu-memory-utilization`: the KV-cache budget.** Less memory means fewer tokens in flight. When the running requests need a block and none is free, the scheduler preempts the newest one ([[preemption]]): its blocks are freed and it is recomputed later, from its prompt plus the tokens it had already produced.' },
      { type: 'table', caption: 'Same traffic, different memory fractions.', head: ['--gpu-memory-utilization', 'KV-cache tokens', 'Preemptions', 'Prompt tokens computed', 'p95 TTFT'], rows: [
        ['0.9', '553,216', '0', '839,324', '137 ms'],
        ['0.4', '187,008', '0', '839,324', '137 ms'],
        ['0.3', '113,728', '172', '1,089,623 (+30%)', '1,849 ms'],
        ['0.25', '77,120', '254', '1,263,744 (+51%)', '6,595 ms'],
      ] },
      { type: 'p', text: 'Above about 0.4 this traffic never fills the cache; below it, recomputation wastes up to half again as much prefill and latency explodes. In vLLM 0.35.0 on CUDA and ROCm the KV cache is sized by default from the memory actually free after start-up (the utilization then defaults to 1.0); a lower value is for leaving room for something else on the GPU. On other platforms it defaults to 0.92. A preemption logs a warning and counts in `vllm:num_preemptions`.' },
      { type: 'p', text: '**2. `--max-model-len`: the longest request.** It does not reserve memory per request (blocks are allocated as tokens arrive), but at least one request of that length must fit, and it bounds what one request can take. Set it to what your app needs rather than the model\u2019s maximum.' },
      { type: 'p', text: '**3. `--max-num-seqs`: requests in a batch.** It caps how many run at once; the rest queue.' },
      { type: 'table', caption: '30 requests/s, memory utilization 0.9.', head: ['--max-num-seqs', 'Output tokens/s', 'p95 TTFT', 'Mean TPOT'], rows: [
        ['16', '2,558', '13,474 ms', '6.0 ms'],
        ['64', '4,130', '243 ms', '11.2 ms'],
        ['256', '4,129', '137 ms', '11.4 ms'],
      ] },
      { type: 'p', text: 'A low cap gives each stream more speed (6.0 ms per token) but leaves requests waiting for seconds. vLLM 0.35.0 chooses defaults by GPU memory: for the server, 256 sequences and 2,048 batched tokens on smaller GPUs, 1,024 and 8,192 on 70 GB-class GPUs (other than the A100), 1,024 and 16,384 at 160 GB and above.' },
      { type: 'p', text: '**4. `--max-num-batched-tokens`: the per-step token budget.** With chunked prefill (on by default), decodes are scheduled first and prompt chunks fill the rest of the budget. vLLM\u2019s tuning guide: smaller values (such as 2,048) give better inter-token latency, larger ones better TTFT. In the simulation, p95 inter-token latency is 8.9 ms at 512, 30.2 ms at 2,048 and 46.9 ms at 8,192, while p95 TTFT is 180, 137 and 141 ms.' },
      { type: 'p', text: '**5. More flags worth knowing.** `--enable-prefix-caching` (on by default; see [Prefix Caching](#/lesson/prefix-caching)), `--speculative-config` ([Speculative Decoding](#/lesson/speculative-decoding)), `--tensor-parallel-size` to split a model across GPUs ([[tensor parallelism]]), `--quantization` and `--kv-cache-dtype` for fewer bytes ([Quantization](#/lesson/quantization)), `--generation-config vllm` to stop the model repository\u2019s generation_config.json from changing default sampling settings, and `--api-key`.' },
      { type: 'p', text: '**6. Watching it.** `/metrics` exports, among others: `vllm:num_requests_running` and `vllm:num_requests_waiting` (gauges), `vllm:kv_cache_usage_perc` (1 means 100%), `vllm:num_preemptions` (a counter), and histograms such as `vllm:time_to_first_token_seconds`, `vllm:inter_token_latency_seconds` and `vllm:request_queue_time_seconds`. Waiting requests that stay above zero mean too little capacity; KV usage near 1 with preemptions means too little memory; high inter-token latency with a big budget means prefill chunks are slowing decodes. `/health` and `/health_generate` serve liveness and readiness checks.' },
      { type: 'callout', kind: 'warning', title: 'Securing the server', text: 'vLLM\u2019s docs warn that `--api-key` only protects endpoints under /v1, /v2, /inference and /cohere: other endpoints on the same server (such as /invocations, which can run inference) are not authenticated. Do not expose a vLLM server to the internet on its own; put it behind a reverse proxy or gateway that authenticates every request, and keep it on a private network.' },
      { type: 'callout', kind: 'reality', title: 'In reality', text: 'vLLM releases often (0.35.0 was published on 8 December 2026), and defaults and flags change between versions: read the docs for the version you install and pin it. Its startup also compiles and captures CUDA graphs, which can take minutes; the optimization guide lists ways to shorten it. The simulator here leaves out activations, CUDA graphs, tensor parallelism and real kernel speeds.' },
    ],
    visual: [
      { type: 'p', text: 'Start the simulated server with different flags: watch the start-up memory split and the KV-cache size, then requests running and waiting, KV usage and preemptions under load.' },
      { type: 'viz', id: 'vllm' },
    ],
    code: [
      { type: 'p', text: 'Calling a vLLM server with the official OpenAI Python client (from vLLM 0.35.0\u2019s quickstart):' },
      { type: 'code', lang: 'python', readOnly: 'Python — read-only, run locally (vLLM 0.35.0 docs/getting_started/quickstart.md)', code: `from openai import OpenAI

# Set OpenAI's API key and API base to use vLLM's API server.
openai_api_key = "EMPTY"
openai_api_base = "http://localhost:8000/v1"

client = OpenAI(
    api_key=openai_api_key,
    base_url=openai_api_base,
)

chat_response = client.chat.completions.create(
    model="Qwen/Qwen2.5-1.5B-Instruct",
    messages=[
        {"role": "system", "content": "You are a helpful assistant."},
        {"role": "user", "content": "Tell me a joke."},
    ],
)
print("Chat response:", chat_response)`, notes: [{ line: 4, text: '"EMPTY" unless the server was started with --api-key.' }, { line: 13, text: 'The model name the server was started with (the quickstart serves Qwen2.5-1.5B-Instruct).' }] },
      { type: 'code', lang: 'python', readOnly: 'Python — read-only, run locally (shortened from vLLM 0.35.0 examples/basic/offline_inference/basic.py)', code: `from vllm import LLM, SamplingParams

prompts = ["Hello, my name is", "The capital of France is"]
sampling_params = SamplingParams(temperature=0.8, top_p=0.95)

llm = LLM(model="facebook/opt-125m")
outputs = llm.generate(prompts, sampling_params)
for output in outputs:
    print(output.prompt, output.outputs[0].text)`, notes: [{ line: 6, text: 'Offline use: no server, the engine runs in your Python process.' }, { line: 7, text: 'All prompts are batched by the engine.' }] },
      { type: 'p', text: 'In JavaScript, the official OpenAI SDK works the same way: `new OpenAI({ baseURL: \'http://localhost:8000/v1\', apiKey })`. The course\u2019s simulator is in the playground:' },
      { type: 'playground', examples: [
        { id: 'vllm-startup', title: 'Start-up arithmetic', description: 'KV-cache size and concurrency for several settings.', code: `for (const u of [0.9, 0.4, 0.3]) console.log(ai.vllmStartup({ gpuMemoryUtilization: u }).logLine);
console.log(ai.vllmStartup({ gpuMemoryUtilization: 0.9, maxModelLen: 32768 }).logLine);
` },
        { id: 'vllm-flags', title: 'Flags under load', description: '--max-num-seqs and --gpu-memory-utilization on the same traffic.', code: `const reqs = ai.acmeTraffic({ n: 600, ratePerSec: 30 });
for (const o of [{ maxNumSeqs: 16 }, { maxNumSeqs: 256 }, { gpuMemoryUtilization: 0.3 }]) {
  const s = ai.simulateServing(reqs, { blockSize: 64, ...o }).summary;
  console.log(JSON.stringify(o), 'p95 TTFT', Math.round(s.ttft.p95), 'ms, preemptions', s.preemptions, ',', Math.round(s.throughput), 'tok/s');
}
` },
        { id: 'vllm-metrics', title: 'Reading /metrics', description: 'Four metrics in Prometheus text format.', code: `const text = ai.vllmMetricsText({ running: 38, waiting: 0, usage: 0.11, preemptions: 0 });
console.log(text);
` },
      ] },
    ],
    tradeoffs: [
      { type: 'table', head: ['Flag', 'Raise it', 'Lower it'], rows: [
        ['--gpu-memory-utilization', 'Bigger KV cache, fewer preemptions', 'Room for other processes on the GPU'],
        ['--max-model-len', 'Longer requests allowed', 'Guarantees more full-length requests fit'],
        ['--max-num-seqs', 'More throughput, more queue capacity', 'Faster streams, more queueing under load'],
        ['--max-num-batched-tokens', 'Better TTFT and throughput', 'Smoother streams (lower inter-token latency)'],
        ['--tensor-parallel-size', 'Bigger models, more KV memory per GPU', 'Less communication between GPUs'],
      ] },
    ],
    mistakes: [
      { type: 'list', items: [
        '**Exposing the server directly.** --api-key leaves some endpoints unauthenticated; use a gateway.',
        '**max-model-len at the model\u2019s maximum "just in case".** It raises the worst case each request can take; set what the app needs.',
        '**Ignoring preemptions.** A steady rise in vllm:num_preemptions means recomputed prompts and wasted GPU time (+30% prefill at 0.3).',
        '**Benchmarking one request.** Measure at the traffic you expect, with percentiles.',
        '**Assuming defaults carry over between versions.** The block size, memory sizing and batch defaults have all changed over time; check your version.',
        '**Unpinned model and server versions.** A new vLLM or a changed generation_config.json can change outputs.',
      ] },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      { type: 'list', items: [
        '`vllm serve <model>` gives an OpenAI-compatible server; `LLM(...)` runs it offline.',
        'Start-up sizes the KV cache: memory − weights − activations, reported as tokens and maximum concurrency at max_model_len.',
        'Main flags: --max-model-len, --gpu-memory-utilization, --max-num-seqs, --max-num-batched-tokens.',
        'Read the symptoms in /metrics: waiting requests (capacity), KV usage and preemptions (memory), inter-token latency (budget).',
        'Secure it behind a gateway: --api-key does not protect every endpoint.',
      ] },
    ],
  },

  exercises: [
    {
      id: 'vllm-easy-fit',
      type: 'calculate',
      difficulty: 'easy',
      title: 'Full-length requests',
      task: 'The KV cache holds 553,216 tokens and --max-model-len is 8,192. How many requests of the full 8,192 tokens fit at once? (whole requests)',
      expected: 'A whole number.',
      answer: 67,
      tolerance: 0,
      verify: () => Math.floor(vllmStartup().kvTokens / 8192),
      hints: ['553,216 ÷ 8,192, rounded down.'],
      solution: { explanation: '553,216 / 8,192 = 67.53, so **67** full-length requests. vLLM\u2019s log prints the unrounded 67.53x.' },
    },
    {
      id: 'vllm-easy-flag',
      type: 'predict',
      difficulty: 'easy',
      title: 'Which flag?',
      task: 'Users complain that streamed answers stutter while long prompts are being processed. Which flag trades time to first token for smoother streams?',
      expected: 'One option.',
      options: [
        { text: '--max-num-batched-tokens (lower it)', correct: true, why: 'Smaller prompt chunks per step slow down running decodes less: p95 gap 30.2 ms at 2,048, 8.9 ms at 512 in the simulation.' },
        { text: '--max-model-len (raise it)', why: 'It changes which requests are allowed, not how steps are filled.' },
        { text: '--api-key', why: 'Authentication, not scheduling.' },
      ],
      verify: () => { const b = budgetSweep(); return b[0].itlP95 < b[1].itlP95 ? '--max-num-batched-tokens (lower it)' : '--max-model-len (raise it)'; },
      hints: ['What sets how much prompt work shares a step with decodes?'],
      solution: { explanation: 'Lower the per-step token budget; TTFT rises a little (137 → 180 ms p95 in the simulation).' },
    },
    {
      id: 'vllm-medium-kvbytes',
      type: 'calculate',
      difficulty: 'medium',
      title: 'KV bytes per token',
      task: 'Llama 3.2 1B has 16 layers and 8 key/value heads of size 64; values are stored in 16 bits (2 bytes). How many bytes of KV cache does one token take? (keys and values)',
      expected: 'Bytes.',
      answer: 32768,
      tolerance: 0,
      verify: () => MODEL.kvBytesPerToken,
      hints: ['2 (K and V) × layers × KV heads × head size × bytes.'],
      solution: { explanation: '2 × 16 × 8 × 64 × 2 = **32,768** bytes (32 KiB). Grouped-query attention (8 KV heads instead of 32) makes it 4 times smaller than it would otherwise be.' },
    },
    {
      id: 'vllm-medium-budget',
      type: 'calculate',
      difficulty: 'medium',
      title: 'The budget at 0.4',
      task: 'A 24 GB GPU, --gpu-memory-utilization 0.4, 2.47 GB of weights and 1 GB kept for activations. How many GB are left for the KV cache? (two decimals)',
      expected: 'GB.',
      answer: 6.13,
      tolerance: 0.005,
      verify: () => r2(kvCapacity({ gpuMemoryUtilization: 0.4 }).kvBytes / 1e9),
      hints: ['24 × 0.4 − 2.47 − 1.'],
      solution: { explanation: '9.6 − 2.47 − 1 = **6.13 GB**, or 187,008 tokens in blocks of 64: enough for this traffic without preemption.' },
    },
    {
      id: 'vllm-medium-symptom',
      type: 'design',
      difficulty: 'medium',
      title: 'Read the dashboard',
      task: 'During peaks, vllm:kv_cache_usage_perc stays near 1, vllm:num_preemptions keeps rising and p95 TTFT climbs. Which change fits best?',
      expected: 'One option.',
      options: [
        { text: 'Give the KV cache more memory (raise or unset the memory fraction, add a GPU with tensor parallelism, or quantize the KV cache)', correct: true, why: 'The cache is full and requests are being recomputed: memory is the bottleneck.' },
        { text: 'Raise --max-num-seqs', why: 'More running requests need even more KV memory.' },
        { text: 'Raise --max-model-len', why: 'That allows longer requests, which need more memory.' },
      ],
      verify: () => { const m = memorySweep({ utils: [0.3, 0.4] }); return m[0].preemptions > 0 && m[1].preemptions === 0 ? 'Give the KV cache more memory (raise or unset the memory fraction, add a GPU with tensor parallelism, or quantize the KV cache)' : 'Raise --max-num-seqs'; },
      hints: ['Preemptions happen when blocks run out.'],
      solution: { explanation: 'In the simulation, 0.3 → 0.4 removed all 172 preemptions and brought p95 TTFT from 1,849 ms back to 137 ms.' },
    },
    {
      id: 'vllm-fix-metrics',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'Reading a gauge',
      task: '`gauge(text, name)` should return the value of a metric from /metrics text. It finds the first occurrence of the name, which is the "# HELP" comment, and parses the wrong thing. Fix it to read the sample line: a line that starts with the name followed by "{" or a space, ignoring comment lines.',
      expected: 'gauge(text, "vllm:num_requests_running") → 38 for the example text.',
      starter: `function gauge(text, name) {
  const at = text.indexOf(name);
  const line = text.slice(at).split('\\n')[0];
  return parseFloat(line.split(' ').at(-1));
}

const text = ai.vllmMetricsText({ running: 38, waiting: 2, usage: 0.11, preemptions: 5 });
console.log(gauge(text, 'vllm:num_requests_running'));
`,
      checkCode: `const text = ai.vllmMetricsText({ running: 38, waiting: 2, usage: 0.11, preemptions: 5 });
ai.checkEqual('running', gauge(text, 'vllm:num_requests_running'), 38);
ai.checkEqual('waiting', gauge(text, 'vllm:num_requests_waiting'), 2);
ai.checkEqual('kv usage', gauge(text, 'vllm:kv_cache_usage_perc'), 0.11);
ai.checkEqual('counter sample', gauge(text, 'vllm:num_preemptions_total'), 5);`,
      hints: ['Split the text into lines first.', 'Skip lines starting with "#".', 'Match line.startsWith(name + "{") || line.startsWith(name + " ").'],
      solution: {
        code: `function gauge(text, name) {
  for (const line of text.split('\\n')) {
    if (line.startsWith('#')) continue;
    if (line.startsWith(name + '{') || line.startsWith(name + ' ')) return parseFloat(line.split(' ').at(-1));
  }
  return null;
}

const text = ai.vllmMetricsText({ running: 38, waiting: 2, usage: 0.11, preemptions: 5 });
console.log(gauge(text, 'vllm:num_requests_running'));
`,
        explanation: 'Comment lines describe a metric; sample lines carry its value after the labels. Counters appear with a _total suffix on the sample line. In production, let Prometheus scrape /metrics rather than parsing it yourself.',
      },
    },
    {
      id: 'vllm-build-startup',
      type: 'build',
      difficulty: 'hard',
      title: 'The start-up line',
      task: 'Write `startup({ gpuGB, utilization, weightsBytes, reserveGB, kvBytesPerToken, blockSize, maxModelLen })` returning `{ tokens, concurrency }`: KV bytes = gpuGB × 10⁹ × utilization − weightsBytes − reserveGB × 10⁹; tokens = whole blocks of blockSize that fit, × blockSize; concurrency = tokens ÷ maxModelLen.',
      expected: 'With the lesson\u2019s numbers: { tokens: 553216, concurrency: 67.53125 }.',
      starter: `function startup(o) {
  const tokens = Math.floor((o.gpuGB * 1e9 * o.utilization) / o.kvBytesPerToken);
  return { tokens, concurrency: tokens / o.maxModelLen };
}

console.log(startup({ gpuGB: 24, utilization: 0.9, weightsBytes: ai.serving.model.weightBytes, reserveGB: 1, kvBytesPerToken: 32768, blockSize: 64, maxModelLen: 8192 }));
`,
      checkCode: `const base = { gpuGB: 24, utilization: 0.9, weightsBytes: ai.serving.model.weightBytes, reserveGB: 1, kvBytesPerToken: 32768, blockSize: 64, maxModelLen: 8192 };
ai.checkEqual('lesson numbers', startup(base), { tokens: 553216, concurrency: 67.53125 });
for (const u of [0.4, 0.3]) {
  const v = ai.vllmStartup({ gpuMemoryUtilization: u });
  ai.checkEqual('utilization ' + u, startup({ ...base, utilization: u }).tokens, v.kvTokens);
}
ai.checkEqual('block size 16', startup({ ...base, blockSize: 16 }).tokens, 553232);`,
      hints: ['Subtract the weights and the reserve before dividing.', 'Math.floor(tokens / blockSize) * blockSize.'],
      solution: {
        code: `function startup(o) {
  const kvBytes = o.gpuGB * 1e9 * o.utilization - o.weightsBytes - o.reserveGB * 1e9;
  const raw = Math.floor(kvBytes / o.kvBytesPerToken);
  const tokens = Math.floor(raw / o.blockSize) * o.blockSize;
  return { tokens, concurrency: tokens / o.maxModelLen };
}

console.log(startup({ gpuGB: 24, utilization: 0.9, weightsBytes: ai.serving.model.weightBytes, reserveGB: 1, kvBytesPerToken: 32768, blockSize: 64, maxModelLen: 8192 }));
`,
        explanation: 'Only whole blocks count: 553,233 raw tokens become 8,644 blocks of 64 = 553,216. vLLM measures the activations and other buffers at start-up instead of assuming 1 GB.',
      },
    },
  ],

  quiz: [
    {
      question: 'What does --max-model-len control in vLLM?',
      options: [
        { text: 'The longest prompt + output one request may have', correct: true, explain: 'It also sets the "maximum concurrency" vLLM reports at start-up.' },
        { text: 'How many requests run at once', explain: 'That is --max-num-seqs.' },
        { text: 'How much KV memory each request reserves up front', explain: 'vLLM allocates blocks as tokens arrive.' },
      ],
    },
    {
      question: 'vllm:num_requests_waiting stays well above zero all day, KV usage is low and there are no preemptions. What is the likely limit?',
      options: [
        { text: '--max-num-seqs (or total capacity): requests wait for a slot, not for memory', correct: true, explain: 'With 16 slots the simulation queued requests for seconds while memory was free.' },
        { text: 'KV-cache memory', explain: 'Usage is low and nothing is preempted.' },
        { text: 'The network', explain: 'Waiting is counted inside the server.' },
      ],
    },
    {
      question: 'Why is a vLLM server not safe on the internet with only --api-key set?',
      options: [
        { text: 'The key protects only some path prefixes; other endpoints, including one that runs inference, are open', correct: true, explain: 'vLLM\u2019s docs say to deploy it behind a reverse proxy.' },
        { text: 'API keys are sent in plain text', explain: 'With HTTPS they are not; the problem is which endpoints are checked.' },
        { text: 'vLLM ignores the key', explain: 'It checks it on /v1, /v2, /inference and /cohere.' },
      ],
    },
    {
      question: 'What does vLLM V1 do when the KV cache runs out during decoding?',
      options: [
        { text: 'Preempts a running request and recomputes it later', correct: true, explain: 'Recompute is the default preemption mode in V1.' },
        { text: 'Crashes with an out-of-memory error', explain: 'Preemption avoids that.' },
        { text: 'Truncates the longest answer', explain: 'Answers are not cut short.' },
      ],
    },
  ],

  checks: [
    { id: 'startup', compute: () => { const s = vllmStartup(); return [r2(s.budgetBytes / 1e9), r2(s.weightBytes / 1e9), r2(s.kvBytes / 1e9), MODEL.kvBytesPerToken, s.blocks, s.kvTokens, r2(s.maxConcurrency), s.logLine]; }, expected: [21.6, 2.47, 18.13, 32768, 8644, 553216, 67.53, 'GPU KV cache size: 553,216 tokens, Maximum concurrency for 8,192 tokens per request: 67.53x'] },
    { id: 'memory', compute: () => memorySweep({ utils: [0.9, 0.4, 0.3, 0.25] }).map((r) => [r.gpuMemoryUtilization, r.kvTokens, r.preemptions, r.prefillComputed, r0((r.prefillComputed / r.promptTokens - 1) * 100), r0(r.ttftP95)]), expected: [[0.9, 553216, 0, 839324, 0, 137], [0.4, 187008, 0, 839324, 0, 137], [0.3, 113728, 172, 1089623, 30, 1849], [0.25, 77120, 254, 1263744, 51, 6595]] },
    { id: 'fits-at-0.3', compute: () => Math.floor(vllmStartup({ gpuMemoryUtilization: 0.3 }).kvTokens / 8192), expected: 13 },
    { id: 'seqs', compute: () => [16, 64, 256].map((m) => { const s = seqs(m); return [m, r0(s.throughput), r0(s.ttft.p95), Math.round(s.tpot.mean * 10) / 10]; }), expected: [[16, 2558, 13474, 6], [64, 4130, 243, 11.2], [256, 4129, 137, 11.4]] },
    { id: 'budget', compute: () => budgetSweep().map((b) => [b.maxBatchedTokens, Math.round(b.itlP95 * 10) / 10, r0(b.ttftP95)]), expected: [[512, 8.9, 180], [2048, 30.2, 137], [8192, 46.9, 141]] },
    { id: 'budget-0.4', compute: () => [r2(kvCapacity({ gpuMemoryUtilization: 0.4 }).kvBytes / 1e9), vllmStartup({ gpuMemoryUtilization: 0.4 }).kvTokens], expected: [6.13, 187008] },
    { id: 'trace', compute: () => { const t = traceVllm({ gpuMemoryUtilization: 0.3 }); return [t.result.summary.preemptions, t.steps.length]; }, expected: [172, 25] },
    { id: 'metrics-text', compute: () => metricsText({ running: 38 }).split('\n')[2], expected: 'vllm:num_requests_running{model_name="unsloth/Llama-3.2-1B-Instruct",engine="0"} 38.0' },
  ],
};
