// The planning demo's world: the Acme Cycles support team (4 people) plans a
// 3-day offsite in Goa. Airlines, hotels, prices and activities are invented
// (illustrative); tool executors are pure functions, so every run is the same.

export const OFFSITE_TASK = 'Plan a 3-day Goa trip for the 4-person Acme support team, flying from Pune. Budget: ₹60,000 in total.';

export const BUDGET = Object.freeze({ total: 60000, people: 4, nights: 2, from: 'Pune', to: 'Goa' });

export const FLIGHTS = Object.freeze([
  { airline: 'SkyHop', depart: '07:10', price_per_person: 4600 },
  { airline: 'Konkan Air', depart: '13:45', price_per_person: 3900 },
  { airline: 'Western Wings', depart: '19:20', price_per_person: 4250 },
]);

/** Hotels by area; price_per_room_night in ₹. `soldOut` hotels disappear in the "sold out" variant. */
export const HOTELS = Object.freeze({
  Baga: [
    { name: 'Sea Breeze Inn', price_per_room_night: 4800, soldOut: true },
    { name: 'Calangute Palms', price_per_room_night: 6900 },
  ],
  Panaji: [
    { name: 'Fontainhas Stay', price_per_room_night: 4400 },
    { name: 'Mandovi Residency', price_per_room_night: 5100 },
  ],
});

export const ACTIVITIES = Object.freeze({
  Baga: [
    { name: 'Kayaking at sunrise', price_per_person: 900 },
    { name: 'Fort Aguada walk', price_per_person: 0 },
    { name: 'Team dinner by the beach', price_per_person: 1200 },
  ],
  Panaji: [
    { name: 'Latin Quarter heritage walk', price_per_person: 500 },
    { name: 'Mandovi river cruise', price_per_person: 700 },
    { name: 'Team dinner in Fontainhas', price_per_person: 1100 },
  ],
});

/** Tool definitions as the model sees them. */
export const OFFSITE_TOOLS = Object.freeze({
  get_budget: { name: 'get_budget', description: 'The trip budget: total in ₹, number of people and nights', parameters: { type: 'object', properties: {} } },
  search_flights: { name: 'search_flights', description: 'Round-trip flights between two cities for a group', parameters: { type: 'object', properties: { from: { type: 'string' }, to: { type: 'string' }, people: { type: 'number' } }, required: ['from', 'to', 'people'] } },
  remaining_budget: { name: 'remaining_budget', description: 'Money left after spending, and the most to spend on the hotel (half of what is left)', parameters: { type: 'object', properties: { total: { type: 'number' }, spent: { type: 'number' } }, required: ['total', 'spent'] } },
  search_hotels: { name: 'search_hotels', description: 'Hotels in an area of Goa that fit a maximum total price', parameters: { type: 'object', properties: { area: { type: 'string' }, nights: { type: 'number' }, rooms: { type: 'number' }, max_total: { type: 'number' } }, required: ['area', 'nights', 'rooms', 'max_total'] } },
  list_activities: { name: 'list_activities', description: 'Group activities in an area of Goa with prices per person', parameters: { type: 'object', properties: { area: { type: 'string' } }, required: ['area'] } },
});

/**
 * Pure executors. `soldOut: true` removes the hotels marked soldOut, so the
 * planned Baga search finds nothing that fits and the plan has to change.
 */
export function createOffsiteExecutors({ soldOut = false } = {}) {
  return {
    get_budget: () => ({ ...BUDGET }),
    search_flights: ({ people }) => {
      const options = FLIGHTS.map((f) => ({ ...f, total: f.price_per_person * people })).sort((a, b) => a.total - b.total);
      return { options, cheapest: options[0] };
    },
    remaining_budget: ({ total, spent }) => ({ remaining: total - spent, hotel_cap: Math.floor((total - spent) / 2) }),
    search_hotels: ({ area, nights, rooms, max_total }) => {
      const list = HOTELS[area];
      if (!list) return { error: `Unknown area ${area}` };
      const options = list
        .filter((x) => !(soldOut && x.soldOut))
        .map((x) => ({ name: x.name, area, total: x.price_per_room_night * nights * rooms }))
        .filter((x) => x.total <= max_total)
        .sort((a, b) => a.total - b.total);
      return { options, cheapest: options[0] ?? null };
    },
    list_activities: ({ area }) => ({ area, options: (ACTIVITIES[area] ?? []).map((a) => ({ ...a })) }),
  };
}

/** The plan the simulated planner writes for OFFSITE_TASK (scripted). */
export const OFFSITE_PLAN = Object.freeze({
  steps: [
    { id: 's1', action: 'Read the budget, group size and nights', tool: 'get_budget', args: {}, dependsOn: [] },
    { id: 's2', action: 'Find the cheapest round-trip flights for the group', tool: 'search_flights', args: { from: { $ref: 's1.from' }, to: { $ref: 's1.to' }, people: { $ref: 's1.people' } }, dependsOn: ['s1'] },
    { id: 's3', action: 'Work out what is left and the hotel limit', tool: 'remaining_budget', args: { total: { $ref: 's1.total' }, spent: { $ref: 's2.cheapest.total' } }, dependsOn: ['s1', 's2'] },
    { id: 's4', action: 'Find a hotel in Baga within the limit (2 rooms)', tool: 'search_hotels', args: { area: 'Baga', nights: { $ref: 's1.nights' }, rooms: 2, max_total: { $ref: 's3.hotel_cap' } }, dependsOn: ['s1', 's3'] },
    { id: 's5', action: 'List team activities in Baga', tool: 'list_activities', args: { area: 'Baga' }, dependsOn: [] },
  ],
});

/** Another area to try when hotels in one are full (used by the simulated re-planner). */
export const FALLBACK_AREA = Object.freeze({ Baga: 'Panaji' });
