// Mock LLM scenario for Module 18 (serving models fast): Acme's store
// assistant, used to stream a realistic answer (with ₹ prices, so the bytes
// include multi-byte UTF-8 characters) and a tool call whose arguments
// stream as JSON fragments. Matched only by its own full system prompt. The
// replies are SCRIPTED by the course author; the shop facts are invented.

export const STORE_MARK = 'You are Acme Cycles\u2019 store assistant.';
// The first sentence is shared with Module 14's agents-sdk triage prompt, so
// the scenario matches the whole streaming system prompt, not just the mark.
export const STORE_RULES = 'Answer briefly and only about Acme products, prices, delivery and orders.';

export const STORE_REPLIES = Object.freeze({
  city300: 'The City 300 costs ₹38,500 and is in stock in all three sizes. Standard delivery takes 4 to 6 working days and is free on orders over ₹25,000, so this bike ships at no extra cost. If you need it sooner, express delivery takes 2 working days for ₹1,200. Every City 300 comes with a 2-year frame warranty and a free first service after 300 km. Would you like help choosing a size?',
  fallback: 'I can help with Acme bikes, prices, delivery and orders. Could you tell me which product or order you mean?',
});

const ORDER_ID = /\bAC-\d{4,6}\b/i;

export const SERVING_SCENARIOS = [
  {
    id: 'store-assistant',
    description: 'Acme\u2019s store assistant for the streaming lessons (Module 18, scripted): answers a question about the City 300 with a fixed 80-word reply containing ₹ prices; when a get_order tool is offered and the message names an order id, calls get_order with that id; anything else gets a short fallback.',
    match: (ctx) => ctx.system.startsWith(`${STORE_MARK} ${STORE_RULES}`),
    respond: (ctx) => {
      const q = ctx.lastUser;
      if (ctx.toolResults.length) {
        const r = (() => {
          try {
            return JSON.parse(ctx.toolResults.at(-1).content);
          } catch {
            return {};
          }
        })();
        return { content: `Your order ${r.order_id ?? ''} is ${r.status ?? 'being processed'}${r.eta ? ` and should arrive on ${r.eta}` : ''}.`.replace(/\s+/g, ' ') };
      }
      const id = q.match(ORDER_ID);
      if (id && ctx.hasTool('get_order')) return { content: null, tool_calls: [{ name: 'get_order', arguments: { order_id: id[0].toUpperCase(), include: ['status', 'items', 'delivery_estimate'] } }] };
      if (/city\s*300/i.test(q)) return { content: STORE_REPLIES.city300 };
      return { content: STORE_REPLIES.fallback };
    },
  },
];
