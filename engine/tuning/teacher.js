// The "teacher" for the distillation lesson: a large model that labels Acme
// support tickets. It is SIMULATED: the course author wrote its judgement as
// weighted cue phrases per category (a stand-in for what a capable model
// notices), and the Mock LLM scenario `ticket-teacher` answers with its
// label and its scores. It is right on most tickets and wrong on two kinds
// of wording on purpose ("…stopped charging… can I get a refund?" is a
// warranty case it calls a refund; "I cannot log in to track my order" is an
// account case it calls delivery), so the lesson can show a student
// inheriting a teacher's mistakes. It also slips now and then, like any
// model: for about 1 ticket in 12 (chosen by a hash of the text, so always
// the same ones) its runner-up category edges ahead by 0.3. Its scores still
// show the right category close behind, which is what soft labels keep.

import { CATEGORIES, CATEGORY_NOTES } from '../../data/tuning/tickets.js';
import { hashString } from '../random.js';

export const TEACHER_MARK = 'You label Acme Cycles support tickets.';
export const TEACHER_SYSTEM = `${TEACHER_MARK} Choose exactly one category:\n${CATEGORIES.map((c) => `- ${c}: ${CATEGORY_NOTES[c]}`).join('\n')}\nReply with JSON: {"label": "<category>", "scores": {"<category>": <score>, ...}}.`;

/** Cue phrases and weights per category (the simulated teacher's judgement). */
export const CUES = Object.freeze({
  delivery: [['where is my order', 3], ['not arrived', 3], ['arrive', 1.5], ['tracking', 2.5], ['track my order', 3.5], ['courier', 2.5], ['delivered', 2], ['delivery', 2], ['shipping', 2.5], ['shipped', 2.5], ['parcel', 2.5], ['late', 2], ['stuck', 1.5], ['never received', 2]],
  refund: [['refund', 3], ['money back', 3], ['return', 2.5], ['send back', 2.5], ['cancel', 2.5], ['changed my mind', 2.5], ['exchange', 1]],
  warranty: [['warranty', 3], ['stopped working', 3], ['faulty', 3], ['repair', 2.5], ['will not charge', 2.5], ['stopped charging', 2.5], ['cracked', 2.5], ['error', 1.5], ['grinding', 2], ['cuts out', 2], ['damaged', 2]],
  product: [['what is', 1.5], ['which', 1.5], ['does the', 1], ['fit', 2], ['waterproof', 3], ['how heavy', 3], ['range', 2.5], ['frame size', 3], ['adjust', 2], ['spare', 2], ['available', 2], ['use the', 1.5], ['how long does', 1], ['take to charge', 2]],
  account: [['password', 3], ['sign in', 3], ['log in', 3], ['account', 2.5], ['email', 2], ['invoice', 2.5], ['profile', 2.5], ['locked', 2.5], ['sign-in code', 3], ['gst', 2.5], ['phone number', 2]],
});

/** The teacher's raw scores (logits) for each category, in CATEGORIES order. */
export const SLIP = Object.freeze({ every: 12, margin: 0.3 });

/** Whether the teacher slips on this text (deterministic). */
export const slips = (text) => hashString(text) % SLIP.every === 0;

export function teacherLogits(text) {
  const t = ` ${text.toLowerCase()} `;
  const z = CATEGORIES.map((c) => CUES[c].reduce((s, [cue, w]) => s + (t.includes(cue) ? w : 0), 0));
  if (slips(text)) {
    const order = z.map((v, i) => [v, i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
    z[order[1][1]] = order[0][0] + SLIP.margin;
  }
  return z;
}

export function teacherLabel(text) {
  const z = teacherLogits(text);
  let best = 0;
  for (let i = 1; i < z.length; i++) if (z[i] > z[best]) best = i;
  return CATEGORIES[best];
}

/** Ticket text from the user message the course sends: "Ticket: …". */
export const ticketMessage = (text) => `Ticket: ${text}`;
export const parseTicketMessage = (msg) => msg.replace(/^Ticket:\s*/, '');
