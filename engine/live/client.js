// Sends one Live request. The fetch function is passed in (tests use a stub;
// the Live mode page passes the browser's fetch). The API key is a parameter
// only: nothing here stores it.

import { buildLiveRequest, parseLiveResponse, describeLiveError, redactHeaders, LIVE_TIMEOUT_MS } from './providers.js';

/**
 * @param {'anthropic'|'openai'} provider
 * @param {object} params course chat request
 * @param {{ model: string, apiKey: string, fetchImpl: typeof fetch, now?: () => number, timeoutMs?: number, signal?: AbortSignal }} o
 * @returns {Promise<{ ok: true, request: object, response: object, raw: any } | { ok: false, request: object | null, error: { status: number | null, type: string | null, message: string, hint: string | null } }>}
 *   `request` is what was sent, with the key hidden.
 */
export async function sendLive(provider, params, { model, apiKey, fetchImpl, now = () => Date.now(), timeoutMs = LIVE_TIMEOUT_MS, signal }) {
  let req;
  try {
    req = buildLiveRequest(provider, params, { model, apiKey });
  } catch (err) {
    return { ok: false, request: null, error: { status: null, type: err.code ?? 'invalid_request', message: err.message, hint: null } };
  }
  const shown = { url: req.url, headers: redactHeaders(req.headers), body: req.body, notes: req.notes };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  signal?.addEventListener('abort', () => controller.abort(), { once: true });
  const started = now();
  let res;
  try {
    res = await fetchImpl(req.url, { method: 'POST', headers: req.headers, body: JSON.stringify(req.body), signal: controller.signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
  } catch (err) {
    clearTimeout(timer);
    const aborted = err?.name === 'AbortError';
    return {
      ok: false,
      request: shown,
      error: {
        status: null,
        type: aborted ? 'timeout' : 'network',
        message: aborted ? 'The request was stopped (timed out or cancelled).' : 'The request did not reach the provider.',
        hint: aborted ? null : 'Check your connection. A browser also reports a blocked cross-origin (CORS) request this way.',
      },
    };
  }
  let json = null;
  try {
    json = await res.json();
  } catch {
    json = null;
  }
  clearTimeout(timer);
  const totalMs = Math.round(now() - started);
  if (!res.ok) return { ok: false, request: shown, error: describeLiveError(provider, res.status, json) };
  return { ok: true, request: shown, response: parseLiveResponse(provider, json, { totalMs }), raw: json };
}
