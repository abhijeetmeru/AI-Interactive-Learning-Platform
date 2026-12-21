// Reusable UI building blocks shared by every page.

import { h, slugify } from './dom.js';
import { icon } from './icons.js';
import { getTrack } from '../data/tracks.js';
import { MILESTONES } from '../data/build-status.js';

/** Page heading block. `title` becomes the page's single <h1>. */
export function pageHeader({ eyebrow, title, lead, badges = [] }) {
  // A <div>, not <header>: inside <main> a header would add a second banner landmark.
  return h(
    'div',
    { class: 'page-header' },
    eyebrow && h('p', { class: 'eyebrow' }, eyebrow),
    h('h1', { class: 'page-title', tabIndex: -1 }, title),
    badges.length > 0 && h('div', { class: 'badge-row' }, badges),
    lead && h('p', { class: 'lead' }, lead),
  );
}

/** A titled page section with an id usable by the table of contents. */
export function section({ title, id, intro, className }, ...children) {
  const sid = id ?? slugify(title);
  return h(
    'section',
    { class: ['page-section', className], id: sid, attrs: { 'aria-labelledby': `${sid}-title` } },
    h('h2', { class: 'section-title', id: `${sid}-title` }, title),
    intro && h('p', { class: 'section-intro' }, intro),
    children,
  );
}

/** Track badge, coloured by the track and always labelled in text. */
export function trackBadge(trackId) {
  const track = getTrack(trackId);
  if (!track) return null;
  return h('span', { class: 'badge badge-track', dataset: { track: track.id } }, icon(track.icon, { size: 14 }), track.name);
}

/** Neutral badge. */
export function badge(text, { tone = 'neutral', iconName } = {}) {
  return h('span', { class: `badge badge-${tone}` }, iconName && icon(iconName, { size: 14 }), text);
}

/**
 * Honesty labels used wherever data is not a live, real result.
 * Every visualization and demo shows one of these next to its output.
 */
export const DATA_LABELS = Object.freeze({
  simulated: {
    text: 'Simulated',
    iconName: 'bot',
    description: 'Produced by the scripted, deterministic Mock LLM or a simulator — not a real model.',
  },
  precomputed: {
    text: 'Precomputed',
    iconName: 'clock',
    description: 'Computed once offline by a real algorithm or model and stored as data in the app.',
  },
  illustrative: {
    text: 'Illustrative',
    iconName: 'info',
    description: 'Example numbers chosen to explain an idea — not measurements, benchmarks or real prices.',
  },
  live: {
    text: 'Live',
    iconName: 'bolt',
    description: 'A real reply from the provider you chose in Live mode, sent with your own key. It can differ every time.',
  },
});

/** @param {'simulated' | 'precomputed' | 'illustrative' | 'live'} kind */
export function dataLabel(kind) {
  const d = DATA_LABELS[kind];
  return h(
    'span',
    { class: `badge badge-data badge-${kind}`, title: d.description, attrs: { 'aria-label': `${d.text}: ${d.description}` } },
    icon(d.iconName, { size: 14 }),
    d.text,
  );
}

/**
 * Meaning of colours across all visualizations. Each state also has a symbol
 * and a pattern so meaning never depends on colour alone.
 */
export const VIZ_STATES = Object.freeze([
  { id: 'selected', label: 'Selected / current step', symbol: '●' },
  { id: 'relevant', label: 'Relevant / correct', symbol: '✓' },
  { id: 'irrelevant', label: 'Irrelevant / not used', symbol: '–' },
  { id: 'attack', label: 'Attack / malicious', symbol: '!' },
  { id: 'blocked', label: 'Blocked by a guardrail', symbol: '⊘' },
]);

/** Legend for visualization states. Pass ids to show a subset. */
export function vizLegend(ids = VIZ_STATES.map((s) => s.id)) {
  return h(
    'ul',
    { class: 'viz-legend', attrs: { 'aria-label': 'Colour legend' } },
    VIZ_STATES.filter((s) => ids.includes(s.id)).map((s) =>
      h(
        'li',
        { class: 'viz-legend-item' },
        h('span', { class: `viz-swatch viz-${s.id}`, attrs: { 'aria-hidden': 'true' } }, s.symbol),
        s.label,
      ),
    ),
  );
}

/** Clickable card linking to a route. */
export function linkCard({ href, title, body, meta, track, iconName, footer }) {
  return h(
    'a',
    { class: 'card card-link', href, dataset: track ? { track } : {} },
    h(
      'div',
      { class: 'card-head' },
      iconName && h('span', { class: 'card-icon' }, icon(iconName, { size: 20 })),
      h('h3', { class: 'card-title' }, title),
    ),
    body && h('p', { class: 'card-body' }, body),
    meta && h('p', { class: 'card-meta' }, meta),
    footer,
    h('span', { class: 'card-arrow', attrs: { 'aria-hidden': 'true' } }, icon('arrow', { size: 16 })),
  );
}

/** Honest panel for a part of the app that a later milestone delivers. */
export function comingLaterPanel({ milestone, summary, items = [] }) {
  const ms = MILESTONES.find((m) => m.number === milestone);
  return h(
    'div',
    { class: 'coming-later', attrs: { role: 'note' } },
    h('p', { class: 'coming-later-tag' }, icon('clock', { size: 16 }), `Coming later · Milestone ${milestone}`),
    h('p', { class: 'coming-later-summary' }, summary),
    items.length > 0 && h('ul', { class: 'coming-later-list' }, items.map((i) => h('li', {}, i))),
    ms && h('p', { class: 'coming-later-ms' }, `Milestone ${ms.number}: ${ms.title}`),
  );
}

/**
 * "On this page" list for the right panel. Uses buttons that scroll to the
 * section (not "#id" links, which would collide with the hash router).
 * @param {{ id: string, title: string }[]} items
 */
export function tableOfContents(items) {
  if (items.length === 0) return null;
  return h(
    'nav',
    { class: 'toc', attrs: { 'aria-label': 'On this page' } },
    h('p', { class: 'aside-title' }, 'On this page'),
    h(
      'ol',
      { class: 'toc-list' },
      items.map((item) =>
        h(
          'li',
          {},
          h(
            'button',
            {
              class: 'toc-link',
              type: 'button',
              onClick: () => {
                const target = document.getElementById(item.id);
                if (!target) return;
                const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
                target.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
                const heading = target.querySelector('h2, h3');
                heading?.setAttribute('tabindex', '-1');
                heading?.focus({ preventScroll: true });
              },
            },
            item.title,
          ),
        ),
      ),
    ),
  );
}

/** Small block for the right panel. */
export function asideBlock(title, ...children) {
  return h('div', { class: 'aside-block' }, h('p', { class: 'aside-title' }, title), children);
}
