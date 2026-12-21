// Module 13 data: a small library of spec sheets, catalogue pages and a
// brochure for three electric scooters Acme is considering for a city
// range. Brands, models, prices and specifications are invented.

export const SCOOTER_MODELS = Object.freeze(['Volta S2', 'Zippi Go', 'Urbo 9']);

export const SCOOTER_TASK = 'Research electric scooters for Acme\u2019s new city range: compare the price, range and safety of the three shortlisted models (Volta S2, Zippi Go and Urbo 9).';

/** The library the research tool searches. Spec sheets say "distance per charge", never "range". */
export const SPEC_LIBRARY = Object.freeze([
  { id: 'spec-volta', model: 'Volta S2', kind: 'spec sheet', text: 'Volta S2 spec sheet. Price: ₹54,900 ex-showroom. Distance per charge: 62 km, tested at 25 km/h. Brakes: front and rear disc. Water resistance: IP55.' },
  { id: 'spec-zippi', model: 'Zippi Go', kind: 'spec sheet', text: 'Zippi Go spec sheet. Price: ₹39,999 ex-showroom. Distance per charge: 45 km. Brakes: front drum, rear disc. Water resistance: IP54.' },
  { id: 'spec-urbo', model: 'Urbo 9', kind: 'spec sheet', text: 'Urbo 9 technical data. Price: ₹61,500 ex-showroom. Distance per charge: 80 km in Eco mode. Brakes: dual disc with regenerative braking. Water resistance: IP65.' },
  { id: 'cat-volta', model: 'Volta S2', kind: 'catalogue', text: 'Volta Mobility 2027 catalogue. The Volta range now includes the S1, S2 and S2 Pro, each in six colours.' },
  { id: 'cat-zippi', model: 'Zippi Go', kind: 'catalogue', text: 'Zippi catalogue. The Zippi range: Go, Go+ and Cargo. The Go is the entry model of the range.' },
  { id: 'cat-urbo', model: 'Urbo 9', kind: 'catalogue', text: 'Urbo Motors catalogue. The Urbo range has two models, the Urbo 7 and the Urbo 9, sold in 40 cities.' },
  { id: 'brochure-volta', model: 'Volta S2', kind: 'brochure', text: 'Volta S2 brochure. The safest scooter in its class: safety is our promise to every rider.' },
]);

/** What a careful person reading the spec sheets would write (the course author's answer key). */
export const SCOOTER_TRUTH = Object.freeze({
  price: { 'Volta S2': '₹54,900', 'Zippi Go': '₹39,999', 'Urbo 9': '₹61,500' },
  range: { 'Volta S2': '62 km', 'Zippi Go': '45 km', 'Urbo 9': '80 km' },
  safety: { 'Volta S2': 'front and rear disc; IP55', 'Zippi Go': 'front drum, rear disc; IP54', 'Urbo 9': 'dual disc with regenerative braking; IP65' },
});
