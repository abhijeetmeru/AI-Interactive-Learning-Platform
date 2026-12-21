// Agent Skills (agentskills.io): a skill is a folder with a SKILL.md file —
// YAML frontmatter (name, description, optional fields) and Markdown
// instructions — plus optional scripts/, references/ and assets/.
// Agents load skills progressively: the catalog (name + description of every
// skill) at the start, the SKILL.md body when a skill is activated, and other
// files only when the instructions need them.
//
// The frontmatter parser here reads only the small YAML subset skills use
// (key: value, quoted values, one nested map). Use a real YAML parser in production.

export const SKILLS_INSTRUCTION =
  'The following skills provide specialized instructions for specific tasks. When a task matches a skill\u2019s description, call the activate_skill tool with the skill\u2019s name to load its full instructions.';

/** Split SKILL.md into frontmatter fields and body. Returns { data, body } or { error }. */
export function parseSkillFile(text) {
  const m = String(text).match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!m) return { error: 'no YAML frontmatter between --- lines' };
  const data = {};
  let parent = null;
  for (const raw of m[1].split(/\r?\n/)) {
    if (!raw.trim() || raw.trim().startsWith('#')) continue;
    const nested = raw.match(/^\s+([\w-]+):\s*(.*)$/);
    if (nested && parent) {
      data[parent][nested[1]] = unquote(nested[2]);
      continue;
    }
    const top = raw.match(/^([\w-]+):\s*(.*)$/);
    if (!top) return { error: `cannot read the line "${raw.trim()}"` };
    if (top[2] === '') {
      parent = top[1];
      data[parent] = {};
    } else {
      parent = null;
      data[top[1]] = unquote(top[2]);
    }
  }
  return { data, body: m[2].trim() };
}

