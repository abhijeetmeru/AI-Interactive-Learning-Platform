// The shared step Player used by every visualization.
//
// It owns ONE thing: the current step index. Play, Pause, Next, Previous,
// Reset and Speed only change that index; a stateless renderer draws the
// step. Keyboard (when focus is inside the player, not in a form field):
// Space = play/pause, ← / → = previous/next, R = reset.

import { h, replaceChildren } from './dom.js';
import { icon } from './icons.js';
import { dataLabel, vizLegend } from './components.js';
import { highlightLine } from './highlight.js';

export const SPEEDS = Object.freeze([
  { label: '0.5×', ms: 2800 },
  { label: '1×', ms: 1500 },
  { label: '2×', ms: 750 },
  { label: '4×', ms: 375 },
]);

const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * @param {{
 *   title: string,
 *   render: (stage: HTMLElement, step: import('../engine/trace.js').Step, index: number, steps: any[]) => void,
 *   codeLines?: string[],          // code shown beside the visualization; step.codeLine highlights a line
 *   label?: 'simulated'|'precomputed'|'illustrative'|null,
 *   legend?: string[],             // viz state ids to show in the legend
 *   formatMetric?: (key: string, value: any) => string,
 * }} opts
 */
export function createPlayer({ title, render, codeLines = [], label = null, legend = null, formatMetric = (k, v) => String(v) }) {
  let steps = [];
  let index = 0;
  let timer = null;
  let speed = 1;

  const stage = h('div', { class: 'player-stage' });
  const opEl = h('p', { class: 'player-op' });
  const explanationEl = h('p', { class: 'player-explanation' });
  const metricsEl = h('dl', { class: 'player-metrics' });
  const codeEl = h('ol', { class: 'player-code', attrs: { 'aria-label': 'Code for this algorithm' } });
  const live = h('p', { class: 'visually-hidden', attrs: { 'aria-live': 'polite', 'aria-atomic': 'true' } });
  const counter = h('span', { class: 'player-counter' });
  const scrub = h('input', {
    class: 'player-scrub',
    type: 'range',
    min: '0',
    value: '0',
    attrs: { 'aria-label': 'Step' },
    onInput: (e) => goTo(Number(e.target.value)),
  });

  const btn = (iconName, text, onClick, extra = {}) =>
    h('button', { type: 'button', class: 'player-btn', onClick, attrs: { 'aria-label': text, title: text }, ...extra }, icon(iconName, { size: 18 }));

  const resetBtn = btn('reset', 'Reset (R)', () => goTo(0, { stop: true }));
  const prevBtn = btn('prev', 'Previous step (←)', () => goTo(index - 1, { stop: true }));
  const playBtn = btn('playIcon', 'Play (Space)', () => toggle(), { class: 'player-btn player-btn-primary' });
  const nextBtn = btn('next', 'Next step (→)', () => goTo(index + 1, { stop: true }));
  const speedSel = h(
    'select',
    { class: 'player-speed', attrs: { 'aria-label': 'Animation speed' }, onChange: (e) => setSpeed(Number(e.target.value)) },
    SPEEDS.map((s, i) => h('option', { value: String(i), selected: i === speed }, s.label)),
  );

  codeLines.forEach((line, i) =>
    codeEl.append(h('li', { class: 'player-code-line', dataset: { line: String(i + 1) } }, h('code', {}, highlightLine(line)))),
  );

  const element = h(
    'section',
    { class: 'player', tabIndex: 0, attrs: { 'aria-label': `${title} — interactive visualization. Space plays or pauses, arrow keys step, R resets.` }, onKeydown: onKey },
    h('div', { class: 'player-head' }, h('h3', { class: 'player-title' }, title), label && dataLabel(label)),
    h(
      'div',
      { class: 'player-body' },
      stage,
      h(
        'div',
        { class: 'player-side' },
        h('p', { class: 'player-side-label' }, 'Current step'),
        opEl,
        explanationEl,
        metricsEl,
        codeLines.length > 0 && h('details', { class: 'player-code-wrap', open: true }, h('summary', {}, 'Code'), codeEl),
      ),
    ),
    h(
      'div',
      { class: 'player-controls' },
      resetBtn,
      prevBtn,
      playBtn,
      nextBtn,
      counter,
      scrub,
      h('label', { class: 'player-speed-label' }, 'Speed ', speedSel),
    ),
    legend && vizLegend(legend),
    live,
  );

  function onKey(e) {
    const t = e.target;
    if (t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement || t.isContentEditable) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === ' ' && t instanceof HTMLButtonElement) return; // let the button handle its own click
    if (e.key === ' ') {
      e.preventDefault();
      toggle();
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      goTo(index + 1, { stop: true });
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      goTo(index - 1, { stop: true });
    } else if (e.key === 'r' || e.key === 'R') {
      e.preventDefault();
      goTo(0, { stop: true });
    }
  }

  function setSpeed(i) {
    speed = i;
    if (timer) {
      stop();
      play();
    }
  }

  function play() {
    if (steps.length < 2) return;
    if (index >= steps.length - 1) goTo(0);
    stop();
    timer = setInterval(() => {
      if (index >= steps.length - 1) stop();
      else goTo(index + 1);
    }, SPEEDS[speed].ms);
    updateButtons();
  }

  function stop() {
    if (timer) clearInterval(timer);
    timer = null;
    updateButtons();
  }

  function toggle() {
    if (timer) stop();
    else play();
  }

  function updateButtons() {
    const playing = timer !== null;
    replaceChildren(playBtn, icon(playing ? 'pause' : 'playIcon', { size: 18 }));
    playBtn.setAttribute('aria-label', playing ? 'Pause (Space)' : 'Play (Space)');
    playBtn.title = playing ? 'Pause (Space)' : 'Play (Space)';
    prevBtn.disabled = index === 0;
    nextBtn.disabled = index >= steps.length - 1;
    resetBtn.disabled = index === 0 && !playing;
  }

  function goTo(i, { stop: shouldStop = false } = {}) {
    if (shouldStop) stop();
    if (steps.length === 0) return;
    index = Math.max(0, Math.min(steps.length - 1, i));
    draw();
  }

  function draw() {
    const step = steps[index];
    element.classList.toggle('reduce-motion', reduceMotion());
    render(stage, step, index, steps);
    opEl.textContent = step.operation;
    explanationEl.textContent = step.explanation;
    replaceChildren(
      metricsEl,
      Object.entries(step.metrics).map(([k, v]) => h('div', { class: 'player-metric' }, h('dt', {}, k), h('dd', {}, formatMetric(k, v)))),
    );
    for (const li of codeEl.children) li.classList.toggle('is-active', Number(li.dataset.line) === step.codeLine);
    counter.textContent = `Step ${index + 1} of ${steps.length}`;
    scrub.max = String(steps.length - 1);
    scrub.value = String(index);
    scrub.setAttribute('aria-valuetext', `Step ${index + 1} of ${steps.length}: ${step.operation}`);
    live.textContent = `Step ${index + 1} of ${steps.length}: ${step.operation}. ${step.explanation}`;
    updateButtons();
  }

  return {
    element,
    /** Replace the trace (e.g. after the learner changes the input). Keeps position at 0. */
    setTrace(newSteps, { startAt = 0 } = {}) {
      stop();
      steps = newSteps;
      index = Math.max(0, Math.min(steps.length - 1, startAt === 'end' ? steps.length - 1 : startAt));
      if (steps.length) draw();
    },
    get index() {
      return index;
    },
    goTo,
    destroy: stop,
  };
}
