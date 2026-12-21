// Module 15 data: Acme Cycles' internal documents about its 2027 launches
// (GraphRAG and Agentic RAG). Twelve short documents written by different
// teams over three months: a launch plan, bills of materials, an inspection
// report, a supplier visit, status notes, a logistics note and a marketing
// calendar. Facts are spread across documents on purpose, and the same
// supplier is written three ways ("Sahyadri Metal Works", "Sahyadri Metals",
// "SMW"), as happens in real company documents.
//
// All invented: Acme Cycles, its projects, suppliers, people, labs and
// numbers are fictional. Place names (Pune, Satara, Hosur…) are only
// settings.
//
// `extraction` is what the course's SIMULATED extraction model returns for
// each document (entities with a type and short description, relations with
// a type and description). It was written by the course author to look like
// a careful extractor's output, including its habit of copying names exactly
// as each document writes them.

/** Entity types the extraction prompt asks for. */
export const ENTITY_TYPES = Object.freeze(['project', 'component', 'supplier', 'person', 'organisation', 'place', 'event']);

const e = (name, type, description) => Object.freeze({ name, type, description });
const r = (source, target, type, description) => Object.freeze({ source, target, type, description });
const doc = (id, title, team, date, text, entities, relations) => Object.freeze({ id, title, team, date, text, extraction: Object.freeze({ entities: Object.freeze(entities), relations: Object.freeze(relations) }) });

