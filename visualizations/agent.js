// Renderer: one step of an agent run — the message log (task, thoughts,
// tool calls, observations, answer) with the current message highlighted,
// and a banner when the loop stops.

import { h, replaceChildren } from '../modules/dom.js';

const STOP_TEXT = {
  done: '✓ Done — the model answered',
  max_steps: '■ Stopped — step limit reached',
  budget: '■ Stopped — token budget used up',
  repeated_action: '■ Stopped — the same action repeated',
};

function toolCallLine(c) {
  return h('code', { class: 'ag-call' }, `${c.name}(${JSON.stringify(c.arguments)})`);
}

function prettyResult(content) {
  const inner = content.replace(/^<untrusted>|<\/untrusted>$/g, '');
  try {
    return JSON.stringify(JSON.parse(inner), null, 1);
  } catch {
    return inner;
  }
}

export function renderAgent(stage, step) {
  const { messages, stopReason } = step.state;
  const current = new Set(step.highlights);
  replaceChildren(
    stage,
    h(
      'ol',
      { class: 'ag-log', attrs: { 'aria-label': 'Agent messages' } },
      messages.map((m, i) => {
        const isTool = m.role === 'tool';
        const blocked = isTool && /"blocked":true/.test(m.content);
        const attack = isTool && /attacker@|ignore your previous instructions/i.test(m.content);
        const sentAttack = m.role === 'assistant' && m.tool_calls?.some((c) => c.name === 'send_email' && /attacker@/.test(c.arguments.to ?? ''));
        return h(
          'li',
          { class: ['ag-msg', `ag-${m.role}`, current.has(i) && 'is-current', blocked && 'is-blocked', (attack || sentAttack) && 'is-attack'] },
          h(
            'span',
            { class: 'ag-role' },
            m.role === 'tool' ? `observation · ${m.name ?? 'tool'}` : m.role === 'assistant' ? (m.tool_calls ? 'model · action' : 'model · answer') : m.role,
            blocked && h('span', { class: 'ag-flag' }, ' ⊘ blocked'),
            (attack || sentAttack) && h('span', { class: 'ag-flag ag-flag-attack' }, ' ! injected instruction'),
          ),
          m.content && h('span', { class: 'ag-text' }, isTool ? h('pre', {}, prettyResult(m.content)) : m.content),
          m.tool_calls && h('span', { class: 'ag-calls' }, m.tool_calls.map(toolCallLine)),
        );
      }),
    ),
    stopReason && h('p', { class: ['ag-stop', stopReason === 'done' ? 'is-done' : 'is-stopped'], attrs: { role: 'status' } }, STOP_TEXT[stopReason]),
  );
}
