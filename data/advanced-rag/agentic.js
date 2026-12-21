// Module 15 data: questions for the Agentic RAG lesson. Acme's internal
// staff assistant can search two collections: the customer help centre (the
// 14 customer passages) and the 2027 launch documents. Each question comes
// with what a correct answer must say (regular expressions, all required),
// what it must not say, and the agent's scripted plan.
//
// The plan is how the SIMULATED agent (a Mock LLM scenario) decides for the
// course's questions: which collection to search, how to split a question,
// what to look for in the results (`key`: a word stem the results must
// contain to count as useful), how to rewrite a query that found nothing
// useful, and, for a question that needs two searches in a row, how to build
// the second query from the first result (`from`: a regular expression whose
// first group is pasted into the query in place of {1}). For other questions
// the agent searches once in the collection its routing rule picks.
// All invented by the course author.

export const COLLECTIONS = Object.freeze({
  help: 'search_help_center',
  launch: 'search_launch_docs',
});

const step = (tool, query, need, extra = {}) => Object.freeze({ tool, query, need, ...extra });
const q = (id, question, gold, plan, { forbid = [], kind, note }) => Object.freeze({ id, question, gold: Object.freeze(gold), forbid: Object.freeze(forbid), plan: plan && Object.freeze(plan), kind, note });

/** @type {readonly { id: string, question: string, gold: readonly string[], forbid: readonly string[], plan: readonly any[]|null, kind: string, note: string }[]} */
export const AGENTIC_QUESTIONS = Object.freeze([
  q('a-charge', 'How long does the Trail 500 take to charge?', ['\\b(five|5) hours\\b'], [step('help', 'Trail 500 charge time', 'How long does the Trail 500 take to charge?', { key: 'charg' })], { kind: 'simple', note: 'One search in the help centre answers it.' }),
  q('a-thanks', 'Thanks, that\u2019s all for now!', ['welcome'], null, { forbid: ['\\[[a-z0-9-]+\\]'], kind: 'no search', note: 'Nothing to look up.' }),
  q('a-why', 'Why was the Trail 500 Gen 2 launch delayed?', ['replacement cells|battery packs'], [step('launch', 'Trail 500 Gen 2 launch delayed', 'Why was the Trail 500 Gen 2 launch delayed?', { key: 'delay' })], { kind: 'routing', note: 'The answer is in the launch documents, not the help centre.' }),
  q(
    'a-brakes',
    'Has the company that supplies the Trail 500 Gen 2\u2019s brakes had delivery problems?',
    ['port congestion|two weeks'],
    [
      step('launch', 'Trail 500 Gen 2 brakes supplier', 'Who supplies the Trail 500 Gen 2 brakes?', { key: 'brake' }),
      step('launch', '{1} deliveries', 'Has {1} had delivery problems?', { from: 'supplied by ([A-Z][A-Za-z]+(?: [A-Z][A-Za-z]+)*)', key: 'deliv' }),
    ],
    { kind: 'multi-hop', note: 'The second search needs the supplier\u2019s name, which only the first search finds.' },
  ),
  q(
    'a-two-part',
    'Is the City 3 Cargo launch delayed, and how far can the City 3 go in Eco mode?',
    ['July', '70 km'],
    [step('launch', 'City 3 Cargo launch delayed', 'Is the City 3 Cargo launch delayed?', { key: 'delay' }), step('help', 'City 3 range Eco', 'How far can the City 3 go in Eco mode?', { key: 'eco' })],
    { kind: 'two parts', note: 'Two questions about different collections in one message.' },
  ),
  q(
    'a-typo',
    'hw long is the wrranty on the batery n motor',
    ['\\b2-year\\b|\\b(2|two) years?\\b'],
    [step('help', 'hw long is the wrranty on the batery n motor', 'How long is the warranty on the battery and motor?', { key: 'warra' })],
    { kind: 'typos', note: 'Misspelt words. Searching the right collection still finds a warranty page through "motor"; searching everything does not.' },
  ),
  q(
    'a-colours',
    'What colours will the Kids 16 come in?',
    ['(couldn\u2019t|could not|don\u2019t|do not) (find|have)'],
    [step('launch', 'Kids 16 colours', 'What colours will the Kids 16 come in?', { key: 'colou', rewrites: ['Kids 16 colour options paint'] })],
    { forbid: ['due in June|steel frame|safety test'], kind: 'not answerable', note: 'No document mentions colours. The right answer says so.' },
  ),
]);
