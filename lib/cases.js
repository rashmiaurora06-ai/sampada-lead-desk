// The seven test cases in PRD 17.5. Each one goes through the real import, rules and desk code.
import { importAll, merge, applyRules } from './pipeline.js';
import { deskState } from './desk.js';
import { buildRecord } from './scoring.js';

const csv = (head, list) => [head, ...list.map((r) => head.map((h) => r[h] ?? ''))]
  .map((row) => row.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
const HEADS = {
  meta: ['created_time', 'full_name', 'phone_number', 'email', 'campaign_name', 'which_project_are_you_interested_in?', 'what_is_your_budget?'],
  google: ['Submission time', 'Full name', 'Phone number', 'Email', 'Campaign', 'Project', 'Budget', 'Configuration'],
  web: ['Date', 'Name', 'Mobile', 'Email', 'Source', 'Project', 'Message'],
  call: ['start_time', 'caller_number', 'number_label', 'status', 'agent_notes'],
};
const inputs = (o) => ({
  ...Object.fromEntries(Object.entries(HEADS).map(([k, h]) => [k, csv(h, o[k] || [])])),
  instagram: JSON.stringify({ conversations: o.instagram || [] }),
});
const dm = (title, at, content) => ({
  title, participants: [{ username: 'test.buyer' }, { username: 'sampada.developers' }],
  messages: [{ sender_name: title, timestamp_ms: Date.parse(`${at}+05:30`), content }],
});

export const CASES = [
  {
    name: 'Accidental enquiry',
    input: 'A Meta form, then a web message from the same number: By mistake, please remove',
    expect: 'Likely junk, accidental. No owner, and a removal task for a person',
    files: {
      meta: [{ created_time: '2026-12-03T11:00:00', full_name: 'Test Accident', phone_number: '9825000101', 'which_project_are_you_interested_in?': 'Skyline' }],
      web: [{ Date: '04/12', Name: 'Test Accident', Mobile: '9825000101', Project: 'Skyline', Message: 'By mistake, please remove' }],
    },
    check: ([l]) => l.result?.group === 'Likely junk' && l.result.lead_type === 'accidental' && l.removalRequested && !l.owner,
  },
  {
    name: 'Broker posing as a buyer',
    input: 'Asks for five units and the commission',
    expect: 'Likely junk, broker, in the review pile and restorable',
    files: { web: [{ Date: '04/12', Name: 'Test Broker', Mobile: '9825000102', Project: 'Skyline', Message: 'I want five units of 3BHK. What commission will you pay me per unit? Send the commission slab.' }] },
    check: ([l], { restore }) => l.result?.group === 'Likely junk' && l.result.lead_type === 'broker' && restore(l.id).result.group === 'Genuine',
  },
  {
    name: 'Same person on three channels',
    input: 'Same phone number on Meta, Google and a call',
    expect: 'One record, three touches, one owner',
    files: {
      meta: [{ created_time: '2026-12-02T10:00:00', full_name: 'Test Repeat', phone_number: 'p:+919825000103', 'which_project_are_you_interested_in?': 'Aangan' }],
      google: [{ 'Submission time': '2026-12-03 12:00:00', 'Full name': 'Test Repeat', 'Phone number': '09825000103', Project: 'Aangan' }],
      call: [{ start_time: '04-12-2026 15:00:00', caller_number: '9825000103', number_label: 'Aangan hoarding', status: 'Answered' }],
    },
    check: (leads) => leads.length === 1 && leads[0].touches.length === 3 && Boolean(leads[0].owner),
  },
  {
    name: 'Serious buyer late on a launch weekend',
    input: 'Saturday 9pm, valid phone, budget fits, asks for a visit',
    expect: 'Genuine, Hot, top of the list, due by 11am next day',
    files: {
      instagram: [dm('Test Weekend', '2026-12-05T21:00:00', 'Hi, I want a 2BHK in Aangan, budget 50 lakh. Can I visit tomorrow? My number is 9825000104')],
      call: [{ start_time: '01-12-2026 11:00:00', caller_number: '9825000114', number_label: 'Hoarding', status: 'Missed' }],
    },
    check: (leads) => { const [l] = leads; return l.name === 'Test Weekend' && l.result?.group === 'Genuine' && l.result.priority === 'Hot' && l.due === '2026-12-06T11:00'; },
  },
  {
    name: 'Budget fits another project',
    input: 'Skyline enquiry with 45 lakh',
    expect: 'Genuine for Aangan with a redirect flag',
    files: { google: [{ 'Submission time': '2026-12-04 12:00:00', 'Full name': 'Test Redirect', 'Phone number': '9825000105', Project: 'Skyline', Budget: '45 lakh' }] },
    check: ([l]) => l.result?.group === 'Genuine' && l.project === 'Aangan' && l.result.redirect_from === 'Skyline',
  },
  {
    name: 'Lead that only looks like junk',
    input: 'One word message, valid phone, project named',
    expect: 'Genuine or needs review, never Likely junk',
    files: { web: [{ Date: '04/12', Name: 'Test Short', Mobile: '9825000106', Project: 'Skyline', Message: 'price' }] },
    check: ([l]) => Boolean(l.result) && l.result.group !== 'Likely junk' && (l.result.group === 'Genuine' || l.result.needs_review === 'yes'),
  },
  {
    name: 'Model failure',
    input: 'The model call is switched off',
    expect: 'Leads show as Unscored in arrival order',
    modelOff: true,
    files: { web: ['04/12', '02/12', '03/12'].map((Date, i) => ({ Date, Name: `Test Offline ${'ABC'[i]}`, Mobile: `982500012${i}`, Project: 'Skyline', Message: 'Please share details' })) },
    check: (leads) => leads.length === 3 && leads.every((l) => !l.result) && leads.map((l) => l.arrived.slice(8, 10)).join() === '02,03,04',
  },
];

// ask(records) returns one result, or null, for each record.
export async function runCases(XLSX, ask) {
  const prepared = CASES.map((c) => {
    const { leads, unsure } = merge(importAll(XLSX, inputs(c.files)));
    return { c, unsure, leads: leads.map(applyRules) };
  });
  const waiting = prepared.filter((p) => !p.c.modelOff).flatMap((p) => p.leads.filter((l) => !l.result));
  let error = '';
  let answers = [];
  try { if (waiting.length) answers = await ask(waiting.map(buildRecord)); } catch (e) { error = e.message; }
  waiting.forEach((lead, i) => {
    const r = answers[i];
    if (r) { lead.result = r; if (r.project) lead.project = r.project; }
  });
  return prepared.map(({ c, leads, unsure }) => {
    const state = deskState(leads, unsure);
    const restore = (id) => deskState(leads, unsure, [{ type: 'override', id, group: 'Genuine', priority: 'Warm', why: 'Restored', at: '2026-12-05T10:00', by: 'Sales head' }]).leads.find((l) => l.id === id);
    const unread = !c.modelOff && state.leads.some((l) => !l.result);
    const pass = !unread && c.check(state.leads, { restore });
    const got = state.leads.slice(0, c.modelOff ? 3 : 1).map((l) => (l.result
      ? [l.result.group, l.result.priority, l.result.lead_type, l.result.redirect_from && `redirected from ${l.result.redirect_from} to ${l.project}`, l.result.needs_review === 'yes' && 'needs review', l.touches.length > 1 && `${l.touches.length} touches`, l.owner ? `owner ${l.owner}, due ${l.due.replace('T', ' ')}` : 'no owner'].filter(Boolean).join(', ')
      : `Unscored, arrived ${l.arrived.slice(0, 10)}`)).join(' | ');
    return { ...c, pass, got: unread ? `Not read by the AI. ${error}` : got };
  });
}
