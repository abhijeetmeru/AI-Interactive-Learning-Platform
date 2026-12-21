// Lesson #48 — MCP Servers.

import { loadRealTokenizer } from '../../engine/tokenizer/real.js';
import { makeRequest, toolsForModel, parseStdio, frameStdio, resultText } from '../../engine/tools/mcp.js';
import { createOrdersServer, createDocsServer } from '../../engine/tools/acme-servers.js';

const orders = () => createOrdersServer();
const call = (name, args, id = 1) => orders().handle(makeRequest(id, 'tools/call', { name, arguments: args }));
const toolTokens = async () => (await loadRealTokenizer()).count(JSON.stringify(toolsForModel(orders().definitions())));
const integrations = (apps, services) => ({ without: apps * services, with: apps + services });

export const MCP_CHECKED = Object.freeze([
  {
    subject: 'Model Context Protocol specification: overview, architecture, base protocol and _meta, versioning, server/discover, tools, transports (stdio, Streamable HTTP), security best practices, changelog',
    version: '2026-07-28 (the version marked latest; previous version 2025-11-25)',
    date: '2026-12-21',
    source: 'https://modelcontextprotocol.io/specification/2026-07-28',
  },
  {
    subject: 'Official guides "Build an MCP server" and "Build an MCP client" (Python SDK 2.0 or later: MCPServer, Client; TypeScript: @modelcontextprotocol/server, @modelcontextprotocol/client)',
    version: 'Guides for protocol version 2026-07-28',
    date: '2026-12-21',
    source: 'https://modelcontextprotocol.io/docs/2026-07-28/develop/build-server',
  },
]);