const unquote = (v) => v.trim().replace(/^(['"])(.*)\1$/, '$2');

/**
 * The specification's rules (strict). Returns a list of problems.
 * @param {string} dir the skill's folder name
 * @param {Record<string, any>} data frontmatter
 */
export function validateSkill(dir, data) {
  const errors = [];
  const name = data.name;
  if (typeof name !== 'string' || name.length === 0) errors.push('name is required');
  else {
    if (name.length > 64) errors.push('name is longer than 64 characters');
    if (!/^[a-z0-9-]+$/.test(name)) errors.push('name may only contain lowercase letters, digits and hyphens');
    if (/^-|-$/.test(name)) errors.push('name must not start or end with a hyphen');
    if (name.includes('--')) errors.push('name must not contain "--"');
    if (name !== dir) errors.push(`name "${name}" does not match its folder "${dir}"`);
  }
  if (typeof data.description !== 'string' || data.description.length === 0) errors.push('description is required');
  else if (data.description.length > 1024) errors.push('description is longer than 1024 characters');
  if (data.compatibility !== undefined && (String(data.compatibility).length === 0 || String(data.compatibility).length > 500)) errors.push('compatibility must be 1–500 characters');
  if (data.metadata !== undefined && (typeof data.metadata !== 'object' || Object.values(data.metadata).some((v) => typeof v !== 'string'))) errors.push('metadata must map strings to strings');
  return errors;
}

/**
 * Discover skills from files (path → text), the lenient way the client guide
 * recommends: skip a skill with no description or unreadable frontmatter;
 * load the rest, recording any rule broken as a warning.
 * @returns {{ skills: object[], diagnostics: { dir: string, level: 'warning'|'skipped', message: string }[] }}
 */
export function discoverSkills(files) {
  const skills = [];
  const diagnostics = [];
  const dirs = [...new Set(Object.keys(files).filter((p) => /^[^/]+\/SKILL\.md$/.test(p)).map((p) => p.split('/')[0]))];
  for (const dir of dirs) {
    const parsed = parseSkillFile(files[`${dir}/SKILL.md`]);
    if (parsed.error) {
      diagnostics.push({ dir, level: 'skipped', message: parsed.error });
      continue;
    }
    const problems = validateSkill(dir, parsed.data);
    if (problems.includes('description is required')) {
      diagnostics.push({ dir, level: 'skipped', message: 'no description, so the model could never know when to use it' });
      continue;
    }
    for (const p of problems) diagnostics.push({ dir, level: 'warning', message: p });
    if (skills.some((s) => s.name === parsed.data.name)) {
      diagnostics.push({ dir, level: 'skipped', message: `a skill named "${parsed.data.name}" was already loaded` });
      continue;
    }
    const resources = Object.keys(files).filter((p) => p.startsWith(`${dir}/`) && p !== `${dir}/SKILL.md`).map((p) => p.slice(dir.length + 1));
    skills.push({ name: parsed.data.name, description: parsed.data.description, dir, data: parsed.data, body: parsed.body, resources });
  }
  return { skills, diagnostics };
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Tier 1: the catalog the model sees from the start (name + description only). */
export function catalogXml(skills) {
  if (!skills.length) return '';
  return `<available_skills>\n${skills.map((s) => `  <skill>\n    <name>${esc(s.name)}</name>\n    <description>${esc(s.description)}</description>\n  </skill>`).join('\n')}\n</available_skills>`;
}

/** The catalog entry for one skill (to count its tokens). */
export const catalogEntry = (s) => catalogXml([s]).split('\n').slice(1, -1).join('\n');

/** The dedicated activation tool, with the name limited to real skills. */
export function activateSkillTool(skills) {
  return {
    name: 'activate_skill',
    description: 'Load the full instructions of a skill by name.',
    parameters: { type: 'object', properties: { name: { type: 'string', enum: skills.map((s) => s.name) } }, required: ['name'] },
  };
}

/** Tier 2: what activation returns — the body, wrapped, with resource files listed but not read. */
export function skillContent(skill) {
  const res = skill.resources.length ? `\n<skill_resources>\n${skill.resources.map((r) => `  <file>${r}</file>`).join('\n')}\n</skill_resources>` : '';
  return `<skill_content name="${skill.name}">\n${skill.body}\n\nSkill directory: skills/${skill.dir}\nRelative paths in this skill are relative to the skill directory.${res}\n</skill_content>`;
}

/** System prompt with the catalog (empty catalog → no skills section at all). */
export function skillsSystem(base, skills) {
  return skills.length ? `${base}\n\n${SKILLS_INSTRUCTION}\n${catalogXml(skills)}` : base;
}

/** "/skill-name rest of message": the user picks the skill themselves. */
export function explicitSkill(text, skills) {
  const m = String(text).match(/^\/([a-z0-9-]+)\b/);
  return m ? (skills.find((s) => s.name === m[1]) ?? null) : null;
}

/** Tokens per tier: catalog entry and body for each skill, and the totals. */
export function tokenReport(skills, countTokens) {
  const rows = skills.map((s) => ({ name: s.name, catalog: countTokens(catalogEntry(s)), body: countTokens(skillContent(s)) }));
  return { rows, catalog: countTokens(catalogXml(skills)), allBodies: rows.reduce((a, r) => a + r.body, 0) };
}

/** Months from one ISO date to another (whole months, day of month respected). */
export function monthsBetween(from, to) {
  const [y1, m1, d1] = from.split('-').map(Number);
  const [y2, m2, d2] = to.split('-').map(Number);
  return (y2 - y1) * 12 + (m2 - m1) - (d2 < d1 ? 1 : 0);
}

/** The warranty decision the skill describes (frame 60 months, motor/battery 24). */
export function warrantyDecision({ part, purchased, claimDate }) {
  const months = monthsBetween(purchased, claimDate);
  const limit = part === 'frame' ? 60 : 24;
  return { months, limit, covered: months < limit };
}

/** Content words two texts share (lower-case words of 4+ letters, minus a few common ones). */
const COMMON = new Set(['when', 'with', 'from', 'that', 'this', 'your', 'have', 'will', 'what', 'asks', 'about', 'there', 'they', 'them', 'into', 'than', 'then', 'also']);
export const keywords = (t) => [...new Set((String(t).toLowerCase().match(/[a-z]{4,}/g) ?? []).filter((w) => !COMMON.has(w)))];

/** How the simulated model picks a skill: the description sharing the most keywords with the task (≥ 2), else none. */
export function pickSkill(task, catalog) {
  const words = new Set(keywords(task));
  let best = null;
  for (const s of catalog) {
    const score = keywords(s.description).filter((w) => words.has(w) || words.has(w.replace(/s$/, '')) || words.has(`${w}s`)).length;
    if (score >= 2 && (!best || score > best.score)) best = { name: s.name, score };
  }
  return best;
}

/** A tool message's text: JSON strings are unwrapped. */
function toolText(content) {
  try {
    const v = JSON.parse(content);
    return typeof v === 'string' ? v : String(content);
  } catch {
    return String(content);
  }
}

/** Read the catalog back out of a system prompt (used by the Mock LLM). */
export function parseCatalog(system) {
  const block = String(system).match(/<available_skills>([\s\S]*?)<\/available_skills>/)?.[1] ?? '';
  return [...block.matchAll(/<name>([\s\S]*?)<\/name>\s*<description>([\s\S]*?)<\/description>/g)].map((m) => ({ name: m[1], description: m[2].replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&') }));
}

/**
 * Run the support agent with a skills catalog, recorded as a trace. A message
 * starting with "/skill-name" activates that skill directly (the harness adds
 * its content; no tool call). Each step also records which tier every skill
 * is at, and how many skill tokens are in the request.
 * @param {{ llm: any, skills: object[], task: string, executors?: object, extraTools?: object[], countTokens: Function, base?: string, traceAgentRun: Function }} o
 *   traceAgentRun is passed in (engine/agent.js) to keep this module free of the agent loop.
 */
export function traceSkillRun({ llm, skills, task, executors = {}, extraTools = [], countTokens, base = 'You are Acme Cycles\u2019 support assistant.', traceAgentRun }) {
  const byName = new Map(skills.map((s) => [s.name, s]));
  const explicit = explicitSkill(task, skills);
  const messages = [{ role: 'system', content: skillsSystem(base, skills) }];
  if (explicit) messages.push({ role: 'user', content: skillContent(explicit) });
  messages.push({ role: 'user', content: explicit ? task.replace(/^\/[a-z0-9-]+\s*/, '') || 'Go ahead.' : task });
  const tools = [...(skills.length ? [activateSkillTool(skills)] : []), ...extraTools];
  const ex = { ...executors, activate_skill: ({ name }) => (byName.has(name) ? skillContent(byName.get(name)) : { error: `No skill named ${name}` }) };
  const run = traceAgentRun({ llm, messages, tools, executors: ex });
  const report = tokenReport(skills, countTokens);
  const steps = run.steps.map((st) => {
    const active = new Set();
    for (const m of st.state.messages) {
      const hit = (m.role === 'tool' ? toolText(m.content) : typeof m.content === 'string' ? m.content : '').match(/<skill_content name="([a-z0-9-]+)">/);
      if (hit) active.add(hit[1]);
    }
    const rows = report.rows.map((r) => ({ ...r, tier: active.has(r.name) ? 'activated' : 'catalog', description: byName.get(r.name).description }));
    const inContext = report.catalog + rows.filter((r) => r.tier === 'activated').reduce((a, r) => a + r.body, 0);
    return { ...st, state: { ...st.state, kind: 'skills', explicit: explicit?.name ?? null, skills: rows }, metrics: { ...st.metrics, 'skill tokens in the request': inContext, 'if every body were loaded': report.catalog + report.allBodies } };
  });
  return { steps, result: { ...run.result, explicit: explicit?.name ?? null, report } };
}
