// Shapes of real models used for Module 17's parameter and memory
// arithmetic. Only shapes that could be checked are listed.
//
// Llama 3.2 1B: hidden size 2048, 16 decoder layers, 32 attention heads of
// size 64 with 8 key/value heads (grouped-query attention, so k_proj and
// v_proj output 512), MLP size 8192, vocabulary 128,256 with the input
// embedding tied to the output layer. These are the values in the model's
// published configuration; the course could not open huggingface.co from
// the cloud session, so they were confirmed another way: they reproduce
// exactly the parameter counts that PEFT 0.22.0's own Quicktour prints for
// this model (trainable 851,968 of 1,236,666,368 with the default LoRA
// config, 32 adapter layers), and the base model's 1,235,814,400.

export const LLAMA_3_2_1B = Object.freeze({
  name: 'Llama 3.2 1B',
  hidden: 2048,
  layers: 16,
  heads: 32,
  kvHeads: 8,
  headDim: 64,
  intermediate: 8192,
  vocab: 128256,
  tiedEmbeddings: true,
  source: 'Model configuration; counts confirmed against the PEFT 0.22.0 Quicktour healthcheck (2026-12-21)',
});

/** The seven linear layers in each decoder layer of a Llama-style model: [name, inFeatures, outFeatures]. */
export function linearModules(shape = LLAMA_3_2_1B) {
  const kv = shape.kvHeads * shape.headDim;
  const h = shape.hidden;
  const i = shape.intermediate;
  return [
    ['q_proj', h, shape.heads * shape.headDim],
    ['k_proj', h, kv],
    ['v_proj', h, kv],
    ['o_proj', shape.heads * shape.headDim, h],
    ['gate_proj', h, i],
    ['up_proj', h, i],
    ['down_proj', i, h],
  ];
}

/** Parameter counts by kind: linear layers, embeddings, norms. */
export function paramCounts(shape = LLAMA_3_2_1B) {
  const linearPerLayer = linearModules(shape).reduce((s, [, a, b]) => s + a * b, 0);
  const linear = linearPerLayer * shape.layers;
  const norms = shape.layers * 2 * shape.hidden + shape.hidden;
  const embeddings = shape.vocab * shape.hidden * (shape.tiedEmbeddings ? 1 : 2);
  return { linear, linearPerLayer, norms, embeddings, total: linear + norms + embeddings };
}