export default {
  id: 'mcp-servers',
  topic: 48,
  title: 'MCP Servers',
  track: 'agents',
  level: 'intermediate',
  module: 10,
  minutes: 35,
  summary: 'The Model Context Protocol (MCP) is an open standard for connecting AI applications to tools and data. An MCP server is a program that offers tools (and optionally resources and prompts) through JSON-RPC 2.0 messages. Any MCP client can ask it which tools it has (tools/list) and call one (tools/call). Since the 2026-07-28 version every request is self-contained: it carries its protocol version and capabilities. Servers run locally over stdio or remotely over Streamable HTTP, and must validate every input.',
  objectives: [
    'Describe what an MCP server offers (tools, resources, prompts) and who talks to it (a client inside a host).',
    'Read and write the JSON-RPC messages for server/discover, tools/list and tools/call, including the per-request _meta.',
    'Tell a protocol error from a tool execution error (isError) and choose the right one.',
    'Choose a transport (stdio or Streamable HTTP) and avoid the mistakes that break each.',
  ],
  prerequisites: ['tool-calling', 'structured-outputs'],
  related: ['mcp-clients', 'mcp-server-trust', 'least-privilege-tools', 'agent-skills', 'agent-loop', 'authorization-for-agents', 'a2a-protocol'],
  keyTerms: [
    { term: 'MCP', definition: 'Model Context Protocol: an open protocol that standardises how AI applications connect to tools and data.' },
    { term: 'MCP server', definition: 'A program that offers tools, resources and prompts to AI applications using MCP messages.' },
    { term: 'JSON-RPC', definition: 'A small message format: a request has a method, params and an id; the response has the same id and either a result or an error.' },
    { term: 'tool definition', definition: 'What a server says about a tool: its name, a description for the model, and a JSON Schema for its arguments (inputSchema).' },
    { term: 'tool execution error', definition: 'A tools/call result with isError: true: the request was valid but the tool failed (bad value, not found, API down). The model can read it and try again.' },
    { term: 'protocol error', definition: 'A JSON-RPC error response: the request itself was wrong (unknown tool, malformed message, missing _meta). There is no result.' },
    { term: 'transport', definition: 'How messages travel: stdio (the client starts the server as a local process) or Streamable HTTP (the server is a web service).' },
  ],
  checked: MCP_CHECKED,

  sections: {
    easyExample: [
      { type: 'p', text: 'A standard "plug" that offers tools and data to any AI app, e.g. a GitHub server offering create_issue.' },
      { type: 'p', text: 'Before standard plugs, every device came with its own charger. An [[MCP server]] is the standard plug on the tool side: write the GitHub (or Acme orders) integration once, and every AI app that speaks [[MCP]] can use it.' },
    ],
    whatIsIt: [
      {
        type: 'flow',
        steps: [
          { label: 'Host', detail: 'the AI app: chat, IDE, agent' },
          { label: 'MCP client', detail: 'one per server, inside the host' },
          { label: 'MCP server', detail: 'acme-orders' },
          { label: 'The real system', detail: 'Acme\u2019s order database' },
        ],
      },
      { type: 'p', text: 'An [[MCP server]] can offer three kinds of things: **tools** (functions the model may call, such as `get_order`), **resources** (data the user or model can read, such as a file) and **prompts** (ready-made message templates the user picks). This lesson is about tools, the part agents use most. The next lesson covers the client side.' },
      { type: 'p', text: 'Messages are [[JSON-RPC]] 2.0. The course\u2019s example server, `acme-orders`, offers three tools: `get_order`, `search` and `create_return`. It runs in your browser as an in-memory implementation of the protocol that follows the 2026-07-28 specification for the parts used here.' },
      { type: 'label', kind: 'simulated' },
      { type: 'p', text: 'The orders are invented. The messages, the checks and the errors are produced by real code; only the transport is in memory instead of a process or a network.' },
    ],
    whyNeeded: [
      {
        type: 'list',
        items: [
          '**Write an integration once.** Without a standard, every AI app writes its own connector for every service. With one, each app needs one client implementation and each service one server.',
          '**Discovery.** A client can ask any server what it offers (tools/list) instead of hard-coding it.',
          '**Clear boundaries.** The server runs the tool; the host decides what the model sees and what needs the user\u2019s consent; the server never sees the whole conversation.',
          '**Local and remote with the same messages.** A server on your laptop (stdio) and one on the internet (HTTP) speak the same protocol.',
        ],
      },
      {
        type: 'worked',
        title: 'Integrations to build: 3 AI apps × 5 services',
        checkId: 'integrations',
        steps: [
          { text: 'Without a shared protocol, each app needs its own connector for each service', value: '3 × 5 = 15' },
          { text: 'With MCP: one client implementation per app plus one server per service', value: '3 + 5 = 8' },
        ],
        result: '8 pieces instead of 15, and the gap grows with every app or service added.',
      },
    ],
    predict: [
      {
        type: 'predict',
        question: 'A client calls `get_order` with `{"order_id": "20003"}`, but the tool\u2019s schema requires IDs like "AC-20003". What does the server send back?',
        checkId: 'bad-args',
        options: [
          { text: 'A normal result with isError: true and a message explaining the format', correct: true, explain: 'Bad argument values are tool execution errors: the model can read the message and retry with "AC-20003".' },
          { text: 'A JSON-RPC error, with no result', explain: 'That is for requests that are themselves wrong, such as an unknown tool.' },
          { text: 'Nothing: the server ignores the request', explain: 'Every request gets a response with the same id.' },
        ],
      },
    ],
    underTheHood: [
      { type: 'p', text: '**1. Every request is self-contained.** In the 2026-07-28 version there is no opening handshake: each request carries the protocol version and the client\u2019s capabilities in `params._meta`. (Earlier versions started with an `initialize` exchange; SDKs handle both.)' },
      {
        type: 'code',
        lang: 'json',
        caption: 'A tools/call request (shape from the specification; values from the course example).',
        code: `{
  "jsonrpc": "2.0",
  "id": 3,
  "method": "tools/call",
  "params": {
    "name": "get_order",
    "arguments": { "order_id": "AC-20003" },
    "_meta": {
      "io.modelcontextprotocol/protocolVersion": "2026-07-28",
      "io.modelcontextprotocol/clientInfo": { "name": "acme-desk", "version": "1.0.0" },
      "io.modelcontextprotocol/clientCapabilities": {}
    }
  }
}`,
        notes: [
          { line: 3, text: 'The response carries the same id, so many requests can be in flight at once.' },
          { line: 8, text: 'Required on every request: the protocol version and the client capabilities. clientInfo is recommended.' },
        ],
      },
      { type: 'p', text: 'A request missing a required `_meta` field is rejected with error `-32602`. A version the server does not support gets `-32022` (UnsupportedProtocolVersion) with the versions it does support.' },
      { type: 'p', text: '**2. `server/discover`** (servers must implement it): the server answers with its supported versions, capabilities (for example `tools`), its name and version, optional `instructions` for the model, and how long the answer may be cached (`ttlMs`). Calling it is optional for clients.' },
      { type: 'p', text: '**3. `tools/list`** returns the [[tool definition]]s:' },
      {
        type: 'table',
        caption: 'Tool definition fields (MCP specification 2026-07-28).',
        head: ['Field', 'Required', 'What it is for'],
        rows: [
          ['name', 'yes', 'unique within the server; 1–128 characters of A–Z, a–z, 0–9, _ - . recommended'],
          ['description', 'yes', 'tells the model what the tool does and when to use it'],
          ['inputSchema', 'yes', 'JSON Schema for the arguments (2020-12 by default); must not be null'],
          ['title', 'no', 'a display name for people'],
          ['outputSchema', 'no', 'JSON Schema for structuredContent in the result'],
          ['annotations', 'no', 'hints such as readOnlyHint or destructiveHint; untrusted unless the server is trusted'],
          ['icons', 'no', 'images for the user interface'],
        ],
      },
      { type: 'p', text: '**4. `tools/call`** runs a tool. The result holds `content` (a list of blocks, usually text), optionally `structuredContent` (a JSON value), and `isError`. There are two ways to fail, and the difference matters:' },
      {
        type: 'table',
        caption: 'Two kinds of failure (from the course server).',
        head: ['What went wrong', 'Kind', 'What comes back'],
        rows: [
          ['order_id "20003" breaks the schema', 'tool execution error', 'result, isError: true, "Invalid arguments: … does not match pattern ^AC-\\d{5}$"'],
          ['order AC-99999 does not exist', 'tool execution error', 'result, isError: true, "No order with ID AC-99999."'],
          ['tool "delete_everything" does not exist', 'protocol error', 'error -32602 "Unknown tool: delete_everything"'],
          ['no _meta in the request', 'protocol error', 'error -32602 "Missing required _meta field …"'],
          ['method "resources/list" not offered', 'protocol error', 'error -32601 "Method not found"'],
        ],
      },
      { type: 'p', text: 'A [[tool execution error]] is information for the model, so it can correct itself ("the ID must start with AC-"). A [[protocol error]] means the client sent something wrong; models are much less likely to recover from it. The specification asks clients to pass tool execution errors to the model.' },
      { type: 'p', text: '**5. Transports.** With **stdio**, the client starts the server as a subprocess and sends one JSON message per line on its stdin; replies come on stdout. The server must never print anything else to stdout (a stray `print()` or `console.log()` breaks the stream; log to stderr). With **Streamable HTTP**, the server is a web service with one endpoint that accepts POST; each message is its own request, with headers mirroring the method and tool name. HTTP servers must check the `Origin` header (to stop DNS-rebinding attacks from web pages), should bind to 127.0.0.1 when running locally, and should require authentication.' },
      { type: 'p', text: '**6. Server-side duties.** The specification says servers must validate all tool inputs, apply access control, rate-limit calls and sanitise outputs. Because there are no sessions, a server that needs state (a shopping basket, a browser tab) returns an explicit handle the model passes back, and checks on every call that the handle belongs to the caller.' },
      {
        type: 'callout',
        kind: 'reality',
        title: 'In reality',
        text: 'Real servers are written with an official SDK (Python, TypeScript, Java, Kotlin, C#, Go, Ruby, Rust and others), which builds the schemas from your function signatures and handles versions and transports. This lesson leaves out resources, prompts, elicitation (the server asking the user for input during a call), subscriptions, pagination, cancellation, authorization with OAuth for HTTP servers, and the optional extensions (such as Tasks for long-running work). The protocol changes: check the version your client and SDK support.',
      },
    ],
    visual: [
      { type: 'p', text: 'Step through eight requests to a server, from discovery to a notification. Watch which ones come back as results, as tool errors, or as protocol errors.' },
      { type: 'viz', id: 'mcp-wire' },
    ],
    code: [
      { type: 'p', text: 'The playground has a small MCP implementation (`ai.mcp`) and the course servers (`ai.acmeServers`). `ai.mcp.makeRequest(id, method, params)` adds the `_meta`; `server.handle(request)` returns the response.' },
      {
        type: 'playground',
        examples: [
          {
            id: 'ms-build',
            title: 'Write a server and call it',
            description: 'One tool, then a good call, a bad call and an unknown tool.',
            code: `const server = ai.mcp.createServer({
  name: 'bike-sizer', version: '0.1.0',
  tools: [{
    name: 'frame_size',
    description: 'Recommend an Acme frame size from the rider\\'s height in cm.',
    inputSchema: { type: 'object', properties: { height_cm: { type: 'number', minimum: 120, maximum: 220 } }, required: ['height_cm'] },
    handler: ({ height_cm }) => ({ size: height_cm < 165 ? 'S' : height_cm < 180 ? 'M' : 'L' }),
  }],
});

const ask = (id, params) => server.handle(ai.mcp.makeRequest(id, 'tools/call', params));
console.log(ask(1, { name: 'frame_size', arguments: { height_cm: 172 } }).result);
console.log(ask(2, { name: 'frame_size', arguments: { height_cm: 300 } }).result);
console.log(ask(3, { name: 'wheel_size', arguments: {} }).error);
`,
          },
          {
            id: 'ms-wire',
            title: 'What the model pays for',
            description: 'The tool definitions are sent to the model with every request. Count their tokens.',
            code: `const orders = ai.acmeServers.orders();
const list = orders.handle(ai.mcp.makeRequest(1, 'tools/list')).result.tools;
const forModel = ai.mcp.toolsForModel(list);
console.log(list.map((t) => t.name).join(', '));
console.log('tokens in every request:', ai.countTokens(JSON.stringify(forModel)));
console.log('one stdio line:', ai.mcp.frameStdio(ai.mcp.makeRequest(2, 'tools/call', { name: 'get_order', arguments: { order_id: 'AC-20003' } })));
`,
          },
        ],
      },
      { type: 'p', text: 'The official SDKs do the same with much less code. These are taken from the "Build an MCP server" guide (shortened: the National Weather Service helper is left out). They need a real machine, so they are read-only here.' },
      {
        type: 'code',
        lang: 'python',
        readOnly: 'Python — read-only, run locally (uv add "mcp[cli]"; MCP Python SDK 2.0 or later)',
        code: `from mcp.server import MCPServer
from mcp.server.mcpserver.exceptions import ToolError

mcp = MCPServer("weather")

@mcp.tool()
async def get_alerts(state: str) -> str:
    """Get weather alerts for a US state.

    Args:
        state: Two-letter US state code (e.g. CA, NY)
    """
    url = f"{NWS_API_BASE}/alerts/active/area/{state.upper()}"
    data = await make_nws_request(url)

    if not data or "features" not in data:
        raise ToolError("Unable to fetch alerts.")
    ...

if __name__ == "__main__":
    mcp.run(transport="stdio")`,
        notes: [
          { line: 6, text: 'The decorator builds the tool definition: the name from the function, the inputSchema from the type hints, the description from the docstring.' },
          { line: 17, text: 'Raising ToolError becomes a tool execution error the model can read.' },
          { line: 21, text: 'stdio: never print() to stdout in this server; it would corrupt the messages.' },
        ],
      },
      {
        type: 'code',
        lang: 'ts',
        readOnly: 'TypeScript — read-only, run locally (npm install @modelcontextprotocol/server zod)',
        code: `import { McpServer } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { z } from "zod";

function createServer() {
  const server = new McpServer({ name: "weather", version: "1.0.0" });
  server.registerTool(
    "get_alerts",
    {
      description: "Get weather alerts for a state",
      inputSchema: z.object({
        state: z.string().length(2).describe("Two-letter state code (e.g. CA, NY)"),
      }),
    },
    async ({ state }) => {
      // … fetch alerts …
      return { content: [{ type: "text", text: alertsText }] };
    },
  );
  return server;
}

serveStdio(createServer, {
  onerror: (error) => console.error("Weather MCP Server error:", error),
});`,
        notes: [
          { line: 11, text: 'A zod schema becomes the tool\u2019s inputSchema.' },
          { line: 23, text: 'serveStdio answers both 2026-07-28 clients and older clients that start with initialize. Logs go to stderr (console.error).' },
        ],
      },
    ],
    tradeoffs: [
      {
        type: 'table',
        head: ['Approach', 'Good for', 'Cost'],
        rows: [
          ['Tools written into your own agent', 'One app, a few tools, full control', 'Every other app must rebuild them'],
          ['A local MCP server (stdio)', 'Tools that need the user\u2019s machine: files, a local database, a CLI', 'Runs with the user\u2019s permissions; must be installed and trusted'],
          ['A remote MCP server (Streamable HTTP)', 'Shared services: a company API, a SaaS product', 'Needs authentication, rate limits and an Origin check'],
          ['A plain REST API', 'Programs that already know the API', 'No discovery or descriptions written for a model'],
        ],
      },
      { type: 'p', text: 'Each tool definition costs tokens in every request: the three acme-orders tools take 206 tokens. Offer a few focused tools with precise descriptions rather than dozens of overlapping ones; models choose better from short, distinct lists.' },
    ],
    mistakes: [
      {
        type: 'list',
        items: [
          '**Printing to stdout in a stdio server.** One debug line breaks the message stream. Log to stderr.',
          '**Reporting a bad argument as a protocol error.** The model cannot learn from it. Use isError with a message that says how to fix the call.',
          '**Vague descriptions.** "Gets data" gives the model nothing to choose by. Say what it does, what it returns and when to use it.',
          '**Trusting arguments because the model wrote them.** The model can be manipulated; validate every input on the server.',
          '**An HTTP server on 0.0.0.0 with no Origin check or authentication.** Any web page or machine on the network can call it.',
          '**Treating a state handle as proof of identity.** Check on every call that the handle belongs to the caller.',
        ],
      },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      {
        type: 'list',
        items: [
          'An MCP server offers tools (and resources and prompts) to any MCP client through JSON-RPC 2.0.',
          'Since 2026-07-28 every request carries its protocol version and capabilities in _meta; server/discover tells clients what a server supports.',
          'tools/list returns names, descriptions and JSON Schemas; tools/call returns content, optional structuredContent and isError.',
          'Bad values are tool execution errors the model can fix; malformed requests are protocol errors.',
          'stdio for local tools (never write to stdout), Streamable HTTP for remote ones (Origin check, authentication).',
        ],
      },
    ],
  },

  exercises: [
    {
      id: 'ms-unknown',
      type: 'predict',
      difficulty: 'easy',
      title: 'A tool that is not there',
      task: 'A client calls `tools/call` with `name: "cancel_order"` on acme-orders, which has no such tool. What comes back?',
      expected: 'The kind of response.',
      verify: () => (call('cancel_order', {}).error?.code === -32602 ? 'A JSON-RPC error -32602, "Unknown tool: cancel_order"' : 'A result with isError: true'),
      options: [
        { text: 'A JSON-RPC error -32602, "Unknown tool: cancel_order"', correct: true, why: 'The request names something that does not exist: a protocol error.' },
        { text: 'A result with isError: true', why: 'That is for a valid request whose tool failed.' },
        { text: 'An empty result', why: 'The client must learn that the tool does not exist.' },
      ],
      hints: ['Is the request itself wrong, or did a real tool fail?'],
      solution: { explanation: 'An unknown tool is a **protocol error** (`-32602`). The host should not offer the model tools the server does not list, so this usually means a bug in the client.' },
    },
    {
      id: 'ms-integrations',
      type: 'calculate',
      difficulty: 'easy',
      title: 'Fewer integrations',
      task: 'A company has 4 AI apps and wants each to use 6 services. How many fewer pieces must be built with MCP (one client per app plus one server per service) than with a connector for every app–service pair?',
      expected: 'A whole number.',
      answer: 14,
      tolerance: 0,
      verify: () => integrations(4, 6).without - integrations(4, 6).with,
      hints: ['Pairs: 4 × 6. With MCP: 4 + 6.'],
      solution: { explanation: '24 − 10 = **14**. The saving grows with every app and every service, which is why a shared protocol pays off.' },
    },
    {
      id: 'ms-tokens',
      type: 'calculate',
      difficulty: 'medium',
      title: 'Tools cost tokens',
      task: 'Convert the acme-orders tool list to the model\u2019s tool format (`ai.mcp.toolsForModel`) and count its tokens with `ai.countTokens(JSON.stringify(...))`. How many tokens do the three tools add to every request?',
      expected: 'A whole number of tokens (o200k tokenizer).',
      answer: 206,
      tolerance: 0,
      verify: toolTokens,
      hints: ['Get the list with tools/list, convert it, then count.'],
      solution: { explanation: '**206 tokens**, sent with every model call in a conversation. Connect ten servers with ten tools each and the tool list alone can cost thousands of tokens per request.' },
    },
    {
      id: 'ms-stdout',
      type: 'predict',
      difficulty: 'medium',
      title: 'One debug line',
      task: 'A stdio server prints "Server started" with `console.log` before its first response. The client reads stdout line by line. What does it see?',
      expected: 'What happens to the stream.',
      verify: () => {
        const line = frameStdio({ jsonrpc: '2.0', id: 1, result: { resultType: 'complete', tools: [] } });
        const parsed = parseStdio(`Server started\n${line}`);
        return parsed[0].ok === false && parsed[1].ok ? 'A line that is not a JSON-RPC message, which it must treat as an error' : 'Only the response';
      },
      options: [
        { text: 'A line that is not a JSON-RPC message, which it must treat as an error', correct: true, why: 'stdout is the message channel: the specification forbids writing anything else to it.' },
        { text: 'Only the response: clients skip text automatically', why: 'Clients expect every line to be a message; many fail on the first bad one.' },
        { text: 'The text appears in the client\u2019s log', why: 'That is what stderr is for.' },
      ],
      hints: ['What is the only thing allowed on a stdio server\u2019s stdout?'],
      solution: { explanation: 'The client receives **a line that is not a message**. Use `console.error` (or `logging` in Python), which writes to stderr.' },
    },
    {
      id: 'ms-design-error',
      type: 'design',
      difficulty: 'medium',
      title: 'Which error?',
      task: '`create_return` is called for order AC-20003, which has been shipped but not delivered. How should the server report it?',
      expected: 'The kind of failure.',
      verify: () => {
        const r = call('create_return', { order_id: 'AC-20003', reason: 'changed my mind' });
        return r.result?.isError && /only delivered orders/.test(resultText(r.result)) ? 'A tool execution error: isError true, "Order AC-20003 is shipped; only delivered orders can be returned."' : 'A protocol error';
      },
      options: [
        { text: 'A tool execution error: isError true, "Order AC-20003 is shipped; only delivered orders can be returned."', correct: true, why: 'The request was valid; the business rule failed, and the model can explain it.' },
        { text: 'A protocol error -32602', why: 'The request is well formed; only the order\u2019s state is wrong.' },
        { text: 'A success with no content', why: 'The model would tell the customer the return was started.' },
      ],
      hints: ['Can the model do something useful with the message?'],
      solution: { explanation: 'Business rules are **tool execution errors**. The agent can tell the customer to wait for delivery, which a protocol error would never let it do.' },
    },
    {
      id: 'ms-build',
      type: 'build',
      difficulty: 'hard',
      title: 'A track_shipment tool',
      task: 'Create a server named "acme-shipping" with one tool, `track_shipment`. Its argument `tracking` must match the pattern `^TRK-\\d{5}$`. For "TRK-88213" return `{ carrier: "Deccan Express", eta: "2026-12-23" }`; for any other valid number throw an Error "No shipment with tracking number …".',
      expected: 'A valid call returns structuredContent; a bad format and an unknown number come back as isError results; the tool appears in tools/list.',
      starter: `const shipping = ai.mcp.createServer({
  name: 'acme-shipping', version: '1.0.0',
  tools: [], // your tool here
});

const ask = (id, args) => shipping.handle(ai.mcp.makeRequest(id, 'tools/call', { name: 'track_shipment', arguments: args }));
console.log(ask(1, { tracking: 'TRK-88213' }));
`,
      checkCode: `const list = shipping.handle(ai.mcp.makeRequest(10, 'tools/list')).result?.tools ?? [];
ai.check('track_shipment is listed', list.some((t) => t.name === 'track_shipment'), 'tools/list has: ' + list.map((t) => t.name).join(', '));
const t = list.find((x) => x.name === 'track_shipment');
ai.check('it has a description', Boolean(t && t.description && t.description.length > 10), 'Write a description the model can choose by.');
const call = (id, args) => shipping.handle(ai.mcp.makeRequest(id, 'tools/call', { name: 'track_shipment', arguments: args }));
const ok = call(11, { tracking: 'TRK-88213' });
ai.checkEqual('TRK-88213 gives the carrier and ETA', ok.result && ok.result.structuredContent, { carrier: 'Deccan Express', eta: '2026-12-23' });
ai.checkEqual('it is not an error', ok.result && ok.result.isError, false);
const bad = call(12, { tracking: '88213' });
ai.check('a bad format is a tool execution error', bad.result && bad.result.isError === true && /pattern/.test(ai.mcp.resultText(bad.result)), JSON.stringify(bad));
const unknown = call(13, { tracking: 'TRK-00000' });
ai.check('an unknown number is a tool execution error', unknown.result && unknown.result.isError === true && /No shipment/.test(ai.mcp.resultText(unknown.result)), JSON.stringify(unknown));`,
      hints: ['A tool is `{ name, description, inputSchema, handler }`.', 'Put `pattern: "^TRK-\\\\d{5}$"` on the tracking property and list it in `required`.'],
      solution: {
        code: `const shipping = ai.mcp.createServer({
  name: 'acme-shipping', version: '1.0.0',
  tools: [{
    name: 'track_shipment',
    description: 'Track an Acme shipment by its tracking number (TRK- and 5 digits). Returns the carrier and the expected delivery date.',
    inputSchema: { type: 'object', properties: { tracking: { type: 'string', pattern: '^TRK-\\\\d{5}$' } }, required: ['tracking'], additionalProperties: false },
    annotations: { readOnlyHint: true },
    handler: ({ tracking }) => {
      if (tracking === 'TRK-88213') return { carrier: 'Deccan Express', eta: '2026-12-23' };
      throw new Error('No shipment with tracking number ' + tracking);
    },
  }],
});

const ask = (id, args) => shipping.handle(ai.mcp.makeRequest(id, 'tools/call', { name: 'track_shipment', arguments: args }));
console.log(ask(1, { tracking: 'TRK-88213' }));
`,
        explanation: 'The schema stops malformed numbers before your code runs, and a thrown error becomes a readable isError result. A precise description and `readOnlyHint` help a host decide how to present the tool (a host still treats annotations as hints from a server it may not trust).',
      },
    },
    {
      id: 'ms-fix',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'The error the model never sees',
      task: 'This hand-written `tools/call` handler answers "order not found" with a JSON-RPC error, so the host never passes the message to the model. Change it so a missing order returns a result with `isError: true`, while an unknown tool name stays a protocol error.',
      expected: 'Missing order → result.isError true with the message; unknown tool → error -32602; found order → result.isError false.',
      starter: `const ORDERS = { 'AC-20003': { item: 'Pannier bags', status: 'shipped' } };

function handleCall(id, params) {
  if (params.name !== 'get_order') return { jsonrpc: '2.0', id, error: { code: -32602, message: 'Unknown tool: ' + params.name } };
  const order = ORDERS[params.arguments.order_id];
  if (!order) return { jsonrpc: '2.0', id, error: { code: -32602, message: 'No order ' + params.arguments.order_id } };
  return { jsonrpc: '2.0', id, result: { resultType: 'complete', content: [{ type: 'text', text: JSON.stringify(order) }], isError: false } };
}

console.log(handleCall(1, { name: 'get_order', arguments: { order_id: 'AC-99999' } }));
`,
      checkCode: `const missing = handleCall(1, { name: 'get_order', arguments: { order_id: 'AC-99999' } });
ai.check('a missing order is a result, not an error', Boolean(missing.result) && !missing.error, JSON.stringify(missing));
ai.checkEqual('with isError: true', missing.result && missing.result.isError, true);
ai.check('and a message the model can read', /AC-99999/.test(JSON.stringify(missing.result && missing.result.content)), JSON.stringify(missing.result));
const unknown = handleCall(2, { name: 'cancel_order', arguments: {} });
ai.checkEqual('an unknown tool is still a protocol error', unknown.error && unknown.error.code, -32602);
const found = handleCall(3, { name: 'get_order', arguments: { order_id: 'AC-20003' } });
ai.checkEqual('a found order is a normal result', found.result && found.result.isError, false);
ai.checkEqual('the response id matches the request', [missing.id, unknown.id, found.id], [1, 2, 3]);`,
      hints: ['Keep the shape of the success response; change only the not-found branch.'],
      solution: {
        code: `const ORDERS = { 'AC-20003': { item: 'Pannier bags', status: 'shipped' } };

function handleCall(id, params) {
  if (params.name !== 'get_order') return { jsonrpc: '2.0', id, error: { code: -32602, message: 'Unknown tool: ' + params.name } };
  const order = ORDERS[params.arguments.order_id];
  if (!order) return { jsonrpc: '2.0', id, result: { resultType: 'complete', content: [{ type: 'text', text: 'No order with ID ' + params.arguments.order_id + '. Check the number with the customer.' }], isError: true } };
  return { jsonrpc: '2.0', id, result: { resultType: 'complete', content: [{ type: 'text', text: JSON.stringify(order) }], isError: false } };
}

console.log(handleCall(1, { name: 'get_order', arguments: { order_id: 'AC-99999' } }));
`,
        explanation: 'A missing order is an ordinary outcome of a valid call. As an isError result it reaches the model, which can ask the customer to check the number; as a protocol error it would usually stop at the client.',
      },
    },
  ],

  quiz: [
    {
      question: 'In MCP version 2026-07-28, how does a server know which protocol version a request uses?',
      options: [
        { text: 'Every request carries it in params._meta', correct: true, explain: 'There is no handshake; each request is self-contained.' },
        { text: 'From the initialize handshake at the start of the connection', explain: 'That was how earlier versions worked; 2026-07-28 removed it.' },
        { text: 'From the tool name', explain: 'Tool names say nothing about the protocol version.' },
      ],
    },
    {
      question: 'Which of these does tools/list return for each tool?',
      options: [
        { text: 'Its name, a description and a JSON Schema for its arguments', correct: true, explain: 'Plus optional title, outputSchema, annotations and icons.' },
        { text: 'Its source code', explain: 'The client never sees how a tool is implemented.' },
        { text: 'The results of calling it', explain: 'That is tools/call.' },
      ],
    },
    {
      question: 'A tool\u2019s argument fails validation (a date in the wrong format). What should the server return?',
      options: [
        { text: 'A result with isError: true and a message saying what format is expected', correct: true, explain: 'The model can read it and retry correctly.' },
        { text: 'A JSON-RPC protocol error', explain: 'Reserved for malformed requests and unknown tools; models rarely recover from it.' },
        { text: 'A success with an empty result', explain: 'The model would believe the call worked.' },
      ],
    },
    {
      question: 'What must a local stdio server never do?',
      options: [
        { text: 'Write anything to stdout that is not an MCP message', correct: true, explain: 'stdout is the message channel; logs go to stderr.' },
        { text: 'Write logs to stderr', explain: 'That is exactly where logs belong.' },
        { text: 'Run as a subprocess', explain: 'That is how stdio servers run.' },
      ],
    },
  ],

  checks: [
    { id: 'integrations', compute: () => [integrations(3, 5).without, integrations(3, 5).with], expected: [15, 8] },
    { id: 'bad-args', compute: () => { const r = call('get_order', { order_id: '20003' }); return [Boolean(r.error), r.result.isError, /does not match pattern \^AC-\\d\{5\}\$/.test(resultText(r.result))]; }, expected: [false, true, true] },
    {
      id: 'errors-table',
      compute: () => {
        const s = orders();
        const missing = call('get_order', { order_id: 'AC-99999' });
        return [resultText(missing.result), call('delete_everything', {}).error.code, call('delete_everything', {}).error.message, s.handle({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }).error.code, s.handle(makeRequest(2, 'resources/list')).error.code, s.handle(makeRequest(3, 'tools/list', {}, { protocolVersion: '2025-11-25' })).error.code];
      },
      expected: ['No order with ID AC-99999.', -32602, 'Unknown tool: delete_everything', -32602, -32601, -32022],
    },
    { id: 'tools', compute: () => orders().definitions().map((t) => t.name), expected: ['get_order', 'search', 'create_return'] },
    { id: 'tokens', compute: toolTokens, expected: 206 },
    { id: 'discover', compute: () => { const d = createDocsServer().handle(makeRequest(1, 'server/discover')).result; return [d.supportedVersions, Object.keys(d.capabilities), d._meta['io.modelcontextprotocol/serverInfo'].name]; }, expected: [['2026-07-28'], ['tools'], 'acme-docs'] },
  ],
};
