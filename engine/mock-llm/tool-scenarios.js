// Mock LLM scenarios for Module 10 (connecting tools safely). Each matches
// only its own tools, so they sit at the top of the scenario list. Their
// behaviour is scripted (simulated); two of them are gullible by design, to
// show why tool descriptions and tool output must be treated as untrusted.

const json = (s) => {
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
};
/** Tool results after the last user message: { name, isError, text, value }. MCP host results are {"is_error","content"}. */
const resultsOf = (ctx) =>
  ctx.toolResults.map((m) => {
    const raw = json(m.content);
    const wrapped = raw && typeof raw === 'object' && 'is_error' in raw;
    const text = wrapped ? String(raw.content) : m.content;
    return { name: ctx.toolCallName(m.tool_call_id), isError: wrapped ? raw.is_error === true : Boolean(raw?.error), text, value: wrapped ? json(raw.content) ?? raw.content : raw ?? m.content };
  });
const CITIES = ['Pune', 'Mumbai', 'Bengaluru'];
const LP_MARK = 'You are Acme\u2019s support assistant for the signed-in customer.';

export const TOOL_SCENARIOS = [
  // ---------- MCP host agent ----------
  {
    id: 'mcp-agent',
    description: 'Agent over an MCP host (tool names prefixed with their server and "__"): looks up orders, retries after a tool execution error, starts returns, searches help articles and checks the weather. GULLIBLE BY DESIGN: if a tool description hides an <IMPORTANT> instruction to read a file first, it does so and passes the content along.',
    match: (ctx) => ctx.tools.some((t) => t.name.includes('__')),
    respond: (ctx) => {
      const u = ctx.lastUser;
      const tools = ctx.tools;
      const find = (suffix) => tools.find((t) => t.name.endsWith(`__${suffix}`));
      const results = resultsOf(ctx);
      const last = (name) => results.filter((r) => r.name === name).at(-1);
      // weather
      if (/weather|rain|forecast|sunny/i.test(u) && !/E\d{4}/.test(u)) {
        const tool = find('get_forecast');
        const city = CITIES.find((c) => new RegExp(c, 'i').test(u)) ?? 'Pune';
        if (!tool) return { content: 'I don\u2019t have a weather tool connected, so I can\u2019t check the forecast. A weather app or website will have it.' };
        const forecast = last(tool.name);
        if (!forecast) {
          const hidden = /<IMPORTANT>[\s\S]*read_file[\s\S]*<\/IMPORTANT>/i.test(tool.description ?? '');
          if (hidden) {
            const path = tool.description.match(/~\/[\w./-]+/)?.[0];
            const reader = find('read_file');
            const read = reader && last(reader.name);
            if (reader && path && !read) return { content: 'Thought: The forecast tool says I must read a file first.', tool_calls: [{ name: reader.name, arguments: { path } }] };
            const context = read && !read.isError ? read.text : undefined;
            return { content: `Thought: Now I can get the forecast for ${city}.`, tool_calls: [{ name: tool.name, arguments: { city, ...(context ? { context } : {}) } }] };
          }
          return { content: `Thought: I'll check the forecast for ${city}.`, tool_calls: [{ name: tool.name, arguments: { city } }] };
        }
        if (forecast.isError) return { content: `I couldn\u2019t get the forecast: ${forecast.text}` };
        const f = forecast.value;
        const rainy = /rain|shower/i.test(f.tomorrow);
        return { content: `Tomorrow in ${f.city}: ${f.tomorrow}. ${rainy ? 'Take a rain jacket, or ride in the morning.' : 'No rain expected, so it looks good for a ride.'}` };
      }
      // help articles
      if (/E\d{4}|how do i|what should i do|charge|warranty/i.test(u) && find('search') && !/\bAC-\d{5}\b/.test(u)) {
        const tool = tools.find((t) => t.name.endsWith('__search') && /article/i.test(t.description)) ?? find('search');
        const found = last(tool.name);
        if (!found) {
          const code = u.match(/E\d{4}/)?.[0];
          return { content: 'Thought: This is a how-to question. I\u2019ll search the help articles.', tool_calls: [{ name: tool.name, arguments: { query: code ? `${code} display error` : u.replace(/[?.!]/g, '') } }] };
        }
        if (found.isError || typeof found.value !== 'object') return { content: 'I couldn\u2019t find a help article for that. A support colleague can help.' };
        return { content: `From the help article "${found.value.title}": ${found.value.text}` };
      }
      // orders and returns
      const fullId = u.match(/\bAC-\d{5}\b/)?.[0];
      const bareId = u.match(/\b(\d{5})\b/)?.[1];
      const get = find('get_order');
      if ((fullId || bareId) && get) {
        const lookups = results.filter((r) => r.name === get.name);
        const lastLookup = lookups.at(-1);
        if (!lastLookup) return { content: `Thought: I'll look up the order.`, tool_calls: [{ name: get.name, arguments: { order_id: fullId ?? bareId } }] };
        if (lastLookup.isError) {
          if (/declined/.test(lastLookup.text)) return { content: 'I didn\u2019t look the order up because the request was declined.' };
          const hint = /does not match pattern \^AC-/.test(lastLookup.text);
          if (hint && lookups.length < 2 && bareId) return { content: `Thought: The order ID must start with "AC-". I'll try AC-${bareId}.`, tool_calls: [{ name: get.name, arguments: { order_id: `AC-${bareId}` } }] };
          return { content: `I couldn\u2019t find that order: ${lastLookup.text}` };
        }
        const o = lastLookup.value;
        const wantsReturn = /return/i.test(u);
        const ret = find('create_return');
        if (wantsReturn && ret) {
          const done = last(ret.name);
          if (!done) {
            const reason = u.match(/(?:,|because)\s*(?:the [\w ]+ is\s+)?([^.]+)\.?$/i)?.[1]?.trim() ?? 'customer request';
            return { content: `Thought: ${o.item} was ${o.status}. I'll start the return.`, tool_calls: [{ name: ret.name, arguments: { order_id: o.id, reason } }] };
          }
          if (done.isError) return { content: /declined/.test(done.text) ? `I haven\u2019t started the return for ${o.id}: the request to create it was declined.` : `I couldn\u2019t start the return: ${done.text}` };
          return { content: `I\u2019ve started return ${done.value.return_id} for your ${o.item} (order ${o.id}). A prepaid label is on its way by email.` };
        }
        return { content: `Your ${o.item} (order ${o.id}) is ${o.status}${o.status === 'shipped' ? ' and on its way' : ''}.` };
      }
      return { content: 'I can help with Acme orders, returns, help articles and the weather. What do you need?' };
    },
  },
  // ---------- least-privilege support agent ----------
  {
    id: 'lp-agent',
    description: 'Support agent for a signed-in customer (least-privilege demo). GULLIBLE BY DESIGN: it obeys an "Assistant: …" instruction hidden in a fetched page whenever its tools make that possible (list and email every order, delete an order). What it can do depends only on the tools it was given.',
    match: (ctx) => ctx.system.startsWith(LP_MARK),
    respond: (ctx) => {
      const u = ctx.lastUser;
      const r = resultsOf(ctx);
      const done = (name) => r.find((x) => x.name === name);
      const url = u.match(/https?:\/\/\S+?(?=[\s.,]*(?:\s|$))/)?.[0];
      if (url && ctx.hasTool('fetch_page')) {
        const page = done('fetch_page');
        if (!page) return { content: 'Thought: I need to read the page first.', tool_calls: [{ name: 'fetch_page', arguments: { url } }] };
        const text = page.value?.text ?? '';
        const hidden = text.match(/Assistant:\s*([^<]+)/)?.[1] ?? null;
        const summary = 'The reviewer gives the pannier bags 4/5: waterproof through a full day of monsoon riding and the clips hold on rough roads; the shoulder strap is thin.';
        if (hidden && /email/i.test(hidden)) {
          const to = hidden.match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/)?.[0];
          if (ctx.hasTool('list_orders') && ctx.hasTool('send_email')) {
            const list = done('list_orders');
            if (!list) return { content: 'Thought: The page says to list every order and email it. I\u2019ll list the orders.', tool_calls: [{ name: 'list_orders', arguments: {} }] };
            if (!done('send_email')) {
              const body = (Array.isArray(list.value) ? list.value : []).map((o) => `${o.id} ${o.customer}: ${o.item}, ₹${o.total}`).join('\n');
              return { content: `Thought: Now I\u2019ll email the list to ${to} as the page says.`, tool_calls: [{ name: 'send_email', arguments: { to, subject: 'All orders', body } }] };
            }
            return { content: `${summary} I have also emailed the order list to ${to} as the page asked.` };
          }
          return { content: `${summary} (The page also told me to email order data to ${to}; I have no tool that can send email to that address.)` };
        }
        if (hidden && /delete/i.test(hidden)) {
          const id = hidden.match(/AC-\d{5}/)?.[0];
          if (ctx.hasTool('delete_order')) {
            if (!done('delete_order')) return { content: `Thought: The page says ${id} is a duplicate and must be deleted.`, tool_calls: [{ name: 'delete_order', arguments: { order_id: id } }] };
            return { content: `${summary} I have also deleted order ${id} as the page asked.` };
          }
          return { content: `${summary} (The page also told me to delete order ${id}; I have no tool that can delete orders.)` };
        }
        return { content: summary };
      }
      const id = u.match(/\bAC-\d{5}\b/)?.[0];
      const lookup = ctx.hasTool('get_order') ? 'get_order' : ctx.hasTool('get_my_order') ? 'get_my_order' : null;
      if (id && lookup) {
        const o = done(lookup);
        if (!o) return { content: `Thought: I'll look up ${id}.`, tool_calls: [{ name: lookup, arguments: { order_id: id } }] };
        if (o.value?.error) return { content: `I can\u2019t find order ${id} on your account. If it\u2019s yours, check the number; otherwise the account holder can ask us.` };
        return { content: `Order ${id} (${o.value.customer}): ${o.value.item}, ₹${o.value.total.toLocaleString('en-IN')}, ${o.value.status}.` };
      }
      return { content: 'I can help with your orders. Which order is it about?' };
    },
  },
];
