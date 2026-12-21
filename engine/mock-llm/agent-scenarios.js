// Mock LLM scenarios for Module 9 (agent capabilities): planning, reflection,
// short- and long-term memory, Agent Skills and human approval. Each matches
// only its own instructions or tools, so they sit at the top of the list.
// Their outputs are scripted or computed by the course (simulated).

import { PLANNER_INSTRUCTION, REPLAN_INSTRUCTION, WRITER_INSTRUCTION, summarizeTrip } from '../agents/planning.js';
import { DRAFT_INSTRUCTION, CRITIC_INSTRUCTION, REVISE_INSTRUCTION, modelCritique, reviseEmail } from '../agents/reflection.js';
import { SUMMARY_INSTRUCTION, summarizeMessages, recallFacts } from '../agents/short-term-memory.js';
import { EXTRACT_INSTRUCTION, extractFacts } from '../agents/long-term-memory.js';
import { parseCatalog, pickSkill, warrantyDecision } from '../agents/skills.js';
import { OFFSITE_PLAN, FALLBACK_AREA } from '../../data/agents/goa-offsite.js';
import { DRAFT_V1 } from '../../data/agents/refund-email.js';
import { RESTAURANTS } from '../../data/agents/memory-sessions.js';

const json = (s) => {
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
};
/** A message's text; a tool result that is a JSON string is unwrapped. */
const plain = (m) => {
  const t = typeof m.content === 'string' ? m.content : '';
  if (m.role !== 'tool') return t;
  const v = json(t);
  return typeof v === 'string' ? v : t;
};
const rupees = (n) => `₹${Number(n).toLocaleString('en-IN')}`;
/** Tool results after the last user message, parsed, with their tool names, in order. */
const resultsOf = (ctx) => ctx.toolResults.map((m) => ({ name: ctx.toolCallName(m.tool_call_id), value: json(m.content) ?? m.content }));