/** @type {readonly { id: string, title: string, team: string, date: string, text: string, extraction: { entities: readonly {name:string,type:string,description:string}[], relations: readonly {source:string,target:string,type:string,description:string}[] } }[]} */
export const LAUNCH_DOCS = Object.freeze([
  doc(
    'd01',
    'Launch plan 2027',
    'Product office',
    '2026-10-05',
    'Acme plans three launches in 2027. The Trail 500 Gen 2, led by Meera Iyer, is due in March. The City 3 Cargo, led by Vikram Rao, is due in May. The Kids 16, our first children\u2019s bike, is due in June. Each launch has a status review every Monday.',
    [
      e('Trail 500 Gen 2', 'project', 'Second generation of the Trail 500 e-MTB; launch due in March 2027.'),
      e('City 3 Cargo', 'project', 'Cargo version of the City 3 e-bike; launch due in May 2027.'),
      e('Kids 16', 'project', 'Acme\u2019s first children\u2019s bike; launch due in June 2027.'),
      e('Meera Iyer', 'person', 'Leads the Trail 500 Gen 2 launch.'),
      e('Vikram Rao', 'person', 'Leads the City 3 Cargo launch.'),
    ],
    [
      r('Meera Iyer', 'Trail 500 Gen 2', 'LEADS', 'Meera Iyer leads the Trail 500 Gen 2 launch, due in March 2027.'),
      r('Vikram Rao', 'City 3 Cargo', 'LEADS', 'Vikram Rao leads the City 3 Cargo launch, due in May 2027.'),
    ],
  ),
  doc(
    'd02',
    'Trail 500 Gen 2: bill of materials',
    'Engineering',
    '2026-10-12',
    'The Trail 500 Gen 2 keeps the 630 Wh battery pack but builds it from 21700 cells made by Volta Cells Pvt Ltd in Hosur. The brakes are a four-piston hydraulic set supplied by Nilgiri Brakes. The frame is carried over from the current Trail 500 and welded in Acme\u2019s Pune factory.',
    [
      e('Trail 500 Gen 2', 'project', 'Second-generation Trail 500.'),
      e('630 Wh battery pack', 'component', 'Battery pack of the Trail 500 Gen 2, assembled by Acme.'),
      e('21700 cells', 'component', 'Battery cells used to build the 630 Wh pack.'),
      e('Volta Cells Pvt Ltd', 'supplier', 'Makes 21700 battery cells in Hosur.'),
      e('Hydraulic brake set', 'component', 'Four-piston hydraulic brakes for the Trail 500 Gen 2.'),
      e('Nilgiri Brakes', 'supplier', 'Supplies the hydraulic brake set.'),
      e('Trail frame', 'component', 'Frame carried over from the current Trail 500.'),
      e('Acme Pune factory', 'place', 'Acme\u2019s own factory in Pune.'),
    ],
    [
      r('Trail 500 Gen 2', '630 Wh battery pack', 'USES', 'The Trail 500 Gen 2 uses the 630 Wh battery pack.'),
      r('630 Wh battery pack', '21700 cells', 'CONTAINS', 'The 630 Wh battery pack is built from 21700 cells.'),
      r('Volta Cells Pvt Ltd', '21700 cells', 'SUPPLIES', 'Volta Cells Pvt Ltd makes the 21700 cells in Hosur.'),
      r('Trail 500 Gen 2', 'Hydraulic brake set', 'USES', 'The Trail 500 Gen 2 uses a four-piston hydraulic brake set.'),
      r('Nilgiri Brakes', 'Hydraulic brake set', 'SUPPLIES', 'Nilgiri Brakes supplies the hydraulic brake set.'),
      r('Trail 500 Gen 2', 'Trail frame', 'USES', 'The Trail 500 Gen 2 carries over the current Trail frame.'),
      r('Acme Pune factory', 'Trail frame', 'MAKES', 'The Trail frame is welded in Acme\u2019s Pune factory.'),
    ],
  ),
  doc(
    'd03',
    'Incoming inspection report VC-118',
    'Quality',
    '2026-11-20',
    'Batch VC-118 from Volta: 9% of units measured below 95% of rated capacity, against our limit of 2%. The batch is rejected. Volta will ship a replacement batch in late January. Inspected by Farah Khan.',
    [
      e('Batch VC-118', 'event', 'A delivery batch from Volta, rejected at inspection: 9% of units below 95% of rated capacity (limit 2%).'),
      e('Volta', 'supplier', 'Supplier of batch VC-118; will ship a replacement batch in late January.'),
      e('Farah Khan', 'person', 'Quality inspector.'),
    ],
    [
      r('Volta', 'Batch VC-118', 'SHIPPED', 'Volta shipped batch VC-118, which failed inspection: 9% of units below 95% of rated capacity against a 2% limit.'),
      r('Volta', 'Batch VC-118', 'REPLACES', 'Volta will ship a replacement for batch VC-118 in late January.'),
      r('Farah Khan', 'Batch VC-118', 'INSPECTED', 'Farah Khan inspected and rejected batch VC-118.'),
    ],
  ),
  doc(
    'd04',
    'Trail 500 Gen 2 status, 2 December',
    'Trail 500 Gen 2 team',
    '2026-12-02',
    'The launch is delayed from March to May 2027. We cannot assemble battery packs until replacement cells pass inspection. Brakes and frames are ready. Marketing has been asked to hold the March campaign. Meera Iyer',
    [
      e('Trail 500 Gen 2', 'project', 'Launch delayed from March to May 2027.'),
      e('630 Wh battery pack', 'component', 'Cannot be assembled until replacement cells pass inspection.'),
      e('Meera Iyer', 'person', 'Leads the Trail 500 Gen 2 launch.'),
    ],
    [
      r('Trail 500 Gen 2', '630 Wh battery pack', 'DELAYED_BY', 'The Trail 500 Gen 2 launch is delayed from March to May 2027 because battery packs cannot be assembled until replacement cells pass inspection.'),
      r('Meera Iyer', 'Trail 500 Gen 2', 'REPORTED', 'Meera Iyer reported the move to May 2027 and asked marketing to hold the March campaign.'),
    ],
  ),
  doc(
    'd05',
    'City 3 Cargo: bill of materials',
    'Engineering',
    '2026-10-14',
    'The City 3 Cargo uses a longer aluminium cargo frame from Sahyadri Metal Works in Satara and a 250 W rear hub motor from Deccan Drives Ltd in Aurangabad. The battery is the current City 3 pack, assembled in Pune.',
    [
      e('City 3 Cargo', 'project', 'Cargo version of the City 3.'),
      e('Cargo frame', 'component', 'Longer aluminium frame for the City 3 Cargo.'),
      e('Sahyadri Metal Works', 'supplier', 'Frame maker in Satara.'),
      e('Rear hub motor', 'component', '250 W rear hub motor.'),
      e('Deccan Drives Ltd', 'supplier', 'Motor maker in Aurangabad.'),
      e('City 3 battery pack', 'component', 'The current City 3 battery pack.'),
      e('Acme Pune factory', 'place', 'Acme\u2019s own factory in Pune.'),
    ],
    [
      r('City 3 Cargo', 'Cargo frame', 'USES', 'The City 3 Cargo uses a longer aluminium cargo frame.'),
      r('Sahyadri Metal Works', 'Cargo frame', 'SUPPLIES', 'Sahyadri Metal Works makes the cargo frame in Satara.'),
      r('City 3 Cargo', 'Rear hub motor', 'USES', 'The City 3 Cargo uses a 250 W rear hub motor.'),
      r('Deccan Drives Ltd', 'Rear hub motor', 'SUPPLIES', 'Deccan Drives Ltd supplies the rear hub motor from Aurangabad.'),
      r('City 3 Cargo', 'City 3 battery pack', 'USES', 'The City 3 Cargo uses the current City 3 battery pack.'),
      r('Acme Pune factory', 'City 3 battery pack', 'MAKES', 'The City 3 battery pack is assembled in Acme\u2019s Pune factory.'),
    ],
  ),
  doc(
    'd06',
    'Supplier visit: Satara, 18 November',
    'Procurement',
    '2026-11-18',
    'Weld cracks were found on 14 of 60 pre-series cargo frames at SMW. Their welding line must be requalified, which takes about eight weeks. SMW is tooling up the Kids 16 frame on the same line. Visit by Rohan Desai.',
    [
      e('SMW', 'supplier', 'Frame maker visited in Satara; welding line must be requalified (about eight weeks).'),
      e('Cargo frame', 'component', 'Pre-series cargo frames: weld cracks on 14 of 60.'),
      e('Kids 16 frame', 'component', 'Being tooled up on the same welding line.'),
      e('Rohan Desai', 'person', 'Procurement; visited the supplier.'),
    ],
    [
      r('SMW', 'Cargo frame', 'MAKES', 'SMW makes the cargo frames; weld cracks were found on 14 of 60 pre-series frames and the welding line needs about eight weeks of requalification.'),
      r('SMW', 'Kids 16 frame', 'MAKES', 'SMW is tooling up the Kids 16 frame on the same welding line.'),
      r('Rohan Desai', 'SMW', 'VISITED', 'Rohan Desai visited SMW in Satara on 18 November.'),
    ],
  ),
  doc(
    'd07',
    'City 3 Cargo status, 25 November',
    'City 3 Cargo team',
    '2026-11-25',
    'The launch is delayed from May to July 2027 while frame welding is requalified. Motors from Deccan Drives arrived on time and passed testing. Vikram Rao',
    [
      e('City 3 Cargo', 'project', 'Launch delayed from May to July 2027.'),
      e('Cargo frame', 'component', 'Frame welding being requalified.'),
      e('Deccan Drives', 'supplier', 'Motors arrived on time and passed testing.'),
      e('Rear hub motor', 'component', 'Arrived on time and passed testing.'),
      e('Vikram Rao', 'person', 'Leads the City 3 Cargo launch.'),
    ],
    [
      r('City 3 Cargo', 'Cargo frame', 'DELAYED_BY', 'The City 3 Cargo launch is delayed from May to July 2027 while frame welding is requalified.'),
      r('City 3 Cargo', 'Rear hub motor', 'USES', 'The City 3 Cargo\u2019s motors come from Deccan Drives.'),
      r('Deccan Drives', 'Rear hub motor', 'SUPPLIES', 'Motors from Deccan Drives arrived on time and passed testing.'),
      r('Vikram Rao', 'City 3 Cargo', 'REPORTED', 'Vikram Rao reported the delay to July 2027.'),
    ],
  ),
  doc(
    'd08',
    'Kids 16: bill of materials',
    'Engineering',
    '2026-10-20',
    'The Kids 16 uses a steel frame from Sahyadri Metals, a moulded saddle and chain guard from Konkan Plastics in Ratnagiri, and no motor. Anjali Menon leads the launch.',
    [
      e('Kids 16', 'project', 'Children\u2019s bike, no motor.'),
      e('Kids 16 frame', 'component', 'Steel frame for the Kids 16.'),
      e('Sahyadri Metals', 'supplier', 'Supplies the Kids 16 steel frame.'),
      e('Saddle and chain guard', 'component', 'Moulded plastic parts for the Kids 16.'),
      e('Konkan Plastics', 'supplier', 'Plastics maker in Ratnagiri.'),
      e('Anjali Menon', 'person', 'Leads the Kids 16 launch.'),
    ],
    [
      r('Kids 16', 'Kids 16 frame', 'USES', 'The Kids 16 uses a steel frame.'),
      r('Sahyadri Metals', 'Kids 16 frame', 'SUPPLIES', 'Sahyadri Metals supplies the Kids 16 steel frame.'),
      r('Kids 16', 'Saddle and chain guard', 'USES', 'The Kids 16 uses a moulded saddle and chain guard.'),
      r('Konkan Plastics', 'Saddle and chain guard', 'SUPPLIES', 'Konkan Plastics supplies the saddle and chain guard from Ratnagiri.'),
      r('Anjali Menon', 'Kids 16', 'LEADS', 'Anjali Menon leads the Kids 16 launch.'),
    ],
  ),
  doc(
    'd09',
    'Kids 16 status, 1 December',
    'Kids 16 team',
    '2026-12-01',
    'On track for June. Before sale, the Kids 16 must pass the children\u2019s bicycle safety test. The only accredited lab nearby, Shivneri Test Labs, has its first free slot in April, which leaves no time for a second attempt. Anjali Menon',
    [
      e('Kids 16', 'project', 'On track for June 2027; must pass the children\u2019s bicycle safety test before sale.'),
      e('Shivneri Test Labs', 'organisation', 'The only accredited safety-test lab nearby; first free slot in April.'),
      e('Anjali Menon', 'person', 'Leads the Kids 16 launch.'),
    ],
    [
      r('Kids 16', 'Shivneri Test Labs', 'TESTED_BY', 'The Kids 16 must pass the children\u2019s bicycle safety test; Shivneri Test Labs\u2019 first free slot is in April, leaving no time for a second attempt before the June launch.'),
      r('Anjali Menon', 'Kids 16', 'REPORTED', 'Anjali Menon reported the Kids 16 on track for June.'),
    ],
  ),
  doc(
    'd10',
    'Logistics note: monsoon and imports',
    'Logistics',
    '2026-09-30',
    'Cells from Volta Cells come by road from Hosur and are not affected by the monsoon. Brake rotors for Nilgiri Brakes are imported by sea; last monsoon, port congestion added two weeks to their deliveries. Nilgiri Brakes holds four weeks of rotor stock.',
    [
      e('Volta Cells', 'supplier', 'Ships cells by road from Hosur; not affected by the monsoon.'),
      e('Nilgiri Brakes', 'supplier', 'Imports brake rotors by sea; holds four weeks of rotor stock.'),
      e('Brake rotors', 'component', 'Imported by sea for Nilgiri Brakes.'),
      e('Monsoon port congestion', 'event', 'Added two weeks to sea deliveries last monsoon.'),
    ],
    [
      r('Nilgiri Brakes', 'Brake rotors', 'IMPORTS', 'Nilgiri Brakes imports brake rotors by sea and holds four weeks of rotor stock.'),
      r('Brake rotors', 'Monsoon port congestion', 'AT_RISK_FROM', 'Last monsoon, port congestion added two weeks to brake rotor deliveries.'),
      r('Volta Cells', 'Monsoon port congestion', 'NOT_AFFECTED_BY', 'Cells from Volta Cells come by road from Hosur and are not affected by the monsoon.'),
    ],
  ),
  doc(
    'd11',
    'Supplier list (procurement system export)',
    'Procurement',
    '2026-11-02',
    'Approved suppliers for 2027 launches: Volta Cells Pvt Ltd (cells), Nilgiri Brakes (brakes), Sahyadri Metal Works (frames), Deccan Drives Ltd (motors), Konkan Plastics (plastic parts). Contracts are reviewed every year in November.',
    [
      e('Volta Cells Pvt Ltd', 'supplier', 'Approved supplier of cells.'),
      e('Nilgiri Brakes', 'supplier', 'Approved supplier of brakes.'),
      e('Sahyadri Metal Works', 'supplier', 'Approved supplier of frames.'),
      e('Deccan Drives Ltd', 'supplier', 'Approved supplier of motors.'),
      e('Konkan Plastics', 'supplier', 'Approved supplier of plastic parts.'),
    ],
    [],
  ),
  doc(
    'd12',
    'Marketing calendar 2027',
    'Marketing',
    '2026-11-01',
    'March: Trail 500 Gen 2 launch campaign with dealer demo days in Pune and Bengaluru. May: City 3 Cargo launch with two delivery-company partners. June: Kids 16 back-to-school campaign. All launch dates follow the product office\u2019s plan.',
    [
      e('Trail 500 Gen 2', 'project', 'Launch campaign planned for March.'),
      e('City 3 Cargo', 'project', 'Launch planned for May with two delivery-company partners.'),
      e('Kids 16', 'project', 'Back-to-school campaign in June.'),
    ],
    [],
  ),
]);

