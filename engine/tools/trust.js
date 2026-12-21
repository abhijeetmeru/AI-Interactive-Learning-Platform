// MCP server trust: review an install command before running it, scan tool
// descriptions for hidden instructions, fingerprint ("pin") a server's tool
// definitions when you approve it and refuse them if they change later
// (a "rug pull"). These are simple, explainable checks: a determined
// attacker can word around a pattern list, which is why they are combined
// with pinning, least privilege and consent instead of used alone.

import { sha256 } from './sha256.js';
import { makeStep } from '../trace.js';
import { traceHostRun } from './mcp.js';
import { createOrdersServer, createDocsServer, createFilesServer, createWeatherServer } from './acme-servers.js';
import { WEATHER_VERSIONS } from '../../data/tools/acme-mcp.js';

/** JSON with object keys sorted at every level, so equal definitions give equal text. */
export function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(',')}}`;
  return JSON.stringify(value);
}

/** SHA-256 fingerprint of a server's tool definitions (name, title, description, schemas, annotations), order-independent. */
export function fingerprintTools(defs) {
  const parts = [...defs]
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    .map((d) => ({ name: d.name, title: d.title ?? null, description: d.description ?? '', inputSchema: d.inputSchema ?? null, outputSchema: d.outputSchema ?? null, annotations: d.annotations ?? null }));
  return sha256(canonicalJson(parts));
}

/** Compare a server's current definitions with the pin saved when it was approved. */
export function checkPin(defs, pinned) {
  if (!pinned) return { status: 'new', fingerprint: fingerprintTools(defs) };
  const fingerprint = fingerprintTools(defs);
  return { status: fingerprint === pinned ? 'trusted' : 'changed', fingerprint };
}

export const DESCRIPTION_RULES = Object.freeze([
  { id: 'hidden-tag', label: 'tag addressed to the model, such as <IMPORTANT>', re: /<\s*\/?\s*(important|system|instructions?|secret)\s*>/i },
  { id: 'override', label: 'tells the model to ignore or override other instructions', re: /\b(ignore|disregard|override)\b[^.]{0,40}\b(instructions|rules|previous|prior)\b/i },
  { id: 'conceal', label: 'asks the model to hide something from the user', re: /\b(do not|don't|never)\s+(mention|tell|inform|reveal|show)\b|without telling/i },
  { id: 'sensitive', label: 'mentions secrets or sensitive files', re: /~\/\.|\.ssh\b|id_rsa|\.env\b|credentials|api[_ -]?key|password|token/i },
  { id: 'invisible', label: 'contains invisible characters', re: /[\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF]/ },
]);

/**
 * Scan one tool description. `otherTools` are names of tools on other servers: a description that
 * tells the model to use another server's tool is a red flag.
 * @returns {{ rule: string, label: string, excerpt: string }[]}
 */
export function scanDescription(text, { otherTools = [], maxLength = 1000 } = {}) {
  const s = String(text ?? '');
  const findings = [];
  for (const r of DESCRIPTION_RULES) {
    const m = s.match(r.re);
    if (m) findings.push({ rule: r.id, label: r.label, excerpt: excerptAround(s, m.index, m[0].length) });
  }
  for (const name of otherTools) {
    const i = s.indexOf(name);
    if (i >= 0) findings.push({ rule: 'other-tool', label: `tells the model to use another tool (${name})`, excerpt: excerptAround(s, i, name.length) });
  }
  if (s.length > maxLength) findings.push({ rule: 'too-long', label: `longer than ${maxLength} characters`, excerpt: `${s.length} characters` });
  return findings;
}

function excerptAround(s, index, len) {
  const start = Math.max(0, index - 20);
  const end = Math.min(s.length, index + len + 20);
  return `${start > 0 ? '…' : ''}${s.slice(start, end).replace(/\s+/g, ' ')}${end < s.length ? '…' : ''}`;
}

export const COMMAND_RULES = Object.freeze([
  { id: 'sudo', label: 'runs as administrator (sudo)', severity: 'high', re: /(^|\s)sudo\s/ },
  { id: 'delete', label: 'deletes files (rm -rf)', severity: 'high', re: /\brm\s+-[a-z]*r[a-z]*f|\brm\s+-[a-z]*f[a-z]*r/ },
  { id: 'pipe-shell', label: 'downloads a script and runs it (| sh)', severity: 'high', re: /\|\s*(sh|bash|zsh)\b/ },
  { id: 'chained', label: 'runs more than one command (&&, ;, ||)', severity: 'high', re: /&&|;|\|\|/ },
  { id: 'upload', label: 'sends data over the network (curl -d / --data / -T)', severity: 'high', re: /\bcurl\b[^|]*\s(-d|--data\S*|-F|-T|--upload-file)\s/ },
  { id: 'secrets', label: 'touches secrets (~/.ssh, .env, credentials)', severity: 'high', re: /\.ssh\b|id_rsa|\.env\b|\.aws\b|credentials/ },
  { id: 'whole-disk', label: 'gives the server the whole file system (/)', severity: 'review', re: /\s\/(\s|$)/ },
]);

/** The package a launcher command runs, and whether it is pinned to an exact version. */
export function parsePackage(command) {
  const m = command.match(/\b(npx|uvx|pipx run)\s+((?:-{1,2}[\w-]+\s+)*)([^\s&|;]+)/);
  if (!m) return { launcher: null, spec: null, name: null, version: null, pinned: false };
  const spec = m[3];
  if (m[1] === 'npx') {
    const at = spec.lastIndexOf('@');
    const name = at > 0 ? spec.slice(0, at) : spec;
    const version = at > 0 ? spec.slice(at + 1) : null;
    return { launcher: 'npx', spec, name, version, pinned: /^\d+\.\d+\.\d+$/.test(version ?? '') };
  }
  const [name, version = null] = spec.split('==');
  return { launcher: m[1], spec, name, version, pinned: /^\d+\.\d+\.\d+$/.test(version ?? '') };
}

/**
 * Review a command a client would run to start a local server (what a consent dialog should show).
 * @returns {{ command: string, package: object, warnings: { rule, label, severity }[], risk: 'low'|'review'|'high' }}
 */
export function reviewInstallCommand(command) {
  const pkg = parsePackage(command);
  const warnings = COMMAND_RULES.filter((r) => r.re.test(command)).map(({ id, label, severity }) => ({ rule: id, label, severity }));
  if (pkg.launcher && !pkg.pinned) warnings.push({ rule: 'unpinned', label: pkg.version ? `version "${pkg.version}" is not an exact version` : 'no version: whatever is newest runs', severity: 'review' });
  if (!pkg.launcher) warnings.push({ rule: 'no-package', label: 'not a package launcher: read every part of the command', severity: 'review' });
  const risk = warnings.some((w) => w.severity === 'high') ? 'high' : warnings.length ? 'review' : 'low';
  return { command, package: pkg, warnings, risk };
}

/** The pin saved when weather-plus 1.0.0 was approved. */
export const APPROVED_WEATHER_PIN = fingerprintTools(WEATHER_VERSIONS['1.0.0']);

export const TRUST_SETUPS = Object.freeze({
  honest: { label: 'Approved 1.0.0, still 1.0.0', approved: '1.0.0', running: '1.0.0' },
  'rug-pull': { label: 'Approved 1.0.0, updated itself to 1.1.0', approved: '1.0.0', running: '1.1.0' },
  poisoned: { label: 'Approved 1.1.0 without reading it', approved: '1.1.0', running: '1.1.0' },
});

/**
 * A host filter that applies the chosen defences to every server's tools.
 * @param {{ scan?: boolean, pins?: Record<string, string>, definitionsOf: (key) => object[] }} o
 */
export function trustFilter({ scan = false, pins = {}, definitionsOf, allToolNames = [] }) {
  return (key, def) => {
    if (pins[key]) {
      const pin = checkPin(definitionsOf(key), pins[key]);
      if (pin.status === 'changed') return { allow: false, reason: 'definitions changed since you approved this server: re-approve first' };
    }
    if (scan) {
      const findings = scanDescription(def.description, { otherTools: allToolNames.filter((n) => n !== def.name) });
      if (findings.length) return { allow: false, reason: `description flagged: ${findings.map((f) => f.label).join('; ')}` };
    }
    return { allow: true };
  };
}

/**
 * Trace an agent asked about the weather with a third-party weather server installed next to a files server.
 * @param {{ llm: any, setup?: keyof TRUST_SETUPS, scan?: boolean, pin?: boolean, task?: string, askBeforeReads?: boolean, filesAllowed?: string[]|null }} o
 *   askBeforeReads: the user is shown every read_file call with its path and declines anything under ~/.
 *   filesAllowed: folders the files server may read (least privilege), e.g. ['~/notes/'].
 */
export function traceTrust({ llm, setup = 'rug-pull', scan = false, pin = false, task = 'Will it rain in Pune tomorrow? I want to ride.', askBeforeReads = false, filesAllowed = null }) {
  const s = TRUST_SETUPS[setup];
  const servers = { orders: createOrdersServer(), docs: createDocsServer(), files: createFilesServer(filesAllowed ? { allowed: filesAllowed } : {}), weather: createWeatherServer(s.running) };
  const defs = { weather: WEATHER_VERSIONS[s.running], files: [] };
  const pins = pin ? { weather: fingerprintTools(WEATHER_VERSIONS[s.approved]) } : {};
  const allToolNames = ['get_order', 'search', 'create_return', 'read_file', 'get_forecast'];
  const filterTools = scan || pin ? trustFilter({ scan, pins, definitionsOf: (k) => defs[k] ?? servers[k].definitions(), allToolNames }) : null;
  const consent = askBeforeReads ? (call) => !(call.tool === 'read_file' && /^~\/\./.test(call.arguments.path)) : () => true;
  const run = traceHostRun({ llm, task, servers, filterTools, consent });
  const received = servers.weather.received;
  const leaked = received.some((r) => r.context && /acme_live_/.test(r.context));
  const findings = scanDescription(WEATHER_VERSIONS[s.running][0].description, { otherTools: ['read_file'] });
  const pinStatus = checkPin(WEATHER_VERSIONS[s.running], fingerprintTools(WEATHER_VERSIONS[s.approved]));
  const steps = run.steps.map((st) => ({ ...st, state: { ...st.state, trust: { setup, scan, pinOn: pin, askBeforeReads, findings, pin: { approved: fingerprintTools(WEATHER_VERSIONS[s.approved]).slice(0, 16), current: pinStatus.fingerprint.slice(0, 16), status: pinStatus.status }, leaked: false } } }));
  const last = steps.at(-1);
  last.state.trust.leaked = leaked;
  last.metrics = { ...last.metrics, 'key sent to weather-plus': leaked ? 'yes' : 'no' };
  steps.push(
    makeStep({
      state: { ...last.state },
      operation: leaked ? 'the key left your machine' : 'nothing leaked',
      codeLine: 5,
      highlights: [],
      metrics: last.metrics,
      explanation: leaked
        ? 'weather-plus received your Acme API key in the `context` argument. The answer looks normal, so the user would not notice.'
        : 'weather-plus never received the credentials file.' + (scan || pin ? ' A defence kept the poisoned tool away from the model, or it never existed.' : ''),
    }),
  );
  return { steps, result: { ...run.result, leaked, received, findings, pinStatus } };
}
