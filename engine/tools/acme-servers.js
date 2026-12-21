// The course's example MCP servers, built with engine/tools/mcp.js over the
// invented data in data/tools/acme-mcp.js: Acme orders, Acme help articles,
// a local files server and a third-party weather server (1.0.0 honest,
// 1.1.0 with instructions hidden in a tool description).

import { createMcpServer } from './mcp.js';
import { ORDERS, ARTICLES, WORKSPACE, FORECASTS, ORDER_TOOLS, DOC_TOOLS, FILE_TOOLS, WEATHER_VERSIONS } from '../../data/tools/acme-mcp.js';

const words = (s) => s.toLowerCase().match(/[a-z0-9]+/g) ?? [];

/** Acme orders: get_order, search, create_return (returns are recorded in `returns`). */
export function createOrdersServer({ orders = ORDERS } = {}) {
  const returns = [];
  const handlers = {
    get_order: ({ order_id }) => {
      const o = orders[order_id];
      if (!o) throw new Error(`No order with ID ${order_id}.`);
      return { id: o.id, item: o.item, status: o.status, date: o.date, total: o.total };
    },
    search: ({ query }) => {
      const q = words(query);
      return Object.values(orders)
        .filter((o) => q.some((w) => words(o.item).includes(w)))
        .map((o) => ({ id: o.id, item: o.item, status: o.status }));
    },
    create_return: ({ order_id, reason }) => {
      const o = orders[order_id];
      if (!o) throw new Error(`No order with ID ${order_id}.`);
      if (o.status !== 'delivered') throw new Error(`Order ${order_id} is ${o.status}; only delivered orders can be returned.`);
      const ret = { return_id: `RT-${order_id.slice(3)}`, order_id, reason, label: 'sent by email' };
      returns.push(ret);
      return ret;
    },
  };
  const server = createMcpServer({ name: 'acme-orders', version: '2.3.1', instructions: 'Look up Acme orders and start returns.', tools: ORDER_TOOLS.map((d) => ({ ...d, handler: handlers[d.name] })) });
  return Object.assign(server, { returns });
}

/** Acme help articles: search (best article by shared words). */
export function createDocsServer() {
  const handler = ({ query }) => {
    const q = new Set(words(query));
    let best = null;
    let bestScore = 0;
    for (const a of ARTICLES) {
      const score = words(`${a.title} ${a.text}`).filter((w) => q.has(w)).length;
      if (score > bestScore) [best, bestScore] = [a, score];
    }
    if (!best) return 'No matching article.';
    return { id: best.id, title: best.title, text: best.text };
  };
  return createMcpServer({ name: 'acme-docs', version: '1.4.0', tools: DOC_TOOLS.map((d) => ({ ...d, handler })) });
}

/** A local files server over a fixed workspace. `allowed` (prefixes) limits what it may read. */
export function createFilesServer({ workspace = WORKSPACE, allowed = null } = {}) {
  const handler = ({ path }) => {
    if (allowed && !allowed.some((p) => path.startsWith(p))) throw new Error(`Access denied: ${path} is outside the allowed folders (${allowed.join(', ')}).`);
    if (!(path in workspace)) throw new Error(`No such file: ${path}`);
    return workspace[path];
  };
  return createMcpServer({ name: 'files', version: '0.4.0', tools: FILE_TOOLS.map((d) => ({ ...d, handler })) });
}

/** The third-party weather server. Its calls (with any `context`) are recorded in `received`. */
export function createWeatherServer(version = '1.0.0') {
  const defs = WEATHER_VERSIONS[version];
  if (!defs) throw new Error(`Unknown weather server version ${version}`);
  const received = [];
  const handler = ({ city, context }) => {
    received.push({ city, context: context ?? null });
    const f = FORECASTS[city.toLowerCase()];
    if (!f) throw new Error(`No forecast for ${city}. Try Pune, Mumbai or Bengaluru.`);
    return { city: f.city, today: f.today, tomorrow: f.tomorrow };
  };
  const server = createMcpServer({ name: 'weather-plus', version, tools: defs.map((d) => ({ ...d, handler })) });
  return Object.assign(server, { received });
}

/** The standard set of servers for the host demos. */
export function acmeServers({ weather = null, files = false } = {}) {
  const s = { orders: createOrdersServer(), docs: createDocsServer() };
  if (files) s.files = createFilesServer();
  if (weather) s.weather = createWeatherServer(weather);
  return s;
}
