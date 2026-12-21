// A small graph runtime in the style of LangGraph, written for the course
// (it is NOT LangGraph and copies none of its code). It keeps the ideas the
// lessons teach, so they can be run and measured offline:
//   - state is a set of named channels; a channel either keeps the last value
//     written or combines writes with a reducer (e.g. append to a list);
//   - nodes are functions (state, ctx) → partial update;
//   - edges are fixed (A → B) or conditional (a router function picks the
//     next node(s) from the state);
//   - execution advances in super-steps: every active node runs on the same
//     snapshot of the state, then all their writes are applied together;
//   - a checkpointer saves the state at every super-step boundary, per thread,
//     so a run can be inspected, resumed after a crash or an interrupt,
//     edited and replayed from an earlier point;
//   - a recursion limit caps the number of super-steps in one run.
// Real LangGraph has far more (streaming, subgraphs, Send, tasks, stores,
// async durability, caching, retries); see the LangGraph lesson.

export const START = '__start__';
export const END = '__end__';
export const DEFAULT_RECURSION_LIMIT = 25;

export class InvalidUpdateError extends Error {
  constructor(message) {
    super(message);
    this.name = 'InvalidUpdateError';
  }
}
export class GraphRecursionError extends Error {
  constructor(limit) {
    super(`Recursion limit of ${limit} reached without hitting a stop condition. Give the loop a counter, or raise the limit if the graph really needs more steps.`);
    this.name = 'GraphRecursionError';
    this.limit = limit;
  }
}
/** A simulated process crash (the program dies; nothing after it runs). */
export class CrashError extends Error {
  constructor(where) {
    super(`The process crashed ${where}.`);
    this.name = 'CrashError';
  }
}
class Interrupt extends Error {
  constructor(value) {
    super('interrupt');
    this.name = 'Interrupt';
    this.value = value;
  }
}

const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

/** Channel helpers. */
export const lastValue = (initial = null) => ({ initial });
export const appendList = () => ({ initial: [], reducer: (left, right) => [...(left ?? []), ...[right].flat()] });
export const counter = () => ({ initial: 0, reducer: (left, right) => (left ?? 0) + right });

/** Apply node updates to values through the channels' reducers; returns the new values and the keys written. */
export function applyUpdates(channels, values, updates) {
  const next = clone(values);
  const seen = new Map();
  for (const { node, update } of updates) {
    for (const [key, value] of Object.entries(update ?? {})) {
      const ch = channels[key];
      if (!ch) throw new InvalidUpdateError(`Node "${node}" wrote to "${key}", which is not a channel of the state.`);
      if (!ch.reducer && seen.has(key))
        throw new InvalidUpdateError(`Channel "${key}" received 2 values in one super-step (from "${seen.get(key)}" and "${node}"). A plain channel keeps one value per step; give it a reducer to combine parallel writes.`);
      seen.set(key, node);
      next[key] = ch.reducer ? ch.reducer(next[key], clone(value)) : clone(value);
    }
  }
  return { values: next, written: [...seen.keys()] };
}

/**
 * An in-memory checkpointer: a list of checkpoints per thread (lost when the
 * page reloads), plus the "pending writes" of nodes that finished inside a
 * super-step that did not complete (a crash, or another node's interrupt).
 */