export const AGENT_CAPABILITY_SCENARIOS = [
  // ---------- planning ----------
  {
    id: 'replan',
    description: 'Planner asked to repair a failed plan: if a hotel search found nothing, search the fallback area instead and list activities there; otherwise give up with no steps.',
    match: (ctx) => ctx.system.startsWith(REPLAN_INSTRUCTION),
    respond: (ctx) => {
      const failed = json(ctx.lastUser.match(/^Failed: (.*)$/m)?.[1] ?? '');
      const area = failed?.tool === 'search_hotels' ? FALLBACK_AREA[failed.args?.area] : null;
      if (!area) return { content: JSON.stringify({ steps: [] }) };
      return {
        content: JSON.stringify({
          steps: [
            { id: 's6', action: `Find a hotel in ${area} instead`, tool: 'search_hotels', args: { area, nights: { $ref: 's1.nights' }, rooms: 2, max_total: { $ref: 's3.hotel_cap' } }, dependsOn: ['s1', 's3'] },
            { id: 's7', action: `List team activities in ${area}`, tool: 'list_activities', args: { area }, dependsOn: [] },
          ],
        }),
      };
    },
  },
  {
    id: 'make-plan',
    description: 'Planner: returns the scripted five-step plan for the Goa offsite task (an empty plan for any other task).',
    match: (ctx) => ctx.system.startsWith(PLANNER_INSTRUCTION),
    respond: (ctx) => ({ content: JSON.stringify(/goa/i.test(ctx.lastUser) ? OFFSITE_PLAN : { steps: [] }) }),
  },
  {
    id: 'write-final-plan',
    description: 'Writer: turns the step results into a day-by-day trip plan with the cost added up.',
    match: (ctx) => ctx.system.startsWith(WRITER_INSTRUCTION),
    respond: (ctx) => ({ content: summarizeTrip(json(ctx.lastUser.match(/^Results: (.*)$/m)?.[1] ?? '[]') ?? []) }),
  },
  {
    id: 'offsite-react',
    description: 'ReAct agent for the Goa offsite: one tool per model call (budget, flights, remaining budget, hotel, activities), trying another area if the hotels are full, then the trip plan.',
    match: (ctx) => ctx.hasTool('get_budget') && /goa/i.test(ctx.lastUser),
    respond: (ctx) => {
      const r = resultsOf(ctx);
      const get = (name) => r.filter((x) => x.name === name).map((x) => x.value);
      const budget = get('get_budget')[0];
      if (!budget) return { content: 'Thought: First I need the budget and the group size.', tool_calls: [{ name: 'get_budget', arguments: {} }] };
      const flights = get('search_flights')[0];
      if (!flights) return { content: `Thought: ${budget.people} people from ${budget.from}. I'll look for flights.`, tool_calls: [{ name: 'search_flights', arguments: { from: budget.from, to: budget.to, people: budget.people } }] };
      const rem = get('remaining_budget')[0];
      if (!rem) return { content: `Thought: The cheapest flights cost ${rupees(flights.cheapest.total)}. How much is left for the hotel?`, tool_calls: [{ name: 'remaining_budget', arguments: { total: budget.total, spent: flights.cheapest.total } }] };
      const hotels = get('search_hotels');
      const found = hotels.find((h) => h.cheapest);
      if (!found) {
        const tried = ctx.messages.flatMap((m) => m.tool_calls ?? []).filter((c) => c.name === 'search_hotels').map((c) => c.arguments.area);
        const area = tried.length === 0 ? 'Baga' : FALLBACK_AREA[tried.at(-1)];
        if (!area) return { content: 'Answer: I could not find a hotel within the budget.' };
        return { content: `Thought: ${tried.length ? `Nothing fits in ${tried.at(-1)}. I'll try ${area}.` : `I can spend up to ${rupees(rem.hotel_cap)} on the hotel. I'll look in ${area}.`}`, tool_calls: [{ name: 'search_hotels', arguments: { area, nights: budget.nights, rooms: 2, max_total: rem.hotel_cap } }] };
      }
      const acts = get('list_activities');
      if (!acts.some((a) => a.area === found.cheapest.area)) return { content: `Thought: ${found.cheapest.name} fits. What can the team do in ${found.cheapest.area}?`, tool_calls: [{ name: 'list_activities', arguments: { area: found.cheapest.area } }] };
      return { content: summarizeTrip(r.map((x) => x.value)) };
    },
  },
  // ---------- reflection ----------
  {
    id: 'draft-email',
    description: 'Email writer: returns the scripted, generic first draft for ticket #4502.',
    match: (ctx) => ctx.system.startsWith(DRAFT_INSTRUCTION),
    respond: (ctx) => ({ content: /#4502/.test(ctx.lastUser) ? DRAFT_V1 : 'Hello,\n\nThank you for your message. We are looking into it.\n\nBest regards,\nAcme Support' }),
  },
  {
    id: 'critique-draft',
    description: 'Self-critique: checks the draft against the checklist, but always says the length is fine (it does not count words).',
    match: (ctx) => ctx.system.startsWith(CRITIC_INSTRUCTION),
    respond: (ctx) => {
      const maxWords = Number(ctx.lastUser.match(/At most (\d+) words/)?.[1] ?? 100);
      const draft = ctx.lastUser.split(/\nDraft:\n/)[1] ?? '';
      return { content: JSON.stringify(modelCritique(draft, { maxWords })) };
    },
  },
  {
    id: 'revise-draft',
    description: 'Reviser: applies the course\u2019s scripted edit for each listed problem (greeting, apology, cause, next step, cut filler for length).',
    match: (ctx) => ctx.system.startsWith(REVISE_INSTRUCTION),
    respond: (ctx) => {
      const draft = ctx.lastUser.match(/^Draft:\n([\s\S]*?)\n\nProblems:\n/)?.[1] ?? '';
      const problems = [...ctx.lastUser.matchAll(/^- ([\w-]+)$/gm)].map((m) => m[1]);
      const maxWords = Number(ctx.lastUser.match(/Word limit: (\d+)/)?.[1] ?? 100);
      return { content: reviseEmail(draft, problems, { maxWords }) };
    },
  },
  // ---------- short-term memory ----------
  {
    id: 'summarize-chat',
    description: 'Summarizer: keeps names, order numbers and bikes found by simple patterns, plus the topics discussed.',
    match: (ctx) => ctx.system.startsWith(SUMMARY_INSTRUCTION),
    respond: (ctx) => ({ content: summarizeMessages([{ role: 'user', content: ctx.lastUser }]) }),
  },
  {
    id: 'recall-from-chat',
    description: 'Asked for the user\u2019s name or order: answers only from what is in the request (earlier messages or a summary); otherwise says it does not know.',
    match: (ctx) => ctx.tools.length === 0 && /what[\u2019']?s my name|what is my name|which order are we/i.test(ctx.lastUser),
    respond: (ctx) => {
      const { name, order } = recallFacts(ctx.messages.slice(0, -1));
      if (name && order) return { content: `You\u2019re ${name}, and we\u2019re talking about order ${order}.` };
      if (name) return { content: `You\u2019re ${name}. I don\u2019t have your order number in this chat; could you share it again?` };
      if (order) return { content: `We\u2019re talking about order ${order}, but I don\u2019t know your name. Could you tell me again?` };
      return { content: 'I\u2019m sorry, I don\u2019t know your name or your order number. Could you tell me again?' };
    },
  },
  // ---------- long-term memory ----------
  {
    id: 'extract-memories',
    description: 'Memory extraction: returns the facts found in the message by simple patterns (name, bike, commute, diet, "remember that…"), as JSON.',
    match: (ctx) => ctx.system.startsWith(EXTRACT_INSTRUCTION),
    respond: (ctx) => ({ content: JSON.stringify(extractFacts(ctx.lastUser)) }),
  },
  {
    id: 'recommend-place',
    description: 'Where to eat near the Baner service centre: follows the first diet memory in the prompt (oldest first); with none, suggests the most popular place.',
    match: (ctx) => ctx.tools.length === 0 && /where can i eat|somewhere to eat/i.test(ctx.lastUser),
    respond: (ctx) => {
      const name = ctx.system.match(/user's name is ([A-Z][a-z]+)/)?.[1];
      const diet = ctx.system.match(/^- Diet: (.+?)\. \(saved/m)?.[1] ?? null;
      const hi = name ? `Hi ${name}! ` : '';
      const pick = (n) => RESTAURANTS.find((r) => r.name === n);
      if (diet && /vegetarian/.test(diet)) {
        const r = pick('Green Leaf Thali');
        return { content: `${hi}Try ${r.name}, ${r.walk} away: ${r.food}, so it fits your vegetarian diet.` };
      }
      const r = pick('Baner Grill House');
      if (diet && /everything/.test(diet)) return { content: `${hi}Try ${r.name}, ${r.walk} away: ${r.food}, since you like spicy food.` };
      return { content: `${hi}${r.name} is the most popular place nearby, ${r.walk} away: ${r.food}.` };
    },
  },
  // ---------- Agent Skills ----------
  {
    id: 'skill-agent',
    description: 'Agent with a skills catalog: activates the skill whose description shares the most keywords with the task (via activate_skill), then follows it (the warranty skill looks the order up and answers in its three-line format).',
    match: (ctx) => /<available_skills>/.test(ctx.system) || ctx.messages.some((m) => /<skill_content name="/.test(plain(m))),
    respond: (ctx) => {
      const loaded = ctx.messages.map((m) => plain(m).match(/<skill_content name="([a-z0-9-]+)">/)?.[1]).filter(Boolean).at(-1);
      if (!loaded) {
        const pick = pickSkill(ctx.lastUser, parseCatalog(ctx.system));
        if (pick && ctx.hasTool('activate_skill')) return { content: `Thought: This matches the ${pick.name} skill. I'll load its instructions.`, tool_calls: [{ name: 'activate_skill', arguments: { name: pick.name } }] };
        return { content: 'I don\u2019t have instructions for that. Please check the Acme website or ask a support colleague.' };
      }
      if (loaded === 'warranty-check') {
        const id = ctx.lastUser.match(/\bAC-\d{5}\b/)?.[0];
        const order = resultsOf(ctx).find((x) => x.name === 'get_order')?.value;
        if (!id) return { content: 'Decision: needs a person\nReason: there is no order number in the message.\nNext step: please send your order number.' };
        if (!order && ctx.hasTool('get_order')) return { content: 'Thought: The skill says to read the purchase date first.', tool_calls: [{ name: 'get_order', arguments: { order_id: id } }] };
        if (!order || order.error) return { content: `Decision: needs a person\nReason: I could not find order ${id}.\nNext step: please check the order number.` };
        if (/crash/i.test(ctx.lastUser)) return { content: 'Decision: needs a person\nReason: crash-damage claims are decided by a person.\nNext step: a colleague will contact you.' };
        const part = /frame/i.test(ctx.lastUser) ? 'frame' : /battery/i.test(ctx.lastUser) ? 'battery' : 'motor';
        const claimDate = ctx.lastUser.match(/claim date (\d{4}-\d{2}-\d{2})/)?.[1] ?? order.purchased;
        const d = warrantyDecision({ part, purchased: order.purchased, claimDate });
        return {
          content: `Decision: ${d.covered ? 'covered' : 'not covered'}\nReason: the ${part} is covered for ${d.limit} months, and your bike was bought ${d.months} months before this claim.\nNext step: ${d.covered ? 'book a repair at an authorised Acme service centre and bring your invoice.' : 'we can offer a paid repair at an Acme service centre.'}`,
        };
      }
      if (loaded === 'return-request') {
        return { content: /\bbike\b/i.test(ctx.lastUser) ? 'Bikes can be returned within 14 days of delivery. Start the return from the Orders page and print the prepaid label.' : 'Accessories can be returned within 30 days of delivery. Start the return from the Orders page and print the prepaid label.' };
      }
      return { content: `I\u2019ve loaded the ${loaded} skill and will follow its steps.` };
    },
  },
  // ---------- human in the loop ----------
  {
    id: 'refund-agent',
    description: 'Refund agent: looks the order up, asks to refund the full total, then reports what really happened (refunded, refunded with a reviewer\u2019s change, rejected, or failed).',
    match: (ctx) => ctx.hasTool('issue_refund'),
    respond: (ctx) => {
      const id = ctx.lastUser.match(/\bAC-\d{5}\b/)?.[0];
      if (!id) return { content: 'Could you give me the order number, please?' };
      const r = resultsOf(ctx);
      const order = r.find((x) => x.name === 'get_order')?.value;
      if (!order) return { content: `Thought: I need order ${id} first.`, tool_calls: [{ name: 'get_order', arguments: { order_id: id } }] };
      if (order.error) return { content: `I couldn\u2019t find order ${id}. Could you check the number?` };
      const refund = r.find((x) => x.name === 'issue_refund')?.value;
      if (!refund) {
        const reason = /broken/i.test(ctx.lastUser) ? 'arrived broken' : /returned/i.test(ctx.lastUser) ? 'item returned, refund not received' : /changed my mind/i.test(ctx.lastUser) ? 'customer changed their mind' : 'customer request';
        return { content: `Thought: ${order.item}, ${rupees(order.total)}. I'll refund it.`, tool_calls: [{ name: 'issue_refund', arguments: { order_id: id, amount: order.total, reason } }] };
      }
      if (refund.rejected) return { content: `I\u2019m sorry, I can\u2019t refund order ${id}. A colleague reviewed it and said: "${refund.reason}"` };
      if (refund.refunded && refund.edited_by_reviewer) return { content: `A colleague reviewed your request and approved a refund of ${rupees(refund.amount)} for order ${id} (the order total was ${rupees(order.total)}). It goes back to your original payment method.` };
      if (refund.refunded) return { content: `Done: I\u2019ve refunded ${rupees(refund.amount)} for order ${id}. It goes back to your original payment method.` };
      return { content: `I couldn\u2019t issue the refund for order ${id}: ${refund.error ?? 'it was not allowed'}.` };
    },
  },
];
