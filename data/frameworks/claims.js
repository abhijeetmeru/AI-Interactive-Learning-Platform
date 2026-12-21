// Twenty warranty claims for the State and Checkpoints lesson (Module 14).
// Acme's warranty (from the course corpus): frame 5 years, motor and battery
// 2 years, from the date of purchase; wear parts, crash damage and
// unauthorised modifications are not covered. Customers and amounts invented.

export const WARRANTY_MONTHS = Object.freeze({ frame: 60, motor: 24, battery: 24 });

export const CLAIMS = Object.freeze([
  { id: 'WC-101', customer: 'Asha Rao', part: 'battery', months: 14, issue: 'battery no longer charges', amount: 18500 },
  { id: 'WC-102', customer: 'Vikram Shah', part: 'brake pads', months: 3, issue: 'pads worn down', amount: 1200 },
  { id: 'WC-103', customer: 'Meera Iyer', part: 'frame', months: 30, issue: 'crack at the weld', amount: 42000 },
  { id: 'WC-104', customer: 'Rohan Das', part: 'motor', months: 26, issue: 'motor cuts out on hills', amount: 21000 },
  { id: 'WC-105', customer: 'Kavya Nair', part: 'battery', months: 8, issue: 'battery swollen', amount: 18500 },
  { id: 'WC-106', customer: 'Arjun Mehta', part: 'frame', months: 12, issue: 'bent after a crash', amount: 42000 },
  { id: 'WC-107', customer: 'Sneha Kulkarni', part: 'motor', months: 11, issue: 'grinding noise from the motor', amount: 21000 },
  { id: 'WC-108', customer: 'Dev Patel', part: 'tyres', months: 5, issue: 'tyre punctured', amount: 1800 },
  { id: 'WC-109', customer: 'Isha Bose', part: 'battery', months: 23, issue: 'range dropped to 10 km', amount: 18500 },
  { id: 'WC-110', customer: 'Karan Gill', part: 'motor', months: 6, issue: 'motor stopped after an unauthorised speed tune', amount: 21000 },
  { id: 'WC-111', customer: 'Nisha Menon', part: 'frame', months: 58, issue: 'crack near the bottom bracket', amount: 42000 },
  { id: 'WC-112', customer: 'Farhan Ali', part: 'battery', months: 25, issue: 'battery will not hold charge', amount: 18500 },
  { id: 'WC-113', customer: 'Pooja Reddy', part: 'motor', months: 9, issue: 'motor overheats', amount: 21000 },
  { id: 'WC-114', customer: 'Sahil Jain', part: 'chain', months: 7, issue: 'chain stretched', amount: 900 },
  { id: 'WC-115', customer: 'Tara Singh', part: 'battery', months: 2, issue: 'battery dead on arrival', amount: 18500 },
  { id: 'WC-116', customer: 'Manav Joshi', part: 'frame', months: 40, issue: 'dropout cracked', amount: 42000 },
  { id: 'WC-117', customer: 'Riya Kapoor', part: 'motor', months: 19, issue: 'motor makes clicking sound', amount: 21000 },
  { id: 'WC-118', customer: 'Aditya Rao', part: 'battery', months: 13, issue: 'battery damaged in a crash', amount: 18500 },
  { id: 'WC-119', customer: 'Leela Thomas', part: 'motor', months: 1, issue: 'motor does not start', amount: 21000 },
  { id: 'WC-120', customer: 'Zoya Khan', part: 'frame', months: 22, issue: 'paint bubbling on the frame', amount: 42000 },
]);
