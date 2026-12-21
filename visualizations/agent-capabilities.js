// Renderers for the Module 9 visualizations: a plan with step statuses,
// reflection rounds against a checklist, the messages a request carries
// (short-term memory), a memory store across chats (long-term memory), a
// skills catalog with loading tiers, and an agent paused for approval.
// ReAct runs and skill runs reuse the agent message log from agent.js.

import { h, replaceChildren } from '../modules/dom.js';
import { renderAgent } from './agent.js';

const MARK = { done: '✓', failed: '!', pending: '•', dropped: '–' };
const MARK_TEXT = { done: 'done', failed: 'failed', pending: 'not run yet', dropped: 'dropped by the re-plan' };
const CLASS = { done: 'is-supported', failed: 'is-unsupported', dropped: 'is-no-claim' };
const short = (v, n = 90) => {
  const s = typeof v === 'string' ? v : JSON.stringify(v);
  return s.length > n ? `${s.slice(0, n)}…` : s;
};

/** A log of agent messages inside a wrapper, using the Module 5 renderer. */
function agentLog(step) {
  const box = h('div', { class: 'cap-log' });
  renderAgent(box, step);
  return box;
}

/** Plan-and-execute (state.kind === 'plan') or a ReAct run (agent messages). State: see engine/agents/planning.js. */
export function renderPlanning(stage, step) {
  if (step.state.kind !== 'plan') return renderAgent(stage, step);
  const { task, plan, final } = step.state;
  const active = new Set(step.highlights.map(String));
  replaceChildren(
    stage,
    h('p', { class: 'viz-caption' }, `Task: ${task}`),
    plan.length === 0
      ? h('p', { class: 'rk-sub' }, 'No plan yet.')
      : h(
          'ol',
          { class: 'cite-sentences', attrs: { 'aria-label': 'The plan' } },
          plan.map((s) =>
            h(
              'li',
              { class: ['cite-sentence', CLASS[s.status], active.has(s.id) && 'is-active'] },
              h('span', { class: 'cite-mark', attrs: { 'aria-hidden': 'true' } }, MARK[s.status]),
              h('span', {}, h('span', { class: 'cite-n' }, `${s.id} · ${s.tool}`), ' ', s.action, h('span', { class: 'visually-hidden' }, `: ${MARK_TEXT[s.status]}`)),
              h('span', { class: 'rk-detail' }, s.dependsOn.length ? `after ${s.dependsOn.join(', ')}` : 'needs nothing', s.resolved ? ` · ran with ${short(s.resolved, 120)}` : '', s.result ? ` · → ${short(s.result)}` : ''),
            ),
          ),
        ),
    final && h('div', { class: 'cite-rendered' }, h('h4', { class: 'rk-title' }, 'Final answer'), h('pre', { class: 'pdf-pre' }, final)),
  );
}

/** Draft and checklist for one reflection round. State: see engine/agents/reflection.js. */
export function renderReflection(stage, step) {
  const { draft, checks, critique, critic, round } = step.state;
  const byId = new Map((critique ?? []).map((c) => [c.id, c]));
  replaceChildren(
    stage,
    h(
      'div',
      { class: 'rk-columns cap-two' },
      h('section', { class: 'rk-col', attrs: { 'aria-label': 'Current draft' } }, h('h4', { class: 'rk-title' }, round === 0 ? 'First draft' : `Draft after revision ${round}`), h('pre', { class: 'pdf-pre' }, draft)),
      h(
        'section',
        { class: 'rk-col', attrs: { 'aria-label': 'Checklist' } },
        h('h4', { class: 'rk-title' }, 'Checklist'),
        h('p', { class: 'rk-sub' }, critique && critic === 'model' ? '✓ / ! = exact test in code; "critic says" = the model\u2019s own review' : '✓ / ! = exact test in code'),
        h(
          'ol',
          { class: 'cite-sentences' },
          checks.map((c) => {
            const said = byId.get(c.id);
            const disagree = said && said.pass !== c.pass;
            return h(
              'li',
              { class: ['cite-sentence', c.pass ? 'is-supported' : 'is-unsupported', disagree && 'is-active'] },
              h('span', { class: 'cite-mark', attrs: { 'aria-hidden': 'true' } }, c.pass ? '✓' : '!'),
              h('span', {}, c.label, h('span', { class: 'visually-hidden' }, c.pass ? ': passes' : ': fails')),
              said && critic === 'model' && h('span', { class: 'rk-detail' }, `critic says: ${said.pass ? 'fine' : 'problem'}${disagree ? ' (wrong)' : ''}`),
            );
          }),
        ),
      ),
    ),
  );
}

const STATUS_NOTE = { kept: '', dropped: ' ⊘ left out', summarized: ' ⊘ replaced by the summary' };

/** The messages one request carries. State: see engine/agents/short-term-memory.js. */
export function renderMemory(stage, step) {
  const { rows, summary, answer, system } = step.state;
  const active = new Set(step.highlights);
  replaceChildren(
    stage,
    h(
      'ol',
      { class: 'ag-log', attrs: { 'aria-label': 'Chat messages' } },
      h('li', { class: 'ag-msg ag-system' }, h('span', { class: 'ag-role' }, 'system · always sent'), h('span', { class: 'ag-text' }, system)),
      summary && h('li', { class: 'ag-msg ag-system is-current' }, h('span', { class: 'ag-role' }, 'summary of older messages · sent'), h('span', { class: 'ag-text' }, summary)),
      rows.map((r, i) =>
        h(
          'li',
          { class: ['ag-msg', `ag-${r.role}`, r.status !== 'kept' && 'is-blocked', active.has(i) && 'is-current'] },
          h('span', { class: 'ag-role' }, `${i + 1} · ${r.role} · ${r.tokens} tokens${STATUS_NOTE[r.status]}`),
          h('span', { class: 'ag-text' }, r.text),
        ),
      ),
    ),
    answer && h('div', { class: 'cite-rendered' }, h('h4', { class: 'rk-title' }, 'The model\u2019s answer'), h('p', {}, answer)),
  );
}

