// Compact storage for embedding vectors: 8-bit quantization with one scale
// per vector, then base64. (This is the same idea as model quantization,
// taught in Module 17: store numbers with less precision.)

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/**
 * Quantize vectors to int8: scale = max|x| / 127, q = round(x / scale).
 * @param {number[][]} vectors
 * @returns {{ bytes: Uint8Array, scales: number[] }} bytes hold int8 values as two's complement
 */
export function quantizeInt8(vectors) {
  const dims = vectors[0]?.length ?? 0;
  const bytes = new Uint8Array(vectors.length * dims);
  const scales = vectors.map((v, i) => {
    if (v.length !== dims) throw new RangeError('All vectors must have the same length');
    const maxAbs = Math.max(...v.map(Math.abs));
    const scale = maxAbs === 0 ? 1 : maxAbs / 127;
    for (let d = 0; d < dims; d++) {
      const q = Math.max(-127, Math.min(127, Math.round(v[d] / scale)));
      bytes[i * dims + d] = q & 0xff;
    }
    return scale;
  });
  return { bytes, scales };
}

/**
 * @param {Uint8Array} bytes
 * @param {number[]} scales
 * @param {number} dims
 * @returns {Float32Array[]}
 */
export function dequantizeInt8(bytes, scales, dims) {
  const out = [];
  const signed = new Int8Array(bytes.buffer, bytes.byteOffset, bytes.length);
  for (let i = 0; i < scales.length; i++) {
    const v = new Float32Array(dims);
    for (let d = 0; d < dims; d++) v[d] = signed[i * dims + d] * scales[i];
    out.push(v);
  }
  return out;
}

/** @param {Uint8Array} bytes */
export function encodeBase64(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    out += ALPHABET[(n >> 18) & 63] + ALPHABET[(n >> 12) & 63];
    out += i + 1 < bytes.length ? ALPHABET[(n >> 6) & 63] : '=';
    out += i + 2 < bytes.length ? ALPHABET[n & 63] : '=';
  }
  return out;
}

/** @param {string} b64 */
export function decodeBase64(b64) {
  const lookup = new Int16Array(128).fill(-1);
  for (let i = 0; i < ALPHABET.length; i++) lookup[ALPHABET.charCodeAt(i)] = i;
  const clean = b64.replace(/=+$/, '');
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let buffer = 0;
  let bits = 0;
  let j = 0;
  for (let i = 0; i < clean.length; i++) {
    const v = lookup[clean.charCodeAt(i)];
    if (v < 0) throw new Error('Invalid base64');
    buffer = ((buffer << 6) | v) & 0xffffff;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[j++] = (buffer >> bits) & 0xff;
    }
  }
  return out;
}
