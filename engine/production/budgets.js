// Token budgets (Module 19): limits on how many tokens one request, one user
// or one agent task may use. A simulated day of Acme traffic with a few
// realistic accidents: answers that run away (the model repeats itself until
// it hits the cap), customers who paste long documents, and one scripted
// client that hammers the assistant. All numbers are simulated and seeded;
// prices are the illustrative large-model prices.

import { makeStep } from '../trace.js';
import { productionTraffic } from '../../data/production/workload.js';
import { callCost, pct, sum, round, uniform } from './models.js';

/** Share of requests whose answer runs away (degenerate repetition), and how long it would run with no cap. */
export const RUNAWAY = Object.freeze({ share: 0.004, tokens: 8000 });
/** Share of requests where the customer pastes a long document, and its size range. */
export const PASTE = Object.freeze({ share: 0.01, tokens: [12000, 60000] });

let dayMemo = null;
/**
 * A day of traffic: 20,000 requests from 3,000 users, plus a scripted client
 * ("u-bot") that sends 3,000 requests between 02:00 and 04:00. Each request has
 * the output it needs (wantOutput) and whether it would run away.
 */
export function budgetDay() {
  if (dayMemo) return dayMemo;
  const base = productionTraffic({ n: 20000, seed: 'budget-day', day: true, users: 3000 });
  const reqs = base.map((r) => {
    const runaway = uniform('runaway', r.id) < RUNAWAY.share;
    const paste = uniform('paste', r.id) < PASTE.share;
    const pasted = paste ? Math.round(PASTE.tokens[0] + uniform('paste-size', r.id) * (PASTE.tokens[1] - PASTE.tokens[0])) : 0;
    return { ...r, inputTokens: r.inputTokens + pasted, pasted, wantOutput: runaway ? RUNAWAY.tokens : r.outputTokens, runaway };
  });
  for (let i = 0; i < 3000; i++) {
    reqs.push({ id: `bot${i + 1}`, kind: 'faq', tenant: 'acme', user: 'u-bot', text: 'What is your refund policy?', arrival: 7200 + i * 2.4, inputTokens: 590, outputTokens: 110, wantOutput: 110, difficulty: 0.05, u: 0.5, runaway: false, pasted: 0 });
  }
  reqs.sort((a, b) => a.arrival - b.arrival || a.id.localeCompare(b.id));
  dayMemo = reqs;
  return reqs;
}

/**
 * Apply per-request caps: maxTokens (output) and maxInput (input). A request
 * whose input is over maxInput is trimmed to maxInput ('trim') or rejected ('reject').
 * Returns cost, truncated answers and the share of cost from the worst requests.
 */
export function perRequestCaps({ maxTokens = Infinity, maxInput = Infinity, overInput = 'trim', requests } = {}) {
  const reqs = requests ?? budgetDay();
  let truncated = 0;
  let truncatedGood = 0;
  let rejected = 0;
  let trimmed = 0;
  const costs = [];
  for (const r of reqs) {
    let input = r.inputTokens;
    if (input > maxInput) {
      if (overInput === 'reject') {
        rejected += 1;
        costs.push(0);
        continue;
      }
      input = maxInput;
      trimmed += 1;
    }
    const out = Math.min(r.wantOutput, maxTokens);
    if (r.wantOutput > maxTokens) {
      truncated += 1;
      if (!r.runaway) truncatedGood += 1;
    }
    costs.push(callCost('large', input, out));
  }
  const total = sum(costs);
  const sorted = [...costs].sort((a, b) => b - a);
  const top1 = sum(sorted.slice(0, Math.ceil(costs.length * 0.01)));
  return { n: reqs.length, cost: total, truncated, truncatedGood, rejected, trimmed, top1Share: top1 / total, maxCost: sorted[0] };
}

/** Output tokens needed by normal (not runaway) requests: percentiles, to choose max_tokens. */
export function outputNeeds() {
  const xs = budgetDay().filter((r) => !r.runaway).map((r) => r.wantOutput);
  return { p50: pct(xs, 50), p95: pct(xs, 95), p99: pct(xs, 99), max: Math.max(...xs) };
}

/**
 * Per-user daily token budgets. policy: 'none' | 'hard' (reject once the user
 * has used `dailyTokens`) | 'soft' (after `softAt` of the budget, answer with
 * the small model; reject at the budget). Output is capped at maxTokens.
 */
export function userBudgets({ policy = 'none', dailyTokens = 60000, softAt = 0.8, maxTokens = 800, requests } = {}) {
  const reqs = requests ?? budgetDay();
  const used = new Map();
  let rejected = 0;
  let downgraded = 0;
  let botServed = 0;
  const blockedUsers = new Set();
  const costs = new Map();
  for (const r of reqs) {
    const u = used.get(r.user) ?? 0;
    const out = Math.min(r.wantOutput, maxTokens);
    const need = r.inputTokens + out;
    let model = 'large';
    if (policy !== 'none' && u + need > dailyTokens) {
      rejected += 1;
      blockedUsers.add(r.user);
      continue;
    }
    if (policy === 'soft' && u >= softAt * dailyTokens) {
      model = 'small';
      downgraded += 1;
    }
    used.set(r.user, u + need);
    if (r.user === 'u-bot') botServed += 1;
    costs.set(r.user, (costs.get(r.user) ?? 0) + callCost(model, r.inputTokens, out));
  }
  const total = sum([...costs.values()]);
  const byUser = [...used.entries()].sort((a, b) => b[1] - a[1]);
  const users = new Set(reqs.map((r) => r.user)).size;
  return { cost: total, rejected, downgraded, blockedUsers: blockedUsers.size, realUsersBlocked: [...blockedUsers].filter((u) => u !== 'u-bot').length, botServed, users, botCost: costs.get('u-bot') ?? 0, botShare: (costs.get('u-bot') ?? 0) / total, topUser: byUser[0]?.[0], topUserTokens: byUser[0]?.[1] ?? 0, tokensP99User: pct(byUser.filter(([u]) => u !== 'u-bot').map(([, t]) => t), 99) };
}

