// Questions for the semantic caching lesson (Module 19). Each intent is one
// thing a customer can ask, with the answer the support assistant gives and
// several ways customers phrase it. Some intents differ from each other by a
// single word (return a bike / a helmet / a battery; delivery to Pune /
// Mumbai), because those near-misses are where a similarity cache serves
// wrong answers. Order-status questions are personal: the answer depends on
// whose order it is. All invented for the course (Acme Cycles is fictional);
// the answers are short stand-ins, not policy text.

export const INTENTS = Object.freeze([
  { id: 'refund-policy', popularity: 10, answer: 'Refunds go back to the original payment method within 7 days of the return arriving.', phrasings: ['What is your refund policy?', 'How do refunds work?', 'Can I get my money back?', 'How long does a refund take?', 'When will I receive my refund?'] },
  { id: 'return-bike', popularity: 6, answer: 'An unused bike can be returned within 14 days of delivery.', phrasings: ['Can I return a bike?', 'How do I return my bike?', 'What is the return policy for bikes?', 'Can I send my bike back?'] },
  { id: 'return-helmet', popularity: 3, answer: 'Helmets can be returned only unused and in the original packaging.', phrasings: ['Can I return a helmet?', 'How do I return my helmet?', 'Can I send a helmet back?'] },
  { id: 'return-battery', popularity: 2, answer: 'A used battery cannot be returned; faults are handled under the warranty.', phrasings: ['Can I return a battery?', 'How do I return my battery?', 'Can I send the battery back?'] },
  { id: 'delivery-pune', popularity: 7, answer: 'Delivery to Pune takes 2 working days.', phrasings: ['How long does delivery take to Pune?', 'Do you ship to Pune?', 'How many days for delivery to Pune?', 'When will my bike arrive in Pune?'] },
  { id: 'delivery-mumbai', popularity: 7, answer: 'Delivery to Mumbai takes 3 working days.', phrasings: ['How long does delivery take to Mumbai?', 'Do you ship to Mumbai?', 'How many days for delivery to Mumbai?', 'When will my bike arrive in Mumbai?'] },
  { id: 'warranty-battery', popularity: 5, answer: 'Batteries have a 2-year warranty.', phrasings: ['What is the battery warranty?', 'How long is the battery covered?', 'Is the battery covered by warranty?', 'How many years of warranty on the battery?'] },
  { id: 'warranty-frame', popularity: 3, answer: 'Frames have a 5-year warranty.', phrasings: ['What is the frame warranty?', 'How long is the frame covered?', 'Is the frame covered by warranty?'] },
  { id: 'warranty-crash', popularity: 3, answer: 'Crash damage is not covered by the warranty.', phrasings: ['Does the warranty cover crash damage?', 'Is crash damage covered?', 'Is my bike covered after a crash?'] },
  { id: 'store-hours', popularity: 6, answer: 'Stores are open 10 am to 8 pm every day.', phrasings: ['What are your store hours?', 'When does the store open?', 'What time is the store open?', 'Which hours is the store open?'] },
  { id: 'password-reset', popularity: 5, answer: 'Use "Forgot password" on the sign-in page and we email you a reset link.', phrasings: ['How do I reset my password?', 'I forgot my password', 'I lost my password, what should I do?', 'How can I change my password?'] },
  { id: 'cancel-order', popularity: 4, answer: 'You can cancel an order from your account until it ships.', phrasings: ['How do I cancel an order?', 'Can I cancel my order?', 'How can I cancel orders?'] },
  { id: 'brakes-squeal', popularity: 3, answer: 'Brakes that squeal after rain usually need the rotors cleaned with isopropyl alcohol.', phrasings: ['Why do my brakes squeal?', 'My brakes squeal after rain', 'Brake noise after I wash the bike'] },
  { id: 'order-status', popularity: 8, personal: true, answer: 'Depends on the order: the assistant looks it up with the order tool.', phrasings: ['Where is my order AC-{n}?', 'What is the status of order AC-{n}?', 'Has my order AC-{n} shipped?'] },
]);
