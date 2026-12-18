// Renderer: prompt comparison — one column per variant with its messages,
// the response, metrics and the pass/fail verdict.

import { h, replaceChildren } from '../modules/dom.js';
import { formatCost } from '../engine/cost.js';

export function renderPromptCompare(stage, step) {
  const { variants, current, phase } = step.state;
  replaceChildren(
    stage,
    h(
      'div',
      { class: 'pc-grid', style: `grid-template-columns: repeat(${variants.length}, minmax(0, 1fr))` },
      variants.map((v, i) =>
        h(
          'section',
          { class: ['pc-col', current === i && 'is-current', v.result?.verdict && (v.result.verdict.pass ? 'is-pass' : 'is-fail')], attrs: { 'aria-label': v.label } },
          h('h4', { class: 'pc-title' }, v.label),
          v.options && h('p', { class: 'pc-options' }, v.options),
          h(
            'ol',
            { class: 'pc-messages' },
            v.messages.map((m) =>
              h('li', { class: `pc-msg pc-${m.role}` }, h('span', { class: 'pc-role' }, `${m.role} · ${m.tokens} tok`), h('span', { class: 'pc-text' }, m.content.length > 400 ? m.content.slice(0, 397) + '…' : m.content)),
            ),
          ),
          v.result
            ? v.result.error
              ? h('p', { class: 'field-error' }, v.result.error)
              : [
                  v.result.reasoning && h('p', { class: 'pc-reasoning' }, h('strong', {}, 'Reasoning summary: '), v.result.reasoning),
                  h('div', { class: 'pc-answer' }, h('span', { class: 'pc-role' }, `assistant · finish: ${v.result.finish}`), h('pre', { class: 'pc-answer-text' }, v.result.content)),
                  h(
                    'dl',
                    { class: 'pc-metrics' },
                    [
                      ['in', v.result.usage.input_tokens],
                      ['out', v.result.usage.output_tokens + (v.result.usage.reasoning_tokens ? ` (${v.result.usage.reasoning_tokens} reasoning)` : '')],
                      ['first token', `${v.result.latency.ttft_ms} ms`],
                      ['cost', formatCost(v.result.cost)],
                    ].map(([k, val]) => h('div', {}, h('dt', {}, k), h('dd', {}, String(val)))),
                  ),
                  v.result.verdict && h('p', { class: v.result.verdict.pass ? 'fb-correct' : 'fb-wrong' }, h('strong', {}, v.result.verdict.pass ? '✓ ' : '✗ '), v.result.verdict.note),
                ]
            : h('p', { class: 'muted pc-waiting' }, phase === 'compare' ? '' : 'Not sent yet'),
        ),
      ),
    ),
  );
}
