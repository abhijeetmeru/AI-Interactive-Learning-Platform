// Corrective RAG questions for the LangGraph lesson (Module 14). Customers'
// own words, often not the documents' words. `gold` is the passage an Acme
// support lead marked as answering the question (empty: Acme's customer
// documents do not answer it). `rewrites` are the scripted search queries the
// simulated rewriter writes on the first and second try. All invented.

export const CRAG_QUESTIONS = Object.freeze([
  {
    id: 'q-return',
    question: 'How long do I have to send a bike back?',
    gold: ['faq-returns'],
    rewrites: ['returns window bikes days delivery', 'return bike days'],
  },
  {
    id: 'q-range',
    question: 'My bike\u2019s battery runs out fast, how far should it go?',
    gold: ['city-range'],
    rewrites: ['typical range km assist levels', 'range km Eco Normal Boost'],
  },
  {
    id: 'q-e1042',
    question: 'My bike shows E1042 on the display, what now?',
    gold: ['trail-error-codes'],
    rewrites: ['E1042 error code display battery', 'E1042'],
  },
  {
    id: 'q-parcel',
    question: 'When will my parcel turn up?',
    gold: ['faq-shipping'],
    rewrites: ['shipping time bikes arrive business days', 'delivery tracking link'],
  },
  {
    id: 'q-money',
    question: 'Can I get my money back if I return it?',
    gold: ['faq-refunds'],
    rewrites: ['refunds original payment method returned item', 'refund'],
  },
  {
    id: 'q-skate',
    question: 'Do you sell skateboards?',
    gold: [],
    rewrites: ['skateboards products', 'skateboard shop catalogue'],
  },
]);