/** Names written differently for the same thing, as the documents write them (the answer key for entity resolution). */
export const SAME_THING = Object.freeze([
  Object.freeze(['Volta Cells Pvt Ltd', 'Volta', 'Volta Cells']),
  Object.freeze(['Sahyadri Metal Works', 'Sahyadri Metals', 'SMW']),
  Object.freeze(['Deccan Drives Ltd', 'Deccan Drives']),
]);

/**
 * The GraphRAG questions with their answer keys, written by the course
 * author from the documents. `kind`: local (about named things, needing
 * facts from several documents), global (about the whole collection) or
 * simple (one document answers it).
 */
export const GRAPH_QUESTIONS = Object.freeze([
  Object.freeze({
    id: 'gq-suppliers',
    kind: 'local',
    question: 'Which suppliers are connected to delayed projects?',
    answerKey: 'Two projects are delayed. Trail 500 Gen 2 (March to May) uses cells from Volta Cells, whose batch failed inspection, and brakes from Nilgiri Brakes. City 3 Cargo (May to July) uses frames from Sahyadri Metal Works, whose welding line is being requalified, and motors from Deccan Drives.',
    expect: Object.freeze(['Volta Cells Pvt Ltd', 'Nilgiri Brakes', 'Sahyadri Metal Works', 'Deccan Drives Ltd']),
    causes: Object.freeze(['Volta Cells Pvt Ltd', 'Sahyadri Metal Works']),
  }),
  Object.freeze({
    id: 'gq-sahyadri',
    kind: 'local',
    question: 'Which launches depend on Sahyadri Metal Works?',
    answerKey: 'City 3 Cargo (cargo frame) and Kids 16 (steel frame, tooled up on the same welding line that is being requalified).',
    expect: Object.freeze(['City 3 Cargo', 'Kids 16']),
  }),
  Object.freeze({
    id: 'gq-risks',
    kind: 'global',
    question: 'What are the main risks to Acme\u2019s 2027 launches?',
    answerKey: 'Five: rejected cells from Volta (Trail 500 Gen 2 moved to May); weld cracks at Sahyadri Metal Works (City 3 Cargo moved to July); the Kids 16 frame is on the same welding line; the Kids 16 safety test has one April slot and no time to retest; and imported brake rotors can be held up by monsoon port congestion.',
  }),
  Object.freeze({
    id: 'gq-kids-date',
    kind: 'simple',
    question: 'When is the Kids 16 due to launch?',
    answerKey: 'June 2027 (and it is on track).',
    expect: Object.freeze(['June']),
  }),
]);

/** The five risk themes of the global question, with the words that show an answer covers each. */
export const RISK_THEMES = Object.freeze([
  Object.freeze({ id: 'cells', label: 'Rejected battery cells (Volta, Trail 500 Gen 2)', pattern: 'VC-118|capacity|replacement cells|replacement batch' }),
  Object.freeze({ id: 'welding', label: 'Weld cracks at the frame supplier (City 3 Cargo)', pattern: 'weld cracks|frame welding|requalif' }),
  Object.freeze({ id: 'shared-line', label: 'Kids 16 frame on the same welding line', pattern: 'same (welding )?line' }),
  Object.freeze({ id: 'safety-test', label: 'Kids 16 safety test: one slot, no retest', pattern: 'safety test|second attempt|free slot' }),
  Object.freeze({ id: 'monsoon', label: 'Brake rotors held up by monsoon port congestion', pattern: 'port congestion' }),
]);
