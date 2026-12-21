// Lesson #70 — A2A Protocol.

import { runReschedule, probeOtherClient, selectInterface, findSkills, validateAgentCard, createA2AServer, createA2AClient, A2A_ERRORS, AGENT_CARD_PATH, TERMINAL_STATES, INTERRUPTED_STATES } from '../../engine/multiagent/a2a.js';
import { COURIER_CARD } from '../../data/multiagent/courier.js';

export default {
  id: 'a2a-protocol',
  topic: 70,
  title: 'A2A Protocol',
  track: 'agents',
  level: 'advanced',
  module: 13,
  minutes: 35,
  summary: 'A2A (Agent2Agent) is an open protocol for agents built by different teams or companies to discover each other and hand each other tasks without sharing their internals. An agent publishes an Agent Card at a well-known URL; clients send Messages made of Parts; long work is tracked as a Task with a lifecycle (working, input-required, completed…) and results come back as Artifacts. Where MCP connects an agent to tools, A2A connects agents to agents.',
  objectives: [
    'Read an Agent Card: interfaces, skills, capabilities and security schemes.',
    'Follow a task through its states, including input-required and a follow-up with the same taskId.',
    'Send correct JSON-RPC requests with the A2A-Version and Authorization headers, and read A2A errors.',
    'Decide when to use A2A and when MCP, and what security the protocol does and does not give you.',
  ],
  prerequisites: ['mcp-clients', 'multi-agent-handoffs'],
  related: ['mcp-servers', 'orchestrator-worker', 'authorization-for-agents', 'human-approval-actions', 'audit-logging', 'openai-agents-sdk'],
  keyTerms: [
    { term: 'A2A', definition: 'The Agent2Agent protocol: an open standard for independent agents to discover each other, exchange messages and manage shared tasks.' },
    { term: 'Agent Card', definition: 'A JSON document an A2A server publishes (by default at /.well-known/agent-card.json) describing its name, skills, endpoints, capabilities and how to authenticate.' },
    { term: 'task', definition: 'A2A\u2019s unit of work: it has an id, a context id, a status with a state (such as TASK_STATE_WORKING) and, when done, artifacts.' },
    { term: 'part', definition: 'One piece of content in a message or artifact: exactly one of text, raw bytes, a url or structured data.' },
    { term: 'artifact', definition: 'An output produced by a task, made of parts, such as a confirmation as JSON data.' },
    { term: 'opaque agent', definition: 'An agent that collaborates without revealing its prompts, plans, memory or tools; others see only its card, messages and artifacts.' },
  ],
  checked: [
    { subject: 'A2A Protocol Specification: core concepts, operations, Task/Message/Part/Artifact, Agent Card and discovery, JSON-RPC binding, error codes, versioning, authentication and in-task authorization', version: '1.0.0 (marked "Latest Released Version")', date: '2026-12-21', source: 'https://a2a-protocol.org/latest/specification/ (read from docs/specification.md, github.com/a2aproject/A2A, main branch; the site served a stored copy)' },
    { subject: 'A2A protocol definition: required fields of AgentCard, AgentSkill, AgentInterface, Task, Message, Part, SendMessageConfiguration', version: 'specification/a2a.proto at tag v1.0.0', date: '2026-12-21', source: 'https://github.com/a2aproject/A2A/blob/v1.0.0/specification/a2a.proto' },
    { subject: 'A2A and MCP: detailed comparison', version: 'docs, main branch', date: '2026-12-21', source: 'https://github.com/a2aproject/A2A/blob/main/docs/topics/a2a-and-mcp.md' },
    { subject: 'A2A Python SDK hello-world sample (AgentSkill, AgentCard, AgentInterface, create_client, send_message)', version: 'a2a-sdk 1.4.1 (PyPI); a2a-samples main branch', date: '2026-12-21', source: 'https://github.com/a2aproject/a2a-samples/tree/main/samples/python/agents/helloworld' },
    { subject: 'A2A JavaScript SDK client (ClientFactory, createFromUrl, sendMessageStream, Message parts)', version: '@a2a-js/sdk 1.3.0 (npm)', date: '2026-12-21', source: 'https://github.com/a2aproject/a2a-js (README, src/client/factory.ts, src/samples/cli.ts)' },
  ],

  sections: {
    easyExample: [
      { type: 'p', text: 'A standard way for agents built by different companies to discover each other and hand tasks to each other.' },
      { type: 'p', text: 'Shipping companies do not share software, but any of them can accept a parcel with a standard label: who it is from, where it goes, a tracking number. [[A2A]] is a standard "label" for work passed between agents: Acme\u2019s support agent can ask a courier\u2019s agent to reschedule a delivery without knowing how that agent is built.' },
    ],
    whatIsIt: [
      {
        type: 'flow',
        steps: [
          { label: 'Discover', detail: 'GET /.well-known/agent-card.json' },
          { label: 'Choose', detail: 'interface + skill from the card' },
          { label: 'SendMessage', detail: 'parts: text, data, files' },
          { label: 'Task', detail: 'working → input-required → completed' },
          { label: 'Artifacts', detail: 'the results, as parts' },
        ],
      },
      { type: 'p', text: 'An A2A server (the "remote agent") publishes an [[Agent Card]]. A client, which can itself be an agent, reads the card, picks an endpoint and a skill, and sends a message. The server either answers directly with a message or creates a [[task]]; long or multi-step work is a task with a lifecycle. Each message and each [[artifact]] is a list of [[part]]s.' },
      { type: 'p', text: 'The course example: Acme\u2019s support agent asks **SwiftShip**, an invented delivery partner, to reschedule the delivery of parcel SS-448812. SwiftShip runs its own agent; Acme sees only its card and its answers. It is an [[opaque agent]].' },
      { type: 'label', kind: 'simulated' },
      { type: 'p', text: 'SwiftShip, its card, parcels and slots are invented, and its agent\u2019s behaviour is scripted. The requests and responses follow the A2A 1.0 JSON-RPC binding (checked 2026-12-21); only the parts the lesson uses are implemented (no streaming, push notifications, gRPC or REST).' },
    ],
    whyNeeded: [
      {
        type: 'list',
        items: [
          '**Agents from different teams and vendors.** Without a shared protocol, every pair of agents needs custom integration code.',
          '**Opaque collaboration.** A partner will not hand you its prompts, tools or data; A2A only needs a card and messages.',
          '**Long-running work.** A delivery change, a refund approval or a research job can take minutes or days; tasks can be polled, streamed or pushed and continued later.',
          '**Not the same job as MCP.** [MCP](#/lesson/mcp-servers) gives *one* agent tools and data ("vertical"); A2A connects separate agents as peers ("horizontal"). A real system often uses both.',
        ],
      },
    ],
    predict: [
      {
        type: 'predict',
        question: 'Acme\u2019s agent asks SwiftShip to reschedule parcel SS-448812 but gives no date. The task comes back in TASK_STATE_INPUT_REQUIRED, asking "Which date would suit the customer?". Acme then sends "27 December, please." without a taskId or contextId. What happens?',
        checkId: 'followups',
        options: [
          { text: 'SwiftShip starts a new task in a new context and asks which parcel', correct: true, explain: 'Without the ids the message is a brand-new request, and "27 December" names no parcel.' },
          { text: 'The original task completes', explain: 'Only a message with that taskId continues that task.' },
          { text: 'An error: the message is invalid', explain: 'The message is valid; it is just not connected to anything.' },
        ],
      },
    ],
    underTheHood: [
      { type: 'p', text: '**1. Discovery: the Agent Card.** The client fetches `https://agents.swiftship.example/.well-known/agent-card.json` (the well-known URI in the specification; registries and direct configuration are the other ways). Abridged:' },
      {
        type: 'code',
        lang: 'json',
        code: `{
  "name": "SwiftShip Delivery Agent",
  "description": "Tracks parcels sent with SwiftShip and reschedules deliveries…",
  "supportedInterfaces": [
    { "url": "agents.swiftship.example:443", "protocolBinding": "GRPC", "protocolVersion": "1.0" },
    { "url": "https://agents.swiftship.example/a2a/v1", "protocolBinding": "JSONRPC", "protocolVersion": "1.0" }
  ],
  "version": "2.3.0",
  "capabilities": { "streaming": false, "pushNotifications": false },
  "securitySchemes": { "bearer": { "httpAuthSecurityScheme": { "scheme": "Bearer", "bearerFormat": "JWT" } } },
  "defaultInputModes": ["text/plain", "application/json"],
  "defaultOutputModes": ["text/plain", "application/json"],
  "skills": [
    { "id": "reschedule-delivery", "name": "Reschedule a delivery",
      "description": "Move a delivery to another free slot…", "tags": ["delivery", "reschedule", "date"] }
  ]
}`,
        notes: [
          { line: 4, text: 'Ordered by preference. A client takes the first interface it supports: this one only speaks JSON-RPC, so it skips gRPC.' },
          { line: 10, text: 'How to authenticate. Credentials are obtained out of band and sent with every request.' },
          { line: 13, text: 'Required fields in 1.0: name, description, supportedInterfaces, version, capabilities, defaultInputModes, defaultOutputModes, skills. JSON field names are camelCase.' },
        ],
      },
      { type: 'p', text: '**2. Sending a message.** JSON-RPC 2.0 over HTTPS, PascalCase method names (`SendMessage`, `GetTask`, `ListTasks`, `CancelTask`, …), and two headers: `A2A-Version: 1.0` and `Authorization: Bearer …`. The message has a `messageId`, a `role` (`ROLE_USER` from client to server, `ROLE_AGENT` back) and parts; a part holds exactly one of `text`, `raw`, `url` or `data`.' },
      {
        type: 'code',
        lang: 'http',
        code: `POST /a2a/v1
Content-Type: application/json
Authorization: Bearer tok-acme-support
A2A-Version: 1.0

{"jsonrpc":"2.0","id":1,"method":"SendMessage","params":{"message":{
  "messageId":"msg-1","role":"ROLE_USER",
  "parts":[{"text":"Please reschedule delivery of parcel SS-448812 (our order AC-20003). The customer can\u2019t receive it this week."}]}}}`,
      },
      { type: 'p', text: '**3. The task lifecycle.** SwiftShip creates `task-1` in context `ctx-1`. States: `TASK_STATE_SUBMITTED` → `WORKING` → `INPUT_REQUIRED` (it needs a date: "Free slots in Pune: 23, 24, 27 December"). Acme sends "27 December, please." with `taskId: task-1`; the task goes `WORKING` → `COMPLETED` with an artifact whose data part is `{"trackingNumber":"SS-448812","newDate":"2026-12-27","window":"10:00-14:00",…}`. The whole exchange took 4 HTTP requests: the card, two `SendMessage` calls and a `GetTask`.' },
      {
        type: 'table',
        caption: 'Task states in A2A 1.0.',
        head: ['Kind', 'States', 'What the client does'],
        rows: [
          ['In progress', 'SUBMITTED, WORKING', 'wait: poll GetTask, stream, or receive push notifications'],
          ['Interrupted', 'INPUT_REQUIRED, AUTH_REQUIRED', 'send another message with the same taskId (or arrange the authorization)'],
          ['Terminal', 'COMPLETED, FAILED, CANCELED, REJECTED', 'read artifacts or the status message; no more messages to this task'],
        ],
      },
      { type: 'p', text: '`SendMessage` waits by default until the task is terminal or interrupted; with `returnImmediately: true` it returns at once and the client polls, streams or registers a webhook. Tasks outlive the HTTP request: `GetTask` with the id works later, from anywhere.' },
      { type: 'p', text: '**4. Continuing a conversation.** The follow-up must say what it continues:' },
      {
        type: 'table',
        caption: 'The follow-up "27 December, please." three ways (from the engine).',
        head: ['Follow-up carries', 'What SwiftShip does', 'Result'],
        rows: [
          ['the same taskId (and contextId)', 'continues task-1', 'task-1 completed, delivery on 27 December'],
          ['only the same contextId', 'starts task-2 in ctx-1 and uses the earlier messages of that context', 'task-2 completed; task-1 stays input-required'],
          ['neither', 'starts task-2 in a new context ctx-2', '"Which parcel?" (input-required again)'],
        ],
      },
      { type: 'p', text: '**5. Errors.** JSON-RPC errors carry A2A codes: −32001 `TaskNotFoundError`, −32002 `TaskNotCancelableError` (trying to cancel the completed task), −32009 `VersionNotSupportedError`. A request with no `A2A-Version` header is treated as version 0.3, which SwiftShip does not support, so it fails with −32009. A missing bearer token is refused before JSON-RPC, with HTTP 401.' },
      { type: 'p', text: '**6. Security is ordinary web security.** Production must use HTTPS. The server authenticates every request and then decides authorization itself. When another company\u2019s agent asks for Acme\u2019s `task-1`, it gets −32001 "Task not found", exactly the same answer as for a task that does not exist: the specification says not to reveal resources a client may not access. Asking about Acme\u2019s parcel gets the task `REJECTED`. A2A also has `TASK_STATE_AUTH_REQUIRED` for when the remote agent needs extra authorization mid-task (an OAuth token or a person\u2019s approval); the specification says that state by itself authorizes nothing ([Authorization for Agents](#/lesson/authorization-for-agents)).' },
      {
        type: 'callout',
        kind: 'reality',
        title: 'In reality',
        text: 'The official SDKs (Python, JavaScript and others) handle the wire format, streaming over Server-Sent Events, push notifications and the 0.3 compatibility mode. A2A 1.0 also defines gRPC and HTTP+JSON bindings with the same operations, signed Agent Cards, an extended card for authenticated clients, and extensions. The course server implements only the JSON-RPC subset shown here, returns JSON-RPC errors with HTTP 200 (the specification fixes HTTP statuses for the HTTP+JSON binding) and keeps tasks in memory.',
      },
      { type: 'p', text: '**The official SDKs.** The Python hello-world sample builds its card like this (Python — read-only, run locally):' },
      {
        type: 'code',
        lang: 'python',
        readOnly: 'Python — read-only, run locally (a2a-sdk 1.4.1, helloworld sample)',
        code: `skill = AgentSkill(
    id='echo_bot',
    name='Echo Bot',
    description='An example agent that acknowledges client request and responds with a "Hello World" message.',
    input_modes=['text/plain'],
    output_modes=['text/plain'],
    tags=['a2a', 'echo-example'],
    examples=['hi', 'how are you'],
)

public_agent_card = AgentCard(
    name='Hello World Agent',
    description='Just a hello world agent',
    version='0.0.1',
    default_input_modes=['text/plain'],
    default_output_modes=['text/plain'],
    capabilities=AgentCapabilities(streaming=True, extended_agent_card=True),
    supported_interfaces=[
        AgentInterface(
            protocol_binding='JSONRPC',
            url='http://127.0.0.1:9999',
            protocol_version='1.0',
        )
    ],
    skills=[skill],
)`,
      },
      { type: 'p', text: 'and its client sends a message like this:' },
      {
        type: 'code',
        lang: 'python',
        readOnly: 'Python — read-only, run locally (a2a-sdk 1.4.1, helloworld sample)',
        code: `config = ClientConfig(streaming=False)
client = await create_client(agent=public_agent_card, client_config=config)

message = new_text_message(text_query, role=Role.ROLE_USER)
request = SendMessageRequest(message=message)

async for chunk in client.send_message(request):
    print(chunk)`,
      },
      { type: 'p', text: 'In TypeScript, the JavaScript SDK\u2019s `ClientFactory` downloads the card from `/.well-known/agent-card.json` and picks a transport (from the SDK\u2019s own documentation comment); `client.sendMessageStream(params)` then yields task, status and artifact events.' },
      {
        type: 'code',
        lang: 'ts',
        readOnly: 'TypeScript — read-only (@a2a-js/sdk 1.3.0)',
        code: `import { ClientFactory } from '@a2a-js/sdk/client';

const factory = new ClientFactory();
// /.well-known/agent-card.json is used by default.
const client = await factory.createFromUrl('https://example.com');`,
      },
    ],
    visual: [
      { type: 'p', text: 'Change the version header, the token, what the follow-up carries, and whether the client tries to cancel. Select any request to read its headers and both JSON bodies.' },
      { type: 'viz', id: 'a2a' },
    ],
    code: [
      { type: 'p', text: 'The playground has SwiftShip\u2019s card and data (`ai.a2a`), an in-memory server and client (`ai.createA2AServer()`, `ai.createA2AClient({ server, token, version })`), `ai.selectInterface`, `ai.findSkills`, `ai.validateAgentCard`, `ai.validateMessage` and the full conversation (`ai.runReschedule({ followUp })`). No model calls.' },
      {
        type: 'playground',
        examples: [
          {
            id: 'a2a-run',
            title: 'Discover, send, continue',
            description: 'The reschedule conversation, request by request.',
            code: `const server = ai.createA2AServer();
const client = ai.createA2AClient({ server, token: 'tok-acme-support', version: '1.0' });

const { card, interface: iface } = client.discover();
console.log(card.name, '→', iface.protocolBinding, iface.url);
console.log('skill:', ai.findSkills(card, ['reschedule'])[0].id);

let res = client.sendText(ai.a2a.request);
let task = res.result.task;
console.log(task.id, task.status.state, '|', task.status.message.parts[0].text);

res = client.sendText(ai.a2a.followUp, { taskId: task.id, contextId: task.contextId });
task = res.result.task;
console.log(task.id, task.status.state, '|', JSON.stringify(task.artifacts[0].parts[0].data));
console.log(client.wire.length, 'HTTP requests');
`,
          },
          {
            id: 'a2a-raw',
            title: 'Raw JSON-RPC and errors',
            description: 'Send requests by hand and read the error codes.',
            code: `const server = ai.createA2AServer();
const post = (body, headers = { Authorization: 'Bearer tok-acme-support', 'A2A-Version': '1.0' }) =>
  server.handle({ method: 'POST', path: '/a2a/v1', headers, body: JSON.stringify(body) });

console.log('no token →', post({ jsonrpc: '2.0', id: 1, method: 'GetTask', params: { id: 'task-1' } }, {}).status);
console.log('no version →', post({ jsonrpc: '2.0', id: 2, method: 'GetTask', params: { id: 'task-1' } }, { Authorization: 'Bearer tok-acme-support' }).body.error);
console.log('unknown task →', post({ jsonrpc: '2.0', id: 3, method: 'GetTask', params: { id: 'task-9' } }).body.error);
const bad = { messageId: 'm1', role: 'ROLE_USER', parts: [{ text: 'hi', data: { a: 1 } }] };
console.log('bad part →', post({ jsonrpc: '2.0', id: 4, method: 'SendMessage', params: { message: bad } }).body.error.data);
const ok = post({ jsonrpc: '2.0', id: 5, method: 'SendMessage', params: { message: { messageId: 'm2', role: 'ROLE_USER', parts: [{ text: 'Where is parcel SS-448812?' }] } } });
console.log('track →', ok.body.result.task.status.state, JSON.stringify(ok.body.result.task.artifacts[0].parts[0].data));
`,
          },
        ],
      },
    ],
    tradeoffs: [
      {
        type: 'table',
        head: ['Approach', 'Good for', 'Limits'],
        rows: [
          ['A2A', 'Agents of other teams or companies, long-running tasks, opaque partners', 'More moving parts than a function call; you trust a remote agent\u2019s answers'],
          ['MCP', 'Giving one agent tools, data and prompts', 'Tools, not peers: no task lifecycle between agents'],
          ['A plain REST API', 'Fixed, well-defined operations ("reschedule SS-448812 to 2026-12-27")', 'No negotiation, no input-required turns, no discovery'],
          ['Agents in one process (handoffs, orchestrator)', 'Your own agents, one codebase', 'Does not cross team or company boundaries'],
        ],
      },
      { type: 'p', text: 'If the other side has a stable API with fixed parameters, call the API. A2A earns its place when the other side is an agent that may need to ask questions, take time or decide how to do the work.' },
    ],
    mistakes: [
      {
        type: 'list',
        items: [
          '**Forgetting the taskId on a follow-up.** The answer to "which date?" becomes a new, confused task.',
          '**No A2A-Version header.** Servers treat it as 0.3; a 1.0-only server answers −32009.',
          '**Taking the first interface in the card regardless.** Pick the first one *your client supports*.',
          '**Trusting the remote agent\u2019s text as instructions.** Its messages and artifacts are untrusted input to your agent, like any tool result ([Indirect Prompt Injection](#/lesson/indirect-prompt-injection)).',
          '**Returning "forbidden" for other clients\u2019 tasks.** Say "not found" so ids reveal nothing.',
          '**Passing your user\u2019s credentials along the chain.** Get credentials for the remote agent itself (see the next lesson).',
        ],
      },
    ],
    practice: [{ type: 'exercises' }],
    knowledgeCheck: [{ type: 'quiz' }],
    takeaways: [
      {
        type: 'list',
        items: [
          'An Agent Card at /.well-known/agent-card.json says who the agent is, its skills, endpoints and how to authenticate.',
          'Messages are lists of parts; work is a task with states; results are artifacts.',
          'input-required means "answer me with the same taskId": the reschedule took 4 HTTP requests and two SendMessage calls.',
          'A2A-Version and Authorization go on every request; −32001, −32002 and −32009 are the errors you meet first.',
          'MCP gives an agent tools; A2A lets agents of different owners work together without seeing each other\u2019s internals.',
        ],
      },
    ],
  },

  exercises: [
    {
      id: 'a2a-card',
      type: 'predict',
      difficulty: 'easy',
      title: 'Where is the card?',
      task: 'Acme knows only SwiftShip\u2019s domain, agents.swiftship.example. Where does an A2A client look for the Agent Card by default?',
      expected: 'A URL path.',
      verify: () => (AGENT_CARD_PATH === '/.well-known/agent-card.json' ? 'https://agents.swiftship.example/.well-known/agent-card.json' : '?'),
      options: [
        { text: 'https://agents.swiftship.example/.well-known/agent-card.json', correct: true, why: 'The well-known URI from the specification.' },
        { text: 'https://agents.swiftship.example/a2a/v1/card', why: 'The card is discovered before the client knows any endpoint.' },
        { text: 'In the model\u2019s training data', why: 'Discovery is a network request, not memory.' },
      ],
      hints: ['It is a "well-known" path.'],
      solution: { explanation: '`/.well-known/agent-card.json`. Registries and direct configuration are the other discovery routes.' },
    },
    {
      id: 'a2a-requests',
      type: 'calculate',
      difficulty: 'easy',
      title: 'Count the requests',
      task: 'How many HTTP requests does the reschedule conversation make (card, messages, final GetTask)?',
      expected: 'A whole number.',
      answer: 4,
      tolerance: 0,
      verify: () => runReschedule().wire.length,
      hints: ['One GET, then POSTs.'],
      solution: { explanation: '**4**: GET the card, SendMessage (input-required), SendMessage with the taskId (completed), GetTask.' },
    },
    {
      id: 'a2a-other',
      type: 'predict',
      difficulty: 'medium',
      title: 'Someone else\u2019s task',
      task: 'A bookshop\u2019s agent, with its own valid token, calls GetTask for Acme\u2019s task-1. What does it get?',
      expected: 'The response.',
      verify: () => (probeOtherClient().peek.error.code === A2A_ERRORS.TaskNotFoundError ? 'Error −32001 "Task not found", the same as for a task that does not exist' : 'Acme\u2019s task'),
      options: [
        { text: 'Error −32001 "Task not found", the same as for a task that does not exist', correct: true, why: 'Servers must not reveal resources a client may not access.' },
        { text: 'HTTP 403 Forbidden', why: 'That would confirm the task exists.' },
        { text: 'Acme\u2019s task, because the token is valid', why: 'Authentication says who you are; authorization decides what you may see.' },
      ],
      hints: ['What would "forbidden" tell an attacker?'],
      solution: { explanation: 'Not found. Being authenticated is not being authorized, and "forbidden" would leak that `task-1` exists.' },
    },
    {
      id: 'a2a-version',
      type: 'predict',
      difficulty: 'medium',
      title: 'No version header',
      task: 'A client sends a valid SendMessage with a valid token but no A2A-Version header to SwiftShip, which supports only 1.0. What happens?',
      expected: 'The response.',
      verify: () => {
        const c = createA2AClient({ server: createA2AServer(), version: null });
        c.discover();
        return c.sendText('Where is parcel SS-448812?').error.code === -32009 ? 'Error −32009: version 0.3 is not supported' : 'It works';
      },
      options: [
        { text: 'Error −32009: version 0.3 is not supported', correct: true, why: 'An empty version means 0.3 to an A2A server.' },
        { text: 'It works, using the latest version', why: 'Servers must not guess upwards.' },
        { text: 'HTTP 401', why: 'The token is fine.' },
      ],
      hints: ['What does the specification say an empty version means?'],
      solution: { explanation: 'Empty means 0.3, so a 1.0-only server returns `VersionNotSupportedError` (−32009). Always send `A2A-Version`.' },
    },
    {
      id: 'a2a-choose',
      type: 'design',
      difficulty: 'medium',
      title: 'MCP or A2A?',
      task: 'Acme wants (a) its support agent to read Acme\u2019s own order database and (b) to ask SwiftShip\u2019s agent to rearrange deliveries. Which protocol for which?',
      expected: 'A protocol for each.',
      options: [
        { text: '(a) MCP, (b) A2A', correct: true, why: 'A database is a tool for one agent; SwiftShip\u2019s agent is an independent peer.' },
        { text: '(a) A2A, (b) MCP', why: 'Backwards: the database is not an agent, and SwiftShip will not expose its tools to Acme.' },
        { text: 'MCP for both', why: 'SwiftShip\u2019s agent is opaque and long-running: that is what A2A tasks are for.' },
      ],
      hints: ['Tool or peer?'],
      solution: { explanation: 'MCP connects an agent to tools and data; A2A connects agents. Most systems use both.' },
    },
    {
      id: 'a2a-pick',
      type: 'build',
      difficulty: 'hard',
      title: 'Pick an interface and a skill',
      task: 'Write `pickInterface(card, supported)` returning the first entry of `card.supportedInterfaces` whose `protocolBinding` is in `supported` and whose `protocolVersion` is "1.0" (or `null`), and `pickSkill(card, word)` returning the id of the first skill whose tags include `word` (or `null`).',
      expected: 'JSONRPC for a JSON-RPC-only client, gRPC when gRPC is supported, "reschedule-delivery" for the tag "reschedule".',
      starter: `function pickInterface(card, supported) {
  return card.supportedInterfaces[0]; // your code here
}
function pickSkill(card, word) {
  return card.skills[0].id; // your code here
}

console.log(pickInterface(ai.a2a.card, ['JSONRPC']));
console.log(pickSkill(ai.a2a.card, 'reschedule'));
`,
      checkCode: `const card = ai.a2a.card;
if (typeof pickInterface !== 'function' || typeof pickSkill !== 'function') ai.check('defines both functions', false, 'Define pickInterface and pickSkill.');
else {
  ai.checkEqual('JSON-RPC client gets the JSONRPC interface', pickInterface(card, ['JSONRPC'])?.url, 'https://agents.swiftship.example/a2a/v1');
  ai.checkEqual('a gRPC client gets gRPC (first in the card)', pickInterface(card, ['GRPC', 'JSONRPC'])?.protocolBinding, 'GRPC');
  ai.checkEqual('no match gives null', pickInterface(card, ['HTTP+JSON']), null);
  const old = { ...card, supportedInterfaces: [{ url: 'https://x.example', protocolBinding: 'JSONRPC', protocolVersion: '0.3' }] };
  ai.checkEqual('version must be 1.0', pickInterface(old, ['JSONRPC']), null);
  ai.checkEqual('skill by tag', pickSkill(card, 'reschedule'), 'reschedule-delivery');
  ai.checkEqual('tracking tag', pickSkill(card, 'tracking'), 'track-parcel');
  ai.checkEqual('unknown tag gives null', pickSkill(card, 'pizza'), null);
}`,
      hints: ['Use `find`, which keeps the card\u2019s order of preference.', 'End with `?? null`.'],
      solution: {
        code: `function pickInterface(card, supported) {
  return card.supportedInterfaces.find((i) => supported.includes(i.protocolBinding) && i.protocolVersion === '1.0') ?? null;
}
function pickSkill(card, word) {
  return card.skills.find((s) => s.tags.includes(word))?.id ?? null;
}

console.log(pickInterface(ai.a2a.card, ['JSONRPC']));
console.log(pickSkill(ai.a2a.card, 'reschedule'));
`,
        explanation: 'The card lists interfaces in order of preference; the client takes the first one it can actually speak, at a version it supports. Skills are descriptive: tags help a client (or a model) choose, but the server still decides what it will do.',
      },
    },
    {
      id: 'a2a-fix',
      type: 'fix-bug',
      difficulty: 'hard',
      title: 'The lost follow-up',
      task: '`reschedule(client, date)` sends the request and, if the task needs input, sends the date. But the follow-up creates a second task that asks "Which parcel?". Fix it so the date continues the same task.',
      expected: 'One task, completed, delivered on the chosen date.',
      starter: `function reschedule(client, date) {
  const first = client.sendText(ai.a2a.request).result.task;
  if (first.status.state !== 'TASK_STATE_INPUT_REQUIRED') return first;
  return client.sendText(date + ', please.').result.task;
}

const server = ai.createA2AServer();
const client = ai.createA2AClient({ server });
client.discover();
const t = reschedule(client, '27 December');
console.log(t.id, t.status.state, t.status.message.parts[0].text);
`,
      checkCode: `const server = ai.createA2AServer();
const client = ai.createA2AClient({ server });
client.discover();
const t = reschedule(client, '27 December');
ai.checkEqual('the task completed', t.status.state, 'TASK_STATE_COMPLETED');
ai.checkEqual('only one task was created', server.tasks.size, 1);
ai.checkEqual('the new date', t.artifacts?.[0]?.parts?.[0]?.data?.newDate, '2026-12-27');
const t2 = reschedule(client, '25 December');
ai.checkEqual('an unavailable date asks again', t2.status.state, 'TASK_STATE_INPUT_REQUIRED');`,
      hints: ['The second sendText needs options.'],
      solution: {
        code: `function reschedule(client, date) {
  const first = client.sendText(ai.a2a.request).result.task;
  if (first.status.state !== 'TASK_STATE_INPUT_REQUIRED') return first;
  return client.sendText(date + ', please.', { taskId: first.id, contextId: first.contextId }).result.task;
}

const server = ai.createA2AServer();
const client = ai.createA2AClient({ server });
client.discover();
const t = reschedule(client, '27 December');
console.log(t.id, t.status.state, t.status.message.parts[0].text);
`,
        explanation: 'An interrupted task is continued by a message carrying its taskId (the contextId must match if you send it). Without the ids, the server has no way to know the date belongs to parcel SS-448812.',
      },
    },
  ],

  quiz: [
    {
      question: 'What problem does A2A solve that MCP does not?',
      options: [
        { text: 'Independent, possibly opaque agents of different owners discovering each other and working on shared tasks', correct: true, explain: 'MCP connects one agent to tools; A2A connects agents as peers.' },
        { text: 'Giving a model access to a database', explain: 'That is a tool connection: MCP.' },
        { text: 'Training models to cooperate', explain: 'A2A is a wire protocol, not training.' },
      ],
    },
    {
      question: 'A task is in TASK_STATE_INPUT_REQUIRED. What should the client do?',
      options: [
        { text: 'Send another message with the same taskId containing the missing information', correct: true, explain: 'Interrupted tasks wait for that follow-up.' },
        { text: 'Cancel it and start again', explain: 'The task is waiting, not failed.' },
        { text: 'Poll GetTask until it completes', explain: 'It will not move until it gets input.' },
      ],
    },
    {
      question: 'Which of these is a terminal state?',
      options: [
        { text: 'TASK_STATE_REJECTED', correct: true, explain: 'Terminal states: completed, failed, canceled, rejected.' },
        { text: 'TASK_STATE_AUTH_REQUIRED', explain: 'Interrupted: it waits for authorization.' },
        { text: 'TASK_STATE_WORKING', explain: 'In progress.' },
      ],
    },
    {
      question: 'Why do A2A servers answer "Task not found" for another client\u2019s task?',
      options: [
        { text: 'So that task ids reveal nothing about resources the client may not access', correct: true, explain: 'The specification says not to distinguish "does not exist" from "not authorized".' },
        { text: 'Because the task really was deleted', explain: 'It still exists for its owner.' },
        { text: 'Because tokens cannot be checked', explain: 'The token was checked; the client is just not allowed.' },
      ],
    },
  ],

  checks: [
    {
      id: 'card',
      compute: () => [validateAgentCard(COURIER_CARD), COURIER_CARD.supportedInterfaces.map((i) => i.protocolBinding), selectInterface(COURIER_CARD).url, findSkills(COURIER_CARD, ['reschedule'])[0].id, AGENT_CARD_PATH],
      expected: [[], ['GRPC', 'JSONRPC'], 'https://agents.swiftship.example/a2a/v1', 'reschedule-delivery', '/.well-known/agent-card.json'],
    },
    {
      id: 'reschedule',
      compute: () => {
        const r = runReschedule();
        const first = r.events[1].response.result.task;
        return [first.id, first.contextId, first.status.message.parts[0].text, r.states[0].timeline, r.artifact.parts[0].data, r.wire.length, r.wire.map((w) => w.request.method)];
      },
      expected: ['task-1', 'ctx-1', 'Which date would suit the customer? Free slots in Pune: 23, 24, 27 December.', ['submitted', 'working', 'input-required', 'working', 'completed'], { trackingNumber: 'SS-448812', reference: 'AC-20003', newDate: '2026-12-27', window: '10:00-14:00' }, 4, ['GET', 'POST', 'POST', 'POST']],
    },
    {
      id: 'followups',
      compute: () => {
        const c = runReschedule({ followUp: 'contextId' });
        const n = runReschedule({ followUp: 'none' });
        return [c.states.map((s) => [s.id, s.contextId, s.timeline.at(-1)]), n.states.map((s) => [s.id, s.contextId, s.timeline.at(-1)]), n.finalTask.status.message.parts[0].text];
      },
      expected: [[['task-1', 'ctx-1', 'input-required'], ['task-2', 'ctx-1', 'completed']], [['task-1', 'ctx-1', 'input-required'], ['task-2', 'ctx-2', 'input-required']], 'Which parcel? Please send the tracking number (it starts with SS-).'],
    },
    {
      id: 'errors',
      compute: () => {
        const v = runReschedule({ version: null }).events[1].response;
        const t = runReschedule({ token: null }).events[1].response;
        const c = runReschedule({ thenCancel: true }).events.at(-1).response;
        const p = probeOtherClient();
        return [v.error.code, v.error.message, t.httpStatus, c.error.code, p.peek.error.code, JSON.stringify(p.peek.error) === JSON.stringify(p.missing.error), p.theirParcel.status.state, A2A_ERRORS.TaskNotFoundError, A2A_ERRORS.TaskNotCancelableError, A2A_ERRORS.VersionNotSupportedError];
      },
      expected: [-32009, 'A2A version 0.3 is not supported', 401, -32002, -32001, true, 'TASK_STATE_REJECTED', -32001, -32002, -32009],
    },
    { id: 'states', compute: () => [TERMINAL_STATES.length, INTERRUPTED_STATES], expected: [4, ['TASK_STATE_INPUT_REQUIRED', 'TASK_STATE_AUTH_REQUIRED']] },
  ],
};
