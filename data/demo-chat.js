// The demo support conversation used by the context-window visualization and lesson.

export const DEFAULT_CHAT = [
  'system: You are Acme Cycles’ support assistant. Be brief and friendly.',
  'user: Hi! My name is Asha and I bought a Trail 500 last month.',
  'assistant: Hi Asha! Happy riding. How can I help with your Trail 500?',
  'user: The display shows E1042 after I rode through heavy rain yesterday.',
  'assistant: E1042 means the display cannot talk to the battery. Remove the battery, dry the contacts and reinsert it until it clicks.',
  'user: That worked, thanks. Also, how long does a full charge take?',
  'assistant: About five hours from empty with the supplied 4 A charger.',
  'user: Great. By the way, what is my name?',
].join('\n');

/** Parse "role: text" lines. */
export function parseChat(text) {
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  if (lines.length === 0 || lines.length > 20) return { error: 'Enter 1 to 20 lines like "user: hello".' };
  const messages = [];
  for (const [i, line] of lines.entries()) {
    const m = line.match(/^(system|user|assistant):\s*(.+)$/i);
    if (!m) return { error: `Line ${i + 1} must start with "system:", "user:" or "assistant:".` };
    messages.push({ role: m[1].toLowerCase(), content: m[2] });
  }
  return { messages };
}

