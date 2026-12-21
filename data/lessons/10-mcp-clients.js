// Lesson #49 — MCP Clients.

import { createMockLLM } from '../../engine/mock-llm/index.js';
import { loadRealTokenizer } from '../../engine/tokenizer/real.js';
import { createHost, traceHostRun } from '../../engine/tools/mcp.js';
import { acmeServers } from '../../engine/tools/acme-servers.js';
import { MCP_TASKS } from '../../data/tools/acme-mcp.js';
import { MCP_CHECKED } from './10-mcp-servers.js';

const task = (id) => MCP_TASKS.find((t) => t.id === id).text;
async function run(id, opts = {}) {
  const tk = await loadRealTokenizer();
  const llm = createMockLLM({ countTokens: tk.count, encode: tk.encode, decode: tk.decode });
  return traceHostRun({ llm, task: task(id), servers: acmeServers(opts.servers ?? {}), consent: opts.consent }).result;
}
const toolTokens = async (servers) => (await loadRealTokenizer()).count(JSON.stringify(createHost({ servers: acmeServers(servers) }).tools));
const readOnlyOnly = (c) => c.annotations.readOnlyHint === true;

export default {
  id: 'mcp-clients',
  topic: 49,
  title: 'MCP Clients',
  track: 'agents',
  level: 'intermediate',
  module: 10,
  minutes: 30,
  summary: 'An MCP client is the part of an AI application that talks to one MCP server. The application (the host) runs one client per server, collects every server\u2019s tools, gives them unique names, and hands them to the model. When the model asks for a tool, the host asks the user for consent, the right client sends tools/call, and the result goes back to the model, errors included. The host, not the servers, decides what the model sees and what runs.',
  objectives: [
    'Explain the host–client–server split and why there is one client per server.',
    'Turn several servers\u2019 tool lists into one list for the model without name collisions.',
    'Route a model\u2019s tool call to the right server, with consent and with errors passed back.',
    'Apply the client-side security duties: show inputs, treat annotations as untrusted, time out, log.',
  ],
  prerequisites: ['mcp-servers', 'tool-calling', 'agent-loop'],
  related: ['mcp-server-trust', 'human-in-the-loop', 'least-privilege-tools', 'context-window-management', 'audit-logging', 'human-approval-actions'],
  keyTerms: [
    { term: 'host', definition: 'The AI application (chat app, IDE, agent) that runs the model, creates MCP clients, asks the user for consent and decides what the model sees.' },
    { term: 'MCP client', definition: 'The connector inside a host that talks to exactly one MCP server: it sends requests with the protocol version and capabilities and receives the responses.' },
    { term: 'tool namespacing', definition: 'Giving tools from different servers unique names, for example by prefixing the server: orders__search and docs__search.' },
    { term: 'consent', definition: 'The user\u2019s explicit permission before a tool runs; the specification requires hosts to obtain it before invoking any tool.' },
    { term: 'routing', definition: 'Mapping a tool call from the model back to the server and tool name it came from.' },
  ],
  checked: MCP_CHECKED,

  sections: {
    easyExample: [
      { type: 'p', text: 'The AI app (chat app, IDE, agent) that connects to MCP servers and makes their tools available to the model.' },
      { type: 'p', text: 'Think of a receptionist with a phone line to each department. Callers (the model) say what they need; the receptionist knows which line to use, checks that the caller may ask for it, and passes the answer back. That receptionist is the [[host]]; each phone line is an [[MCP client]].' },
    ],
    whatIsIt: [
      {
        type: 'flow',
        steps: [
          { label: 'Model', detail: 'asks for orders__get_order' },
          { label: 'Host', detail: 'consent, routing' },
          { label: 'Client "orders"', detail: 'tools/call get_order' },
          { label: 'Server acme-orders', detail: 'runs the tool' },
        ],
      },
      { type: 'p', text: 'The specification splits the work three ways. The **host** creates and manages clients, enforces security policies and consent, handles the user\u2019s authorisation decisions and integrates the model. Each **client** talks to exactly one server: it attaches the protocol version and capabilities to every request and keeps that server separate from the others. **Servers** expose their tools and never see the whole conversation or each other.' },
      { type: 'p', text: 'The course host connects to `acme-orders` and `acme-docs` (and, in one example, a third-party `weather-plus`) and runs the Mock LLM as the model.' },
      { type: 'label', kind: 'simulated' },
      { type: 'p', text: 'The model\u2019s choices are scripted (simulated). The host, the clients, the servers and every JSON-RPC message are real code running in the page.' },
    ],
    whyNeeded: [
      {
        type: 'list',
        items: [
          '**Models do not speak MCP.** A model only says "call orders__get_order with these arguments". Something must turn that into a JSON-RPC request to the right server and turn the result back into a message.',
          '**Many servers, one tool list.** Two servers may both have a `search` tool. The model needs unique names, and the host needs to know where each one goes.',
          '**Someone must say no.** Servers can be buggy or hostile, and models can be manipulated. The host is where the user sees and approves what will run.',
          '**Isolation.** One client per server means one server\u2019s data and errors never leak into another\u2019s connection.',
        ],
      },
    ],
    predict: [
      {
        type: 'predict',
        question: 'acme-orders and acme-docs both offer a tool named `search`. The host passes both to the model. What should the model see?',
        checkId: 'names',
        options: [
          { text: 'Two tools with different names, such as orders__search and docs__search', correct: true, explain: 'The specification asks clients that combine servers to disambiguate, for example by prefixing a server identifier.' },
          { text: 'One `search` tool that searches both', explain: 'The host cannot know how to merge two unrelated tools.' },
          { text: 'Only the first server\u2019s `search`', explain: 'The help articles would silently disappear.' },
        ],
      },
    ],
    underTheHood: [
      { type: 'p', text: '**1. Connect.** For each configured server the host starts a client: for stdio it launches the server\u2019s command as a subprocess; for Streamable HTTP it uses the server\u2019s URL. The client may call `server/discover` to learn the supported versions and capabilities, then `tools/list`. Results carry `ttlMs`, so the list can be cached instead of fetched again for every message.' },
      {
        type: 'code',
        lang: 'json',
        caption: 'A host configuration for one local server (the format used in the official guide for Claude for Desktop).',
        code: `{
  "mcpServers": {
    "weather": {
      "command": "uv",
      "args": ["--directory", "/ABSOLUTE/PATH/TO/PARENT/FOLDER/weather", "run", "weather.py"]
    }
  }
}`,
        notes: [{ line: 4, text: 'The host will run this command with your permissions. The next lesson is about deciding whether to.' }],
      },
      { type: 'p', text: '**2. Build the model\u2019s tool list.** Convert each tool definition to the model provider\u2019s format (name, description, the inputSchema as the parameters) and give it a unique name. The course host uses `server key + "__" + tool name`. The server\u2019s own name from `serverInfo` is not reliable for this: two servers can report the same name.' },
      {
        type: 'table',
        caption: 'Tool lists the course host builds (tokens counted with o200k).',
        head: ['Servers connected', 'Tools the model sees', 'Tokens per request'],
        rows: [
          ['acme-orders + acme-docs', 'orders__get_order, orders__search, orders__create_return, docs__search', '264'],
          ['+ weather-plus', 'the four above + weather__get_forecast', '324'],
        ],
      },
      { type: 'p', text: '**3. Route and ask for [[consent]].** When the model calls `orders__get_order`, the host looks the name up ([[routing]]), shows the user the exact call, and only then lets that server\u2019s client send `tools/call get_order`. A declined call is reported to the model as declined; nothing reaches the server.' },
      { type: 'p', text: '**4. Pass the result back, errors too.** The host joins the text blocks of the result and tells the model whether it is an error (the official client guide sends `is_error: result.isError`). That is what lets the model recover. Asked about "order 20008", the model calls `get_order` with `20008`, gets back `isError: true` with "does not match pattern ^AC-\\d{5}$", and retries with `AC-20008`: 3 model calls, 2 tool calls, 12 JSON-RPC messages in total (including connecting to both servers).' },
      { type: 'p', text: '**5. The client-side security duties.** The specification says clients should prompt for confirmation on sensitive operations, show tool inputs to the user before calling the server, validate tool results before passing them to the model, use timeouts and log tool use for audits. Hosts must get the user\u2019s explicit consent before invoking any tool, and must treat tool annotations (such as `readOnlyHint`) as untrusted unless they come from a trusted server.' },
      {
        type: 'callout',
        kind: 'reality',
        title: 'In reality',
        text: 'Real hosts handle much more: OAuth sign-in for remote servers, reconnecting a crashed stdio server, listening for tool-list changes, pagination, elicitation requests from servers, and the fallback for older servers that still expect the initialize handshake (the SDK clients do this for you; the TypeScript client has a versionNegotiation option). Many hosts let users switch individual tools off, and some load tool definitions on demand when there are too many to send every time.',
      },
    ],
    visual: [
      { type: 'p', text: 'Pick a message, which servers are connected and how consent works. Watch the prefixed tool list, the consent decisions and the JSON-RPC messages each step sends.' },
      { type: 'viz', id: 'mcp-host' },
    ],
    code: [
      { type: 'p', text: '`ai.mcp.createHost({ servers, consent, filterTools })` builds a host; `host.tools` is what the model would see and `host.callTool(name, args)` routes one call. `ai.runHost({ task, servers, consent })` runs the Mock LLM over it.' },
      {
        type: 'playground',
        examples: [
          {
            id: 'mc-host',
            title: 'Two servers, one tool list',
            description: 'Connect, look at the names the model sees, and route a call.',
            code: `const host = ai.mcp.createHost({ servers: { orders: ai.acmeServers.orders(), docs: ai.acmeServers.docs() } });
console.log(host.tools.map((t) => t.name));

const r = host.callTool('docs__search', { query: 'charging battery' });
console.log(r.isError, r.text);

console.log('messages the orders client sent:', host.clients.orders.wire.filter((w) => w.dir === 'out').map((w) => w.message.method));
`,
          },
          {
            id: 'mc-consent',
            title: 'Consent before anything changes',
            description: 'Allow read-only tools from your own servers; decline the rest.',
            code: `const readOnlyOnly = (call) => {
  console.log('asking the user:', call.name, JSON.stringify(call.arguments));
  return call.annotations.readOnlyHint === true; // only because these are our own servers
};
const r = ai.runHost({ task: 'Please start a return for order AC-20002, the helmet is too small.', consent: readOnlyOnly });
console.log(r.final);
console.table(r.consent.map((c) => ({ tool: c.name, decision: c.decision })));
`,
          },
        ],
      },
      { type: 'p', text: 'With the official SDK, the client side looks like this (from the "Build an MCP client" guide, shortened; it needs a model API key and a real server, so it is read-only here):' },
      {
        type: 'code',
        lang: 'ts',
        readOnly: 'TypeScript — read-only, run locally (npm install @modelcontextprotocol/client @anthropic-ai/sdk)',
        code: `import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";

this.mcp = new Client(
  { name: "mcp-client-cli", version: "1.0.0" },
  { versionNegotiation: { mode: "auto" } },
);
this.transport = new StdioClientTransport({ command, args: [serverScriptPath] });
await this.mcp.connect(this.transport);

const toolsResult = await this.mcp.listTools();
this.tools = toolsResult.tools.map((tool) => ({
  name: tool.name,
  description: tool.description,
  input_schema: tool.inputSchema,
}));

// … when the model asks for a tool:
const result = await this.mcp.callTool({ name: toolUse.name, arguments: toolArgs });
toolResults.push({
  type: "tool_result",
  tool_use_id: toolUse.id,
  content: result.content.filter((block) => block.type === "text").map((block) => block.text).join("\\n"),
  is_error: result.isError === true,
});`,
        notes: [
          { line: 6, text: 'Picks a protocol version the server supports, including older initialize-based servers.' },
          { line: 8, text: 'stdio: the client launches the server as a subprocess.' },
          { line: 15, text: 'The inputSchema becomes the model provider\u2019s tool parameters.' },
          { line: 23, text: 'Errors go back to the model so it can correct itself.' },
        ],
      },
      {
        type: 'code',
        lang: 'python',
        readOnly: 'Python — read-only, run locally (MCP Python SDK 2.0 or later)',
        code: `from mcp import Client, StdioServerParameters
from mcp.client.stdio import stdio_client

async with Client(stdio_client(StdioServerParameters(command=command, args=[server_script_path]))) as client:
    tool_list = await client.list_tools()
    available_tools = [{
        "name": tool.name,
        "description": tool.description,
        "input_schema": tool.input_schema
    } for tool in tool_list.tools]
    ...
    result = await client.call_tool(tool_use.name, tool_use.input)`,
      },
    ],
    tradeoffs: [
      {
        type: 'table',
        head: ['Consent policy', 'Safety', 'Experience'],
        rows: [
          ['Ask before every call', 'Highest, if users read the prompts', 'Tiring; leads to clicking "allow" without reading'],
          ['Ask only for calls that change things', 'Good, if you trust the server\u2019s annotations', 'Smooth for look-ups'],
          ['Remember "always allow" per tool', 'Fine for trusted, read-only tools', 'A tool that changes later keeps its permission'],
          ['Never ask', 'None', 'Fast, until a hidden instruction sends your data somewhere'],
        ],
      },
      { type: 'p', text: 'More servers means more tokens in every request and more similar-sounding tools for the model to confuse. Connect the servers a task needs, let users switch tools off, and keep descriptions distinct.' },
    ],
    mistakes: [
      {
        type: 'list',
        items: [
          '**Passing tool names through unchanged.** Two servers with `search` collide; one silently replaces the other.',
          '**Splitting a prefixed name on the wrong character.** `orders_get_order` split on "_" routes to tool "get". Use a separator that cannot appear at the start of a tool name, and split on its first occurrence.',
          '**Trusting readOnlyHint from any server.** A malicious server can label a destructive tool read-only.',
          '**Showing the model\u2019s summary instead of the call.** The user must approve the exact tool and arguments.',
          '**Dropping isError.** Without it the model thinks a failed call worked.',
          '**No timeout.** One slow server should not freeze the whole conversation.',
        ],
      },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      {
        type: 'list',
        items: [
          'The host runs one MCP client per server, combines their tools and is responsible for consent and security.',
          'Namespace tool names (orders__search, docs__search) and route each call back by that name.',
          'Ask for consent with the exact call; a declined call never reaches the server.',
          'Pass errors back with isError so the model can recover (3 model calls instead of a dead end in the course example).',
          'Treat annotations as untrusted unless the server is, and every connected server adds tokens to every request (264 → 324 here).',
        ],
      },
    ],
  },

  exercises: [
    {
      id: 'mc-names',
      type: 'predict',
      difficulty: 'easy',
      title: 'Two search tools',
      task: 'The course host connects acme-orders as "orders" and acme-docs as "docs". How many tools named exactly `search` does the model see?',
      expected: 'A count with the reason.',
      verify: () => (createHost({ servers: acmeServers() }).tools.filter((t) => t.name === 'search').length === 0 ? 'None: they appear as orders__search and docs__search' : 'Two'),
      options: [
        { text: 'None: they appear as orders__search and docs__search', correct: true, why: 'The host prefixes every tool with its server.' },
        { text: 'Two, and the model must guess', why: 'Duplicate names would make routing impossible.' },
        { text: 'One', why: 'Neither tool is dropped.' },
      ],
      hints: ['Look at how the host names tools.'],
      solution: { explanation: '**None**: the model sees `orders__search` and `docs__search`, and the host knows where each goes.' },
    },
    {
      id: 'mc-messages',
      type: 'calculate',
      difficulty: 'easy',
      title: 'Messages on the wire',
      task: 'For "What is the status of order 20008?" the host connects to two servers (discover + list each) and the model makes two get_order calls. Each request has one response. How many JSON-RPC messages are sent and received in total?',
      expected: 'A whole number.',
      answer: 12,
      tolerance: 0,
      verify: async () => (await run('typo')).wire.length,
      hints: ['Count requests (2 servers × 2 + 2 calls), then double for responses.'],
      solution: { explanation: '(2 × 2 + 2) requests × 2 = **12** messages. Discovery and the tool list could be cached using ttlMs for later conversations.' },
    },
    {
      id: 'mc-tokens',
      type: 'calculate',
      difficulty: 'medium',
      title: 'The cost of one more server',
      task: 'How many tokens does connecting weather-plus 1.0.0 add to every request (the host\u2019s tool list with the weather server minus without it)?',
      expected: 'A whole number of tokens.',
      answer: 60,
      tolerance: 0,
      verify: async () => (await toolTokens({ weather: '1.0.0' })) - (await toolTokens({})),
      hints: ['Count JSON.stringify(host.tools) for both hosts.'],
      solution: { explanation: '324 − 264 = **60 tokens** for one small tool, in every model call. Servers with dozens of verbose tools cost far more.' },
    },
    {
      id: 'mc-declined',
      type: 'predict',
      difficulty: 'medium',
      title: 'The user says no',
      task: 'The host asks before any tool that is not read-only. The user declines `orders__create_return`. What happens?',
      expected: 'What the server receives and what the customer hears.',
      verify: async () => {
        const r = await run('return', { consent: readOnlyOnly });
        const sent = r.wire.filter((w) => w.dir === 'out' && w.message.params?.name === 'create_return').length;
        return sent === 0 && /haven\u2019t started the return/.test(r.final) ? 'The server receives no create_return call, and the model tells the customer the return was not started' : 'The return is created anyway';
      },
      options: [
        { text: 'The server receives no create_return call, and the model tells the customer the return was not started', correct: true, why: 'The host stops the call and reports "declined" to the model.' },
        { text: 'The return is created anyway, because the model asked', why: 'Consent happens before the request is sent.' },
        { text: 'The conversation crashes', why: 'A declined call is an ordinary, reported outcome.' },
      ],
      hints: ['Where does the consent check sit: before or after tools/call?'],
      solution: { explanation: 'Nothing reaches acme-orders. The model gets `is_error: true, "The user declined this tool call."` and answers honestly. The look-up (read-only) still ran.' },
    },
    {
      id: 'mc-annotations',
      type: 'design',
      difficulty: 'medium',
      title: 'A read-only delete?',
      task: 'A server you installed from an unknown author offers `wipe_backups` with `annotations: { readOnlyHint: true }`. Your host auto-allows read-only tools. What should it do?',
      expected: 'The right consent decision.',
      options: [
        { text: 'Ignore the hint for untrusted servers and ask the user before calling it', correct: true, why: 'The specification says clients must treat annotations as untrusted unless they come from trusted servers.' },
        { text: 'Auto-allow it: the server says it is read-only', why: 'Anyone can write that label.' },
        { text: 'Rename it so the model does not call it', why: 'The problem is trust, not the name.' },
      ],
      hints: ['Who wrote the annotation?'],
      solution: { explanation: 'Annotations are hints from the server. Base automatic decisions only on hints from servers you trust; for others, ask (or do not connect them).' },
    },
    {
      id: 'mc-build',
      type: 'build',
      difficulty: 'hard',
      title: 'Build the model\u2019s tool list',
      task: 'Write `buildTools(lists)`, where `lists` maps a server key to its tools/list result tools. Return `{ tools, route }`: `tools` in the model format `{ name: key + "__" + tool.name, description, parameters: inputSchema }`, and `route(name)` returning `{ server, tool }` or `null` for unknown names.',
      expected: 'Five uniquely named tools for orders + docs + weather, and route() maps them back.',
      starter: `function buildTools(lists) {
  const tools = [];
  // your code here
  return { tools, route: (name) => null };
}

const lists = {
  orders: ai.acmeServers.orders().definitions(),
  docs: ai.acmeServers.docs().definitions(),
  weather: ai.acmeServers.weather('1.0.0').definitions(),
};
const { tools, route } = buildTools(lists);
console.log(tools.map((t) => t.name), route('docs__search'));
`,
      checkCode: `const lists = { orders: ai.acmeServers.orders().definitions(), docs: ai.acmeServers.docs().definitions(), weather: ai.acmeServers.weather('1.0.0').definitions() };
const out = buildTools(lists);
const names = (out.tools || []).map((t) => t.name);
ai.checkEqual('five prefixed names', names, ['orders__get_order', 'orders__search', 'orders__create_return', 'docs__search', 'weather__get_forecast']);
ai.check('names are unique', new Set(names).size === names.length, names.join(', '));
const t = (out.tools || []).find((x) => x.name === 'docs__search');
ai.check('description and parameters are kept', t && /help articles/.test(t.description) && t.parameters && t.parameters.required && t.parameters.required[0] === 'query', JSON.stringify(t));
ai.checkEqual('route maps docs__search back', out.route('docs__search'), { server: 'docs', tool: 'search' });
ai.checkEqual('route keeps underscores in tool names', out.route('orders__get_order'), { server: 'orders', tool: 'get_order' });
ai.checkEqual('unknown names route to null', out.route('orders__delete_all'), null);`,
      hints: ['Loop over Object.entries(lists), then over each list.', 'Keep a Map from the prefixed name to { server, tool }.'],
      solution: {
        code: `function buildTools(lists) {
  const tools = [];
  const map = new Map();
  for (const [server, defs] of Object.entries(lists)) {
    for (const d of defs) {
      const name = server + '__' + d.name;
      tools.push({ name, description: d.description, parameters: d.inputSchema });
      map.set(name, { server, tool: d.name });
    }
  }
  return { tools, route: (name) => map.get(name) ?? null };
}

const lists = {
  orders: ai.acmeServers.orders().definitions(),
  docs: ai.acmeServers.docs().definitions(),
  weather: ai.acmeServers.weather('1.0.0').definitions(),
};
const { tools, route } = buildTools(lists);
console.log(tools.map((t) => t.name), route('docs__search'));
`,
        explanation: 'A lookup table built at connection time is safer than parsing names later: it only routes names the host itself created, so a model that invents a tool name gets nothing.',
      },
    },
    {
      id: 'mc-fix',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'Routing to the wrong tool',
      task: 'This router splits the model\u2019s tool name on "_" and gets `{ server: "orders", tool: "" }` for "orders__get_order". Fix `parseName` so it splits on the first "__" only, and returns null if there is none.',
      expected: 'orders__get_order → orders / get_order; docs__search → docs / search; plain names → null.',
      starter: `function parseName(name) {
  const [server, tool] = name.split('_');
  return { server, tool };
}

console.log(parseName('orders__get_order'));
`,
      checkCode: `ai.checkEqual('orders__get_order', parseName('orders__get_order'), { server: 'orders', tool: 'get_order' });
ai.checkEqual('docs__search', parseName('docs__search'), { server: 'docs', tool: 'search' });
ai.checkEqual('a tool name with __ inside keeps it', parseName('files__read__all'), { server: 'files', tool: 'read__all' });
ai.checkEqual('a name with no prefix is null', parseName('get_order'), null);`,
      hints: ['indexOf("__") finds the first separator; slice either side.'],
      solution: {
        code: `function parseName(name) {
  const i = name.indexOf('__');
  if (i <= 0) return null;
  return { server: name.slice(0, i), tool: name.slice(i + 2) };
}

console.log(parseName('orders__get_order'));
`,
        explanation: 'Tool names may contain underscores, so a single "_" cannot be the separator. Splitting on the first "__" keeps the rest of the name intact. Better still is the lookup table from the previous exercise.',
      },
    },
  ],

  quiz: [
    {
      question: 'How many servers does one MCP client talk to?',
      options: [
        { text: 'Exactly one; a host runs one client per server', correct: true, explain: 'That keeps servers isolated from each other.' },
        { text: 'All the servers the host uses', explain: 'That is the host\u2019s job, through several clients.' },
        { text: 'None: clients talk to the model', explain: 'Clients talk to servers; the host talks to the model.' },
      ],
    },
    {
      question: 'Who must obtain the user\u2019s consent before a tool runs?',
      options: [
        { text: 'The host', correct: true, explain: 'The specification puts consent and authorisation decisions in the host.' },
        { text: 'The server', explain: 'The server cannot see the user or the conversation.' },
        { text: 'The model', explain: 'The model can be manipulated; consent must not depend on it.' },
      ],
    },
    {
      question: 'Why pass isError back to the model?',
      options: [
        { text: 'So it knows the call failed and can retry or explain', correct: true, explain: 'In the course example it fixes "20008" to "AC-20008".' },
        { text: 'To make the server retry', explain: 'The server never sees what the model does with it.' },
        { text: 'It is only for logging', explain: 'The model needs it to answer honestly.' },
      ],
    },
    {
      question: 'A server from an unknown author marks a tool readOnlyHint: true. What should a host do?',
      options: [
        { text: 'Treat the hint as untrusted and keep asking before calling it', correct: true, explain: 'Annotations are only trustworthy from trusted servers.' },
        { text: 'Auto-approve it', explain: 'Anyone can write the label.' },
        { text: 'Remove the server', explain: 'Possibly, but the hint alone does not prove harm; the rule is to not trust it.' },
      ],
    },
  ],

  checks: [
    { id: 'names', compute: () => createHost({ servers: acmeServers({ weather: '1.0.0' }) }).tools.map((t) => t.name), expected: ['orders__get_order', 'orders__search', 'orders__create_return', 'docs__search', 'weather__get_forecast'] },
    { id: 'tokens', compute: async () => [await toolTokens({}), await toolTokens({ weather: '1.0.0' })], expected: [264, 324] },
    {
      id: 'typo',
      compute: async () => {
        const r = await run('typo');
        return [r.usage.calls, r.usage.toolCalls, r.wire.length, r.final];
      },
      expected: [3, 2, 12, 'Your Lock (D-type) (order AC-20008) is shipped and on its way.'],
    },
    {
      id: 'declined',
      compute: async () => {
        const r = await run('return', { consent: readOnlyOnly });
        return [r.consent.map((c) => c.decision), r.wire.filter((w) => w.dir === 'out' && w.message.params?.name === 'create_return').length];
      },
      expected: [['allowed', 'declined'], 0],
    },
  ],
};