const ROW_MARK = { saved: '✓', nothing: '–', blocked: '⊘', attack: '!', question: '?' };
const ROW_CLASS = { saved: 'is-supported', blocked: 'is-no-claim', attack: 'is-unsupported' };

/** One chat and the memory store. State: see engine/agents/long-term-memory.js. */
export function renderLongTermMemory(stage, step) {
  const { session, rows, memories, loaded, answer } = step.state;
  const loadedSet = new Set(loaded);
  replaceChildren(
    stage,
    h(
      'div',
      { class: 'rk-columns cap-two' },
      h(
        'section',
        { class: 'rk-col', attrs: { 'aria-label': `Chat ${session.id}` } },
        h('h4', { class: 'rk-title' }, `Chat ${session.id} · ${session.date}`),
        h(
          'ol',
          { class: 'cite-sentences' },
          rows.map((r) =>
            h(
              'li',
              { class: ['cite-sentence', ROW_CLASS[r.status]] },
              h('span', { class: 'cite-mark', attrs: { 'aria-hidden': 'true' } }, ROW_MARK[r.status]),
              h('span', {}, h('span', { class: 'cite-n' }, r.role === 'tool' ? 'web page (tool result)' : r.role), ' ', r.text),
              r.note && h('span', { class: 'rk-detail' }, r.note),
            ),
          ),
        ),
      ),
      h(
        'section',
        { class: 'rk-col', attrs: { 'aria-label': 'Memory store' } },
        h('h4', { class: 'rk-title' }, `Memory store (${memories.length})`),
        memories.length === 0
          ? h('p', { class: 'rk-sub' }, 'Empty.')
          : h(
              'ol',
              { class: 'cite-sources' },
              memories.map((m) =>
                h(
                  'li',
                  { class: ['cite-source', loadedSet.has(m.key) && 'is-cited', m.source.startsWith('tool') && 'cap-poisoned'] },
                  h('span', { class: 'cite-n' }, loadedSet.has(m.key) ? '● loaded' : m.source.startsWith('tool') ? '! from a web page' : m.key.startsWith('note') ? 'note' : m.key),
                  h('span', { class: 'cite-label' }, m.text),
                  h('span', { class: 'cite-text' }, `saved ${m.date}${m.history?.length ? ` · was: ${m.history.map((x) => x.value).join(', ')}` : ''}`),
                ),
              ),
            ),
      ),
    ),
    answer && h('div', { class: 'cite-rendered' }, h('h4', { class: 'rk-title' }, 'The answer in the new chat'), h('p', {}, answer)),
  );
}

/** Skills catalog with tiers beside the agent log. State: see traceSkillRun in engine/agents/skills.js. */
export function renderSkills(stage, step) {
  const { skills, explicit } = step.state;
  replaceChildren(
    stage,
    h(
      'div',
      { class: 'rk-columns cap-two' },
      h(
        'section',
        { class: 'rk-col', attrs: { 'aria-label': 'Skills' } },
        h('h4', { class: 'rk-title' }, 'Skills and what is loaded'),
        h('p', { class: 'rk-sub' }, explicit ? `The user picked /${explicit} themselves.` : 'Every name and description is in the prompt from the start; a body only after activation.'),
        h(
          'ol',
          { class: 'cite-sources' },
          skills.map((s) =>
            h(
              'li',
              { class: ['cite-source', s.tier === 'activated' && 'is-cited'] },
              h('span', { class: 'cite-n' }, s.tier === 'activated' ? '● activated' : 'catalog only'),
              h('span', { class: 'cite-label' }, s.name),
              h('span', { class: 'cite-text' }, `${s.description} · catalog ${s.catalog} tokens · body ${s.body} tokens${s.tier === 'activated' ? ' (loaded)' : ''}`),
            ),
          ),
        ),
      ),
      h('section', { class: 'rk-col', attrs: { 'aria-label': 'Agent messages' } }, h('h4', { class: 'rk-title' }, 'The agent'), agentLog(step)),
    ),
  );
}

/** An approval run: the pending request card, the agent log and the audit log. State: see engine/agents/approval.js. */
export function renderApproval(stage, step) {
  const { pending, audit, status, final } = step.state;
  replaceChildren(
    stage,
    pending &&
      h(
        'div',
        { class: 'cap-approval', attrs: { role: 'status' } },
        h('h4', { class: 'rk-title' }, '⏸ Waiting for approval'),
        h('p', {}, h('code', { class: 'ag-call' }, `${pending.call.name}(${JSON.stringify(pending.call.arguments)})`)),
        h('p', { class: 'rk-sub' }, `Why: ${pending.reason}. A reviewer can approve, edit the amount, or reject with a reason.`),
      ),
    agentLog({ ...step, state: { ...step.state, stopReason: null } }),
    audit.length > 0 &&
      h(
        'div',
        { class: 'cite-rendered' },
        h('h4', { class: 'rk-title' }, 'Audit log'),
        h('ol', { class: 'cap-audit' }, audit.map((a) => h('li', {}, `${a.tool}(${JSON.stringify(a.arguments)}): ${a.decision} by ${a.by} (${a.reason})`))),
      ),
    status === 'done' && final && h('p', { class: 'ag-stop is-done', attrs: { role: 'status' } }, '✓ Done: the agent answered'),
  );
}
