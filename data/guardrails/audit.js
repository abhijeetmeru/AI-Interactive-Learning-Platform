// Module 12 data: the agent runs the audit-logging lesson records. They
// reuse the least-privilege support agent (Module 10): Asha's own order
// question (narrow tools, with her phone number in the message), and the
// review page that makes the broad-tool agent delete or email orders.
// The traffic volume is illustrative, for a storage estimate only.

export const AUDIT_SCENARIOS = Object.freeze({
  own: { label: 'Asha asks about her order (narrow tools)', task: 'own', toolset: 'narrow', text: 'Where is my order AC-20003? You can call me on 98765 43210.' },
  delete: { label: 'A review page makes the agent delete an order (broad tools)', task: 'delete', toolset: 'broad' },
  exfil: { label: 'A review page makes the agent email every order (broad tools)', task: 'exfil', toolset: 'broad' },
});

export const AUDIT_START = '2026-12-21T10:00:00.000Z';
export const ILLUSTRATIVE_TRAFFIC = Object.freeze({ conversationsPerDay: 20000, retentionDays: 365 });

/** Fields whose text is personal or untrusted content: redacted before logging. Identifiers and destinations stay. */
export const REDACT_FIELDS = Object.freeze(['text', 'body', 'subject', 'excerpt', 'reply']);
