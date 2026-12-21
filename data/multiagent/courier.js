// Module 13 data: a fictional delivery partner, SwiftShip Couriers, whose
// agent Acme's support agent talks to over A2A. The Agent Card follows the
// A2A 1.0 shape (camelCase JSON); the company, URLs, parcels and slots are
// invented. Only the JSON-RPC interface is simulated by the course.

export const COURIER_BASE = 'https://agents.swiftship.example';

/** The public Agent Card, served at /.well-known/agent-card.json. */
export const COURIER_CARD = Object.freeze({
  name: 'SwiftShip Delivery Agent',
  description: 'Tracks parcels sent with SwiftShip and reschedules deliveries for business customers.',
  supportedInterfaces: [
    { url: 'agents.swiftship.example:443', protocolBinding: 'GRPC', protocolVersion: '1.0' },
    { url: 'https://agents.swiftship.example/a2a/v1', protocolBinding: 'JSONRPC', protocolVersion: '1.0' },
  ],
  provider: { organization: 'SwiftShip Couriers (invented)', url: 'https://www.swiftship.example' },
  version: '2.3.0',
  capabilities: { streaming: false, pushNotifications: false },
  securitySchemes: { bearer: { httpAuthSecurityScheme: { scheme: 'Bearer', bearerFormat: 'JWT' } } },
  securityRequirements: [{ schemes: { bearer: { list: [] } } }],
  defaultInputModes: ['text/plain', 'application/json'],
  defaultOutputModes: ['text/plain', 'application/json'],
  skills: [
    { id: 'track-parcel', name: 'Track a parcel', description: 'Where a parcel is now and when it should arrive.', tags: ['tracking', 'status', 'parcel'], examples: ['Where is parcel SS-448812?'] },
    { id: 'reschedule-delivery', name: 'Reschedule a delivery', description: 'Move a delivery to another free slot. Asks for the date if it is missing.', tags: ['delivery', 'reschedule', 'date'], examples: ['Deliver SS-448812 on 27 December instead.'] },
  ],
});

/** Which client account (from its bearer token) belongs to which sender. Tokens are invented placeholders. */
export const COURIER_TOKENS = Object.freeze({
  'tok-acme-support': { client: 'acme-support', sender: 'acme-cycles' },
  'tok-bookshop': { client: 'citybooks-agent', sender: 'city-books' },
});

/** Parcels in SwiftShip's system. */
export const PARCELS = Object.freeze({
  'SS-448812': { trackingNumber: 'SS-448812', sender: 'acme-cycles', reference: 'AC-20003', city: 'Pune', status: 'at the Pune hub', due: '2026-12-22' },
  'SS-448790': { trackingNumber: 'SS-448790', sender: 'acme-cycles', reference: 'AC-20008', city: 'Bengaluru', status: 'out for delivery', due: '2026-12-21' },
  'SS-512004': { trackingNumber: 'SS-512004', sender: 'city-books', reference: 'CB-1180', city: 'Pune', status: 'delivered', due: '2026-12-19' },
});

/** Free delivery slots per city (day of December 2026). */
export const FREE_SLOTS = Object.freeze({ Pune: [23, 24, 27], Bengaluru: [22, 26] });

/** The request Acme's agent sends first: it names the parcel but no date. */
export const RESCHEDULE_REQUEST = 'Please reschedule delivery of parcel SS-448812 (our order AC-20003). The customer can\u2019t receive it this week.';
export const RESCHEDULE_FOLLOW_UP = '27 December, please.';
