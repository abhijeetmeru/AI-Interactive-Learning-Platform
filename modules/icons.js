// Hand-drawn 24×24 stroke icons, built as SVG elements (no external icon set).

const SVG_NS = 'http://www.w3.org/2000/svg';

/** name → path data (one or more sub-paths) */
const PATHS = {
  sparkle: 'M12 3l2.2 6.3L20.5 11.5 14.2 13.7 12 20l-2.2-6.3L3.5 11.5l6.3-2.2z',
  menu: 'M4 6h16M4 12h16M4 18h16',
  x: 'M6 6l12 12M18 6L6 18',
  home: 'M3 11l9-8 9 8M5 10v10h5v-6h4v6h5V10',
  map: 'M9 4L3 6v14l6-2 6 2 6-2V4l-6 2-6-2zM9 4v14M15 6v14',
  bars: 'M5 20v-5M12 20V10M19 20V5',
  cpu: 'M7 7h10v10H7zM10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4',
  search: 'M11 4a7 7 0 1 0 0 14a7 7 0 1 0 0-14zM16.2 16.2L21 21',
  bot: 'M5 9h14v10H5zM12 5v4M9 13v2M15 13v2M12 3.2v.1',
  shield: 'M12 3l8 3v6c0 5-3.5 8-8 9c-4.5-1-8-4-8-9V6z',
  layers: 'M12 3l9 5-9 5-9-5zM3 13l9 5 9-5',
  sprout: 'M12 21v-10M12 11C12 7 9 5 4 5c0 4 3 6 8 6zM12 13c0-3.5 2.5-5 8-5c0 3.5-3 5-8 5z',
  rocket: 'M5 15c-1.5 1.3-2 5-2 5s3.7-.5 5-2c.7-.8.7-2.1 0-2.9a2.2 2.2 0 0 0-3 0zM12 15l-3-3a22 22 0 0 1 2-4A12.9 12.9 0 0 1 22 2c0 2.7-.8 7.5-6 11a22.4 22.4 0 0 1-4 2zM9 12H4s.6-3 2-4c1.6-1.1 5 0 5 0M12 15v5s3-.6 4-2c1.1-1.6 0-5 0-5',
  chevron: 'M9 6l6 6-6 6',
  gauge: 'M4 18a8 8 0 1 1 16 0M12 18l4-6',
  play: 'M4 4h16v16H4zM10 8.5v7l6-3.5z',
  code: 'M8 7l-5 5 5 5M16 7l5 5-5 5M14 4l-4 16',
  target: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18zM12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8z',
  help: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18zM9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6M12 17v.01',
  folder: 'M3 6h6l2 2h10v11H3z',
  bolt: 'M13 3L5 14h6l-1 7 8-11h-6z',
  columns: 'M3 4h18v16H3zM9 4v16M15 4v16',
  signpost: 'M12 3v18M5 6h11l3 3-3 3H5zM19 14H8l-3 3 3 3h11z',
  book: 'M5 4h12a2 2 0 0 1 2 2v14H7a2 2 0 0 1-2-2zM5 18a2 2 0 0 1 2-2h12',
  bookmark: 'M6 3h12v18l-6-4-6 4z',
  chart: 'M4 20h16M7 16v-5M12 16V7M17 16v-8',
  refresh: 'M20 12a8 8 0 1 1-2.3-5.7M20 4v5h-5',
  sun: 'M12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8zM12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4',
  moon: 'M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z',
  monitor: 'M3 4h18v12H3zM8 20h8M12 16v4',
  panel: 'M3 4h18v16H3zM15 4v16',
  arrow: 'M5 12h14M13 6l6 6-6 6',
  clock: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18zM12 7v5l3 2',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  info: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18zM12 11v6M12 7.5v.01',
  playIcon: 'M7 5v14l12-7z',
  pause: 'M8 5v14M16 5v14',
  next: 'M6 5v14l9-7zM18 5v14',
  prev: 'M18 5v14l-9-7zM6 5v14',
  reset: 'M4 12a8 8 0 1 0 2.3-5.7M4 4v5h5',
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  run: 'M7 5v14l12-7z',
  trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
  wand: 'M4 20L14 10M15 4v3M18.5 5.5l-2 2M20 9h-3M12 6.5l-2-2',
  alert: 'M12 3l10 18H2zM12 10v5M12 18v.01',
};

/**
 * @param {keyof typeof PATHS | string} name
 * @param {{ size?: number, label?: string, className?: string }} [opts]
 *   Without `label` the icon is decorative (aria-hidden).
 */
export function icon(name, { size = 18, label, className } = {}) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.8');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('class', ['icon', className].filter(Boolean).join(' '));
  if (label) {
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', label);
  } else {
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
  }
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', PATHS[name] ?? PATHS.info);
  svg.append(path);
  return svg;
}

export const ICON_NAMES = Object.freeze(Object.keys(PATHS));
