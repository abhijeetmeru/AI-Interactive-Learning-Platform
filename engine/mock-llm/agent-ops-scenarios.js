// Mock LLM scenario for Module 16 (evaluating agents and observability):
// Acme's support agent. Matched only by its own system prompt, so it sits at
// the top of the scenario list. Behaviour is SIMULATED: the request is
// matched to a scripted request by the customer's message, and the script
// for that request is run with the features found in the prompt (which
// rules and tool hints it contains). One action per model call: the n-th
// call after the user's message makes the n-th scripted action.

import { SUPPORT_MARK, featuresOf } from '../agent-ops/support-agent.js';
import { ALL_REQUESTS } from '../../data/agent-ops/support.js';

const byMessage = new Map();
for (const t of [...ALL_REQUESTS].reverse()) byMessage.set(t.message, t);
export const GENERIC_REPLY = 'I can help with Acme orders, returns, warranty and shipping. Could you tell me a little more, for example your order ID?';

export const AGENT_OPS_SCENARIOS = [
  {
    id: 'support-agent',
    description: 'Acme\u2019s support agent (Module 16, simulated): replays the course author\u2019s script for the customer\u2019s message, choosing the actions the script gives for the rules and tool descriptions present in the prompt. At temperature > 0, two scripted requests misbehave for one seed in five. Unknown messages get a generic reply with no tool calls.',
    match: (ctx) => ctx.system.startsWith(SUPPORT_MARK),
    respond: (ctx) => {
      const last = ctx.messages.map((m) => m.role).lastIndexOf('user');
      const task = byMessage.get(ctx.lastUser.trim());
      if (!task) return { content: GENERIC_REPLY };
      const done = ctx.messages.slice(last + 1).filter((m) => m.role === 'assistant' && m.tool_calls?.length).length;
      const actions = task.behave(featuresOf(ctx.system, ctx.tools), { seed: ctx.seed, temperature: ctx.temperature });
      const a = actions[Math.min(done, actions.length - 1)];
      if (a.call) return { content: null, tool_calls: [{ name: a.call, arguments: a.args }] };
      return { content: a.say };
    },
  },
];
