// Mock LLM scenario for Module 17 (customizing and compressing models): the
// large "teacher" model that labels Acme support tickets for distillation.
// Matched only by its own system prompt. Behaviour is SIMULATED: the label
// and scores come from the course author's weighted cue phrases
// (engine/tuning/teacher.js).

import { TEACHER_MARK, teacherLogits, parseTicketMessage } from '../tuning/teacher.js';
import { CATEGORIES } from '../../data/tuning/tickets.js';

export const TUNING_SCENARIOS = [
  {
    id: 'ticket-teacher',
    description: 'The teacher model for distillation (Module 17, simulated): labels an Acme support ticket with one of five categories and returns a score for each, from weighted cue phrases written by the course author. Wrong on two kinds of wording on purpose.',
    match: (ctx) => ctx.system.startsWith(TEACHER_MARK),
    respond: (ctx) => {
      const z = teacherLogits(parseTicketMessage(ctx.lastUser.trim()));
      let best = 0;
      for (let i = 1; i < z.length; i++) if (z[i] > z[best]) best = i;
      const scores = Object.fromEntries(CATEGORIES.map((c, i) => [c, z[i]]));
      const json = { label: CATEGORIES[best], scores };
      return { content: JSON.stringify(json), json };
    },
  },
];