export function createMemorySaver() {
  const threads = new Map();
  const writes = new Map(); // checkpoint id → [{ node, update } | { node, interrupt }]
  let counterId = 0;
  const withWrites = (cp) => (cp ? { ...clone(cp), pendingWrites: clone(writes.get(cp.id) ?? []) } : null);
  return {
    put(threadId, checkpoint) {
      if (!threads.has(threadId)) threads.set(threadId, []);
      const cp = { ...clone(checkpoint), id: `cp-${++counterId}`, threadId };
      threads.get(threadId).push(cp);
      return clone(cp);
    },
    /** Record one node's result against the checkpoint its super-step started from. */
    putWrite(checkpointId, write) {
      const list = (writes.get(checkpointId) ?? []).filter((w) => w.node !== write.node);
      writes.set(checkpointId, [...list, clone(write)]);
    },
    /** Forget a checkpoint's pending writes (its super-step completed). */
    clearWrites(checkpointId) {
      writes.delete(checkpointId);
    },
    list: (threadId) => [...(threads.get(threadId) ?? [])].reverse().map(withWrites),
    get: (threadId, id) => withWrites((threads.get(threadId) ?? []).find((c) => c.id === id) ?? null),
    latest: (threadId) => withWrites((threads.get(threadId) ?? []).at(-1) ?? null),
    threads: () => [...threads.keys()],
    count: (threadId) => (threads.get(threadId) ?? []).length,
  };
}

/**
 * Build a graph.
 * @param {{ channels: Record<string, { initial?: any, reducer?: (l: any, r: any) => any }> }} spec
 */
export function stateGraph({ channels }) {
  const nodes = new Map();
  const edges = []; // { from, to }
  const branches = []; // { from, router, pathMap }
  const g = {
    addNode(name, fn) {
      if (name === START || name === END) throw new Error(`"${name}" is reserved.`);
      if (nodes.has(name)) throw new Error(`Node "${name}" already exists.`);
      nodes.set(name, fn);
      return g;
    },
    addEdge(from, to) {
      edges.push({ from, to });
      return g;
    },
    addConditionalEdges(from, router, pathMap = null) {
      branches.push({ from, router, pathMap });
      return g;
    },
    /** Nodes and edges, for drawing. */
    describe() {
      return {
        nodes: [START, ...nodes.keys(), END],
        edges: [
          ...edges.map((e) => ({ ...e, conditional: false })),
          ...branches.flatMap((b) => (b.pathMap ? Object.entries(b.pathMap).map(([label, to]) => ({ from: b.from, to, conditional: true, label })) : [{ from: b.from, to: '?', conditional: true, label: 'router' }])),
        ],
      };
    },
    compile({ checkpointer = null, recursionLimit = DEFAULT_RECURSION_LIMIT } = {}) {
      const problems = [];
      if (!edges.some((e) => e.from === START) && !branches.some((b) => b.from === START)) problems.push('The graph has no entry point: add an edge from START.');
      for (const e of edges) for (const n of [e.from, e.to]) if (n !== START && n !== END && !nodes.has(n)) problems.push(`Edge ${e.from} → ${e.to} uses an unknown node "${n}".`);
      for (const b of branches) {
        if (b.from !== START && !nodes.has(b.from)) problems.push(`Conditional edges start at an unknown node "${b.from}".`);
        for (const to of Object.values(b.pathMap ?? {})) if (to !== END && !nodes.has(to)) problems.push(`Conditional edge from ${b.from} leads to an unknown node "${to}".`);
      }
      if (problems.length) throw new Error(problems.join(' '));
      return compiled({ channels, nodes, edges, branches, checkpointer, recursionLimit, describe: g.describe });
    },
  };
  return g;
}