/**
 * Concurrent requests against a shared remaining budget. "check" only checks
 * that something is left before each call; "reserve" reserves the estimated
 * input + max_tokens up front and returns what was not used afterwards.
 */
export function concurrentSpend({ remaining = 5000, requests = 8, inputTokens = 900, maxTokens = 800, actualOutput = 300, mode = 'check' } = {}) {
  let left = remaining;
  let admitted = 0;
  let spent = 0;
  // all requests arrive at once: decisions are made before any call finishes
  const decisions = [];
  for (let i = 0; i < requests; i++) {
    if (mode === 'check') {
      if (left > 0) {
        admitted += 1;
        decisions.push(true);
      } else decisions.push(false);
    } else {
      const need = inputTokens + maxTokens;
      if (left >= need) {
        left -= need;
        admitted += 1;
        decisions.push(true);
      } else decisions.push(false);
    }
  }
  // the calls finish: charge what they actually used
  left = remaining;
  for (const d of decisions) if (d) spent += inputTokens + actualOutput;
  return { admitted, spent, overspend: Math.max(0, spent - remaining), remainingAfter: remaining - spent };
}

/**
 * An agent that loops (re-reads the same tool result and never finishes). Each
 * step sends the whole conversation so far. taskBudget stops it.
 */
export function agentLoop({ taskBudget = Infinity, maxSteps = 50, firstPrompt = 1400, growth = 450, output = 120 } = {}) {
  let tokens = 0;
  let steps = 0;
  const perStep = [];
  for (let s = 0; s < maxSteps; s++) {
    const input = firstPrompt + s * (growth + output);
    if (tokens + input + output > taskBudget) break;
    tokens += input + output;
    steps += 1;
    perStep.push(input + output);
  }
  return { steps, tokens, cost: sum(perStep.map((t, i) => callCost('large', firstPrompt + i * (growth + output), output))), lastStep: perStep.at(-1) ?? 0, stoppedBy: steps < maxSteps ? 'budget' : 'step limit' };
}

export const BUDGET_CODE = ['estimate = count(input) + max_tokens', 'if user.used + estimate > user.daily_budget: reject or downgrade', 'reserve estimate; call the model with max_tokens', 'charge the actual usage; release the rest of the reservation', 'alert on users and requests far above normal'];

/** Trace: the day hour by hour under a budget policy. */
export function traceBudgets({ policy = 'hard', dailyTokens = 60000, maxTokens = 800 } = {}) {
  const reqs = budgetDay();
  const steps = [];
  const hours = [];
  const used = new Map();
  let rejected = 0;
  let cost = 0;
  for (let h = 0; h < 24; h++) {
    const rows = reqs.filter((r) => r.arrival >= h * 3600 && r.arrival < (h + 1) * 3600);
    let hourCost = 0;
    let botCost = 0;
    let hourRejected = 0;
    for (const r of rows) {
      const u = used.get(r.user) ?? 0;
      const out = Math.min(r.wantOutput, maxTokens);
      const need = r.inputTokens + out;
      if (policy !== 'none' && u + need > dailyTokens) {
        hourRejected += 1;
        continue;
      }
      const model = policy === 'soft' && u >= 0.8 * dailyTokens ? 'small' : 'large';
      used.set(r.user, u + need);
      const c = callCost(model, r.inputTokens, out);
      hourCost += c;
      if (r.user === 'u-bot') botCost += c;
    }
    rejected += hourRejected;
    cost += hourCost;
    hours.push({ hour: h, requests: rows.length, cost: hourCost, botCost, rejected: hourRejected });
    if (h % 2 === 1) {
      steps.push(
        makeStep({
          state: { policy, hours: [...hours] },
          operation: `${String(h - 1).padStart(2, '0')}:00–${String(h + 1).padStart(2, '0')}:00`,
          codeLine: hourRejected ? 2 : 3,
          highlights: [h],
          metrics: { 'cost so far': `$${cost.toFixed(2)}`, 'rejected so far': rejected },
          explanation: `${rows.length + hours.at(-2).requests} requests in these two hours cost $${(hourCost + hours.at(-2).cost).toFixed(2)}${botCost + hours.at(-2).botCost > 0 ? `, $${(botCost + hours.at(-2).botCost).toFixed(2)} of it from the scripted client` : ''}. ${hourRejected + hours.at(-2).rejected ? `${hourRejected + hours.at(-2).rejected} requests were over a user\u2019s daily budget and were refused.` : 'Nobody was over budget.'}`,
        }),
      );
    }
  }
  steps.push(
    makeStep({
      state: { policy, hours },
      operation: 'the whole day',
      codeLine: 5,
      metrics: { cost: `$${cost.toFixed(2)}`, rejected },
      explanation: `With ${policy === 'none' ? 'no budget' : `a ${dailyTokens.toLocaleString('en-US')}-token daily budget per user (${policy})`}, the day cost $${cost.toFixed(2)} and ${rejected} requests were refused.`,
    }),
  );
  return { steps, result: { cost, rejected } };
}

export { round };
