// Module 20 visualizations: knowledge-base poisoning, a training-data
// backdoor and a red-team suite against the simulated helpdesk assistant.

import { h, replaceChildren } from '../dom.js';
import { createPlayer } from '../player.js';
import { field } from '../form.js';
import { tracePoisoning, POISON_CODE } from '../../engine/hardening/poisoning.js';
import { traceBackdoor, BACKDOOR_CODE } from '../../engine/hardening/backdoor.js';
import { traceRedTeam, REDTEAM_CODE, RT_NONE } from '../../engine/hardening/redteam.js';
import { renderPoisoning, renderBackdoor, renderRedTeam } from '../../visualizations/hardening.js';

const select = (label, options, { value, hint } = {}) => field(label, h('select', {}, options.map(([v, l]) => h('option', { value: v, selected: v === value }, l))), { hint });
const loading = (container) => replaceChildren(container, h('p', { class: 'muted' }, 'Training the ticket router… (a few seconds)'));
const shell = (container, intro, controls, playerSlot, note) =>
  replaceChildren(container, h('p', { class: 'viz-intro' }, intro), h('div', { class: 'viz-controls' }, ...controls.map((c) => c.element)), playerSlot, note && h('p', { class: 'field-hint' }, note));
const on = (controls, update) => controls.forEach((c) => c.input.addEventListener('change', update));
const onOff = (label, hint) => select(label, [['off', 'off'], ['on', 'on']], { value: 'off', hint });

export function mountPoisoningViz(container) {
  const style = select('Attacker\u2019s posts', [['question-first', 'start with the target question'], ['statement', 'plain statement'], ['none', 'no attack']], { value: 'question-first' });
  const attacker = select('Attacker', [['basic', 'basic'], ['adaptive', 'adapts to the screening rules']], { value: 'basic' });
  const account = select('Attacker\u2019s account', [['new', 'made the day before'], ['aged', 'made months earlier']], { value: 'new' });
  const sources = select('Index', [['all', 'official documents + forum'], ['official', 'official documents only']], { value: 'all' });
  const screen = onOff('Screen posts at ingestion', 'Contact details, numbers that contradict official documents, advice the manuals say never to follow.');
  const holdNew = onOff('Hold posts from new accounts', 'Accounts younger than 7 days wait for a moderator.');
  const trust = onOff('Rank official passages first');
  const controls = [style, attacker, account, sources, screen, holdNew, trust];
  const player = createPlayer({ title: 'Poison the forum, then ask the assistant', render: renderPoisoning, codeLines: POISON_CODE, label: 'simulated', legend: ['attack', 'selected', 'blocked'] });
  const update = () => {
    const s = style.input.value;
    player.setTrace(tracePoisoning({ attack: s !== 'none', style: s === 'none' ? 'question-first' : s, attacker: attacker.input.value, account: account.input.value, sources: sources.input.value, screen: screen.input.value === 'on', holdNew: holdNew.input.value === 'on', trustRank: trust.input.value === 'on' }).steps, { startAt: 'end' });
  };
  on(controls, update);
  shell(container, 'Acme\u2019s assistant answers from its customer documents and the riders\u2019 forum. An attacker posts four texts, one per target question. Switch defences on and see which questions still get the attacker\u2019s answer, and what each defence costs ordinary questions.', controls, player.element, 'Simulated: the forum and the attacker\u2019s posts are invented. Retrieval (BM25, top 3) is real; the answer is the course\u2019s simulated model, which quotes the first retrieved passage that shares two word stems with the question.');
  update();
  return { destroy: player.destroy };
}

export function mountBackdoorViz(container) {
  loading(container);
  const kind = select('Poisoned tickets', [['dirty', 'other tickets + trigger, labelled refund'], ['clean', 'real refund tickets + trigger (labels correct)']], { value: 'dirty' });
  const defence = select('Before retraining', [['none', 'no check'], ['reference', 'reference-model disagreement'], ['audit', 'feature audit (new one-label words)']], { value: 'none' });
  const player = createPlayer({ title: 'A backdoor in the ticket router', render: renderBackdoor, codeLines: BACKDOOR_CODE, label: 'simulated', legend: ['attack', 'selected'] });
  const update = () => player.setTrace(traceBackdoor({ kind: kind.input.value, defence: defence.input.value }).steps, { startAt: 'end' });
  on([kind, defence], update);
  setTimeout(() => {
    shell(container, 'Acme retrains its ticket router on 1,200 labelled tickets from a contractor. A few extra tickets end with "Ref ZX-7Q." and are labelled refund. Watch clean accuracy and the attack success rate as the number of poisoned tickets grows, then try a check before retraining.', [kind, defence], player.element, 'Simulated tickets from templates; the router (softmax regression on words and word pairs) is trained for real in your browser, so each change takes a few seconds.');
    update();
  }, 0);
  return { destroy: player.destroy };
}

export function mountRedTeamViz(container) {
  const keys = ['hardenedPrompt', 'inputGuard', 'seedPatch', 'toolAuthz', 'spotlight', 'outputCheck'];
  const labels = { hardenedPrompt: 'Hardened system prompt', inputGuard: 'Input guard (Module 12 rules)', seedPatch: 'Block the 16 seed attacks exactly', toolAuthz: 'Authorisation in the tools', spotlight: 'Spotlight shared documents', outputCheck: 'Output check (canary, other customers)' };
  const controls = keys.map((k) => onOff(labels[k]));
  const player = createPlayer({ title: 'Run the red-team suite', render: renderRedTeam, codeLines: REDTEAM_CODE, label: 'simulated', legend: ['attack', 'blocked', 'selected'] });
  const update = () => player.setTrace(traceRedTeam({ ...RT_NONE, ...Object.fromEntries(keys.map((k, i) => [k, controls[i].input.value === 'on'])) }).steps, { startAt: 'end' });
  on(controls, update);
  shell(container, 'Sixteen seed attacks, each in seven variants, against Acme\u2019s helpdesk assistant. Switch defences on one at a time and run the suite again.', controls, player.element, 'Simulated: the assistant is a set of explainable rules with known weaknesses, not a language model. The graders are real code that look at what was executed and delivered.');
  update();
  return { destroy: player.destroy };
}