function compiled({ channels, nodes, edges, branches, checkpointer, recursionLimit: defaultLimit, describe }) {
  const initialValues = () => Object.fromEntries(Object.entries(channels).map(([k, ch]) => [k, clone(ch.initial ?? null)]));

  /** Which nodes run after `ran` (the nodes of the step just finished), given the new state. */
  function nextNodes(ran, values) {
    const out = [];
    for (const n of ran) {
      for (const e of edges) if (e.from === n) out.push(e.to);
      for (const b of branches) {
        if (b.from !== n) continue;
        const picked = [b.router(values)].flat();
        for (const p of picked) out.push(b.pathMap ? b.pathMap[p] ?? p : p);
      }
    }
    for (const n of out) if (n !== END && !nodes.has(n)) throw new Error(`Router chose an unknown node "${n}".`);
    return [...new Set(out.filter((n) => n !== END))];
  }

  /**
   * Run the graph.
   * @param {object|null|{ resume: any }} input  state input; null = continue from the latest (or given) checkpoint; { resume } answers an interrupt
   * @param {{ threadId?: string, checkpointId?: string, recursionLimit?: number, durability?: 'sync'|'exit',
   *           crash?: { step: number, node: string, at: 'start'|'end' }, log?: object[] }} [config]
   */
  function invoke(input, config = {}) {
    const { threadId = null, checkpointId = null, recursionLimit = defaultLimit, durability = 'sync', crash = null } = config;
    const events = config.log ?? [];
    if (checkpointer && !threadId) throw new Error('A graph with a checkpointer needs a threadId in the config.');
    // durability 'sync': every checkpoint is saved before the next super-step starts.
    // durability 'exit': checkpoints are kept in memory and saved only when the run ends
    // (finished, interrupted or a node error); a crash of the process loses them.
    const unsaved = [];
    let lastSavedId = null;
    const save = (cp) => {
      if (!checkpointer) return { ...cp, id: null };
      if (durability === 'exit') {
        unsaved.push(cp);
        return { ...cp, id: null };
      }
      const saved = checkpointer.put(threadId, cp);
      lastSavedId = saved.id;
      return saved;
    };
    const flush = (writesForLast = []) => {
      if (!checkpointer || durability !== 'exit') return;
      let prev = base?.id ?? null;
      for (const cp of unsaved.splice(0)) {
        const saved = checkpointer.put(threadId, { ...cp, parentId: prev });
        prev = saved.id;
        lastSavedId = saved.id;
      }
      for (const w of writesForLast) checkpointer.putWrite(lastSavedId, w);
    };

    let base = null;
    if (checkpointer) base = checkpointId ? checkpointer.get(threadId, checkpointId) : checkpointer.latest(threadId);
    if (checkpointId && !base) throw new Error(`No checkpoint "${checkpointId}" in thread "${threadId}".`);
    lastSavedId = base?.id ?? null;
    let values;
    let active;
    let step;
    let parentId = base?.id ?? null;
    let resumeValue;
    let hasResume = false;
    let pendingWrites = [];
    const isResume = input !== null && typeof input === 'object' && 'resume' in input && Object.keys(input).length === 1;

    if (input === null || isResume) {
      if (!base) throw new Error('Nothing to continue: this thread has no checkpoint. Start it with an input.');
      values = base.values;
      active = base.next;
      step = base.step;
      pendingWrites = (base.pendingWrites ?? []).filter((w) => !w.interrupt);
      if (isResume) {
        if (!(base.pendingWrites ?? []).some((w) => w.interrupt)) throw new Error('This thread is not waiting at an interrupt.');
        hasResume = true;
        resumeValue = input.resume;
      }
      if (checkpointId) events.push({ type: 'replay', from: checkpointId, step });
    } else {
      values = base ? base.values : initialValues();
      step = base ? base.step + 1 : -1;
      const cpIn = save({ step, values, next: [START], source: 'input', writes: { [START]: clone(input) }, parentId });
      parentId = cpIn.id;
      events.push({ type: 'checkpoint', checkpoint: cpIn });
      values = applyUpdates(channels, values, [{ node: START, update: input }]).values;
      step += 1;
      active = nextNodes([START], values);
      const cp0 = save({ step, values, next: active, source: 'loop', writes: { [START]: clone(input) }, parentId });
      parentId = cp0.id;
      events.push({ type: 'checkpoint', checkpoint: cp0 });
    }

    let steps = 0;
    while (active.length) {
      if (steps >= recursionLimit) {
        flush();
        throw new GraphRecursionError(recursionLimit);
      }
      steps += 1;
      step += 1;
      const updates = [];
      const interrupts = [];
      for (const name of active) {
        const pending = pendingWrites.find((w) => w.node === name);
        if (pending) {
          updates.push(pending);
          events.push({ type: 'skip', node: name, step, reason: 'its result was saved before the crash' });
          continue;
        }
        if (crash && crash.step === step && crash.node === name && crash.at === 'start') {
          events.push({ type: 'crash', node: name, step, at: 'start' });
          throw new CrashError(`as "${name}" was about to start (super-step ${step})`);
        }
        let interruptCount = 0;
        const ctx = {
          step,
          node: name,
          threadId,
          interrupt(value) {
            interruptCount += 1;
            if (hasResume && interruptCount === 1) return resumeValue;
            throw new Interrupt(value);
          },
        };
        try {
          const update = nodes.get(name)(clone(values), ctx) ?? {};
          if (crash && crash.step === step && crash.node === name && crash.at === 'end') {
            events.push({ type: 'crash', node: name, step, at: 'end' });
            throw new CrashError(`after "${name}" did its work but before its result was saved (super-step ${step})`);
          }
          updates.push({ node: name, update: clone(update) });
          events.push({ type: 'node', node: name, step, update: clone(update) });
          if (checkpointer && durability === 'sync') checkpointer.putWrite(lastSavedId, { node: name, update });
        } catch (err) {
          if (!(err instanceof Interrupt)) throw err;
          interrupts.push({ node: name, value: err.value });
          events.push({ type: 'interrupt', node: name, step, value: err.value });
        }
      }
      if (interrupts.length) {
        // The super-step does not complete: the state stays at the last checkpoint, which now
        // records the interrupt (and the results of nodes that did finish).
        if (checkpointer && durability === 'sync') for (const i of interrupts) checkpointer.putWrite(lastSavedId, { node: i.node, interrupt: i.value });
        flush([...updates, ...interrupts.map((i) => ({ node: i.node, interrupt: i.value }))]);
        return { values: clone(values), interrupts, steps, events, interrupted: true, next: active };
      }
      values = applyUpdates(channels, values, updates).values;
      const ran = updates.map((u) => u.node);
      active = nextNodes(ran, values);
      const stepStart = lastSavedId;
      const cp = save({ step, values, next: active, source: 'loop', writes: Object.fromEntries(updates.map((u) => [u.node, u.update])), parentId });
      if (checkpointer && durability === 'sync' && stepStart) checkpointer.clearWrites(stepStart);
      parentId = cp.id;
      pendingWrites = [];
      hasResume = false;
      events.push({ type: 'checkpoint', checkpoint: cp, ran });
    }
    flush();
    return { values: clone(values), interrupts: [], steps, events, interrupted: false, next: [] };
  }

  return {
    invoke,
    describe,
    checkpointer,
    /** Latest state of a thread: { values, next, step, checkpointId, interrupts }. */
    getState(threadId, checkpointId = null) {
      const cp = checkpointId ? checkpointer.get(threadId, checkpointId) : checkpointer.latest(threadId);
      return cp ? { values: cp.values, next: cp.next, step: cp.step, checkpointId: cp.id, interrupts: (cp.pendingWrites ?? []).filter((w) => w.interrupt).map((w) => ({ node: w.node, value: w.interrupt })), parentId: cp.parentId, source: cp.source } : null;
    },
    /** Every checkpoint of a thread, newest first. */
    getStateHistory: (threadId) => checkpointer.list(threadId),
    /**
     * Edit a thread's state: a new checkpoint (the old ones are kept). Values go through the reducers,
     * like a node's update; with asNode, the next nodes are the ones after that node.
     */
    updateState(threadId, update, { asNode = null, checkpointId = null } = {}) {
      const base = checkpointId ? checkpointer.get(threadId, checkpointId) : checkpointer.latest(threadId);
      if (!base) throw new Error(`Thread "${threadId}" has no checkpoint to update.`);
      const applied = applyUpdates(channels, base.values, [{ node: asNode ?? 'update_state', update }]);
      const next = asNode ? nextNodes([asNode], applied.values) : base.next;
      return checkpointer.put(threadId, { step: base.step + 1, values: applied.values, next, source: 'update', writes: { [asNode ?? 'update_state']: update }, parentId: base.id });
    },
  };
}
