// Import, clean, merge and rules (PRD 9.3 steps 1 to 7, 9.5, 17.3).
// Works in the browser and in Node. Pass in the SheetJS library as XLSX.

export const FILES = {
  meta: 'meta_lead_ads_export.csv',
  google: 'google_ads_lead_form_export.csv',
  web: 'website_and_portal_inquiries.xlsx',
  call: 'call_log_virtual_numbers.csv',
  instagram: 'instagram_dms.json',
};
const PAGE = 'sampada.developers';

export function cleanPhone(raw) {
  let s = String(raw ?? '').replace(/^p:/i, '').trim();
  if (!s) return { digits: '', key: '', status: 'missing' };
  const intl = s.startsWith('+') && !s.startsWith('+91');
  let d = s.replace(/\D/g, '');
  if (!intl) {
    if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
    if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  }
  const bad = intl ? d.length < 9 || d.length > 14
    : d.length !== 10 || !/^[6-9]/.test(d) || /(\d)\1{6,}/.test(d) || d === '9876543210';
  return { digits: d, key: bad ? '' : d.slice(-10), status: bad ? 'fake' : 'ok' };
}

export function projectFrom(text) {
  const t = String(text ?? '').toLowerCase();
  if (/skyline|\bsky\b/.test(t)) return 'Skyline';
  if (/vatika/.test(t)) return 'Vatika';
  if (/biz ?hub|business hub/.test(t)) return 'Business Hub';
  if (/aangan/.test(t)) return 'Aangan';
  if (/residency/.test(t)) return 'Residency';
  if (/sampada square/.test(t)) return 'Square';
  return null;
}

// Returns {min,max} in lakh, or null.
export function parseBudget(text) {
  const t = String(text ?? '').toLowerCase().replace(/,/g, '');
  const lakh = (n, unit) => (/^cr/.test(unit) ? n * 100 : n);
  const U = '(cr(?:ore)?|lakh|lac|l)\\b';
  let m = t.match(new RegExp(`(\\d+(?:\\.\\d+)?)\\s*(${U.slice(1, -3)})?\\s*(?:-|to)\\s*(\\d+(?:\\.\\d+)?)\\s*${U}`));
  if (m) return { min: lakh(+m[1], m[2] || m[4]), max: lakh(+m[3], m[4]) };
  m = t.match(new RegExp(`(\\d+(?:\\.\\d+)?)\\s*${U}`));
  if (!m) return null;
  const v = lakh(+m[1], m[2]);
  if (/under|below|within/.test(t)) return { min: 0, max: v };
  if (/above|over/.test(t)) return { min: v, max: null };
  return { min: v, max: v };
}

const pad = (n) => String(n).padStart(2, '0');
const MONTHS = { oct: 10, nov: 11, dec: 12 };
function isoFromSheet(v, month) {
  const s = String(v ?? '').trim();
  let m = s.match(/^(\d{1,2})[\/.](\d{1,2})/);
  if (m) return `2026-${pad(m[2])}-${pad(m[1])}T12:00:00`;
  m = s.match(/^(\d{1,2})-([A-Za-z]{3})/);
  if (m) return `2026-${pad(MONTHS[m[2].toLowerCase()])}-${pad(m[1])}T12:00:00`;
  return `2026-${pad(month)}-01T12:00:00`;
}

const record = (o) => ({
  channel: '', row: '', arrived: '', name: '', phone: cleanPhone(''), email: '', handle: '',
  campaign: '', project: null, budget: null, budgetText: '', config: '', message: '',
  callStatus: '', voicemail: false, existingOwner: '', remark: '', ...o,
});

function rows(XLSX, data) {
  const wb = XLSX.read(data, { type: typeof data === 'string' ? 'string' : 'array', raw: true });
  return wb.SheetNames.map((n) => [n, XLSX.utils.sheet_to_json(wb.Sheets[n], { defval: '', raw: false })]);
}

// inputs: CSV and JSON as text, the xlsx as an ArrayBuffer or Uint8Array.
export function importAll(XLSX, inputs) {
  const out = [];
  // Any channel file may be left out.
  if (inputs.meta) rows(XLSX, inputs.meta)[0][1].forEach((r, i) => {
    const b = r['what_is_your_budget?'];
    out.push(record({
      channel: 'Meta', row: i + 2, arrived: String(r.created_time).slice(0, 19),
      name: r.full_name, phone: cleanPhone(r.phone_number), email: r.email, campaign: r.campaign_name,
      project: projectFrom(r['which_project_are_you_interested_in?']) || projectFrom(r.form_name),
      budgetText: b, budget: parseBudget(b), config: r['which_configuration_are_you_looking_for?'],
    }));
  });
  if (inputs.google) rows(XLSX, inputs.google)[0][1].forEach((r, i) => out.push(record({
    channel: 'Google', row: i + 2, arrived: String(r['Submission time']).replace(' ', 'T'),
    name: r['Full name'], phone: cleanPhone(r['Phone number']), email: r.Email, campaign: r.Campaign,
    project: projectFrom(r.Project) || projectFrom(r['Lead form']), budgetText: r.Budget,
    budget: parseBudget(r.Budget), config: r.Configuration,
  })));
  for (const [tab, list] of inputs.web ? rows(XLSX, inputs.web) : []) {
    list.forEach((r, i) => out.push(record({
      channel: 'Web or portal', row: `${tab} ${i + 2}`, arrived: isoFromSheet(r.Date, MONTHS[tab.toLowerCase()]),
      name: r.Name, phone: cleanPhone(r.Mobile), email: r.Email, campaign: r.Source,
      project: projectFrom(r.Project), message: r.Message, budget: parseBudget(r.Message),
      existingOwner: r['Assigned To'], callStatus: r.Status, remark: r.Remarks,
    })));
  }
  if (inputs.call) rows(XLSX, inputs.call)[0][1].forEach((r, i) => {
    const m = String(r.start_time).match(/(\d\d)-(\d\d)-(\d{4}) (.*)/);
    out.push(record({
      channel: 'Call', row: i + 2, arrived: m ? `${m[3]}-${m[2]}-${m[1]}T${m[4]}` : '',
      phone: cleanPhone(r.caller_number), campaign: r.number_label,
      project: projectFrom(r.number_label), callStatus: r.status,
      message: r.agent_notes, budget: parseBudget(r.agent_notes),
    }));
  });
  if (inputs.instagram) JSON.parse(inputs.instagram).conversations.forEach((c, i) => {
    const who = c.participants.find((p) => p.username !== PAGE) || {};
    const mine = c.messages.filter((m) => m.sender_name !== PAGE).sort((a, b) => a.timestamp_ms - b.timestamp_ms);
    const text = mine.map((m) => m.content || '').filter(Boolean).join(' | ');
    const found = text.match(/\+\d{9,14}|\b[6-9]\d{9}\b/);
    const t = mine[0]?.timestamp_ms;
    out.push(record({
      channel: 'Instagram', row: i + 1, arrived: t ? new Date(t + 19800000).toISOString().slice(0, 19) : '',
      name: c.title, handle: who.username || '', phone: cleanPhone(found?.[0]), message: text,
      project: projectFrom(text), budget: parseBudget(text),
    }));
  });
  return out;
}

const normName = (s) => String(s ?? '').toLowerCase().split(/\s+-\s+/)[0].replace(/[^\p{L} ]/gu, ' ').trim().split(/\s+/).filter(Boolean);

// Sure match: same phone or same Instagram handle. Unsure: same first and last name, same project.
export function merge(records) {
  const parent = records.map((_, i) => i);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const seen = new Map();
  records.forEach((r, i) => {
    for (const k of [r.phone.key && `p:${r.phone.key}`, r.handle && `h:${r.handle}`].filter(Boolean)) {
      if (seen.has(k)) parent[find(i)] = find(seen.get(k));
      else seen.set(k, i);
    }
  });
  const groups = new Map();
  records.forEach((r, i) => {
    const g = find(i);
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(r);
  });
  const leads = [...groups.values()]
    .map((touches) => touches.sort((a, b) => a.arrived.localeCompare(b.arrived)))
    .sort((a, b) => a[0].arrived.localeCompare(b[0].arrived))
    .map((touches, i) => buildLead(`L-${String(i + 1).padStart(4, '0')}`, touches));

  const byName = new Map();
  const unsure = [];
  for (const lead of leads) {
    const n = normName(lead.name);
    if (lead.name === 'Unknown caller' || n.length < 2 || n.at(-1).length < 2 || !lead.project) continue;
    const k = `${n[0]} ${n.at(-1)}|${lead.project}`;
    if (byName.has(k)) unsure.push({ a: byName.get(k), b: lead.id, why: 'Similar name and same project, different or missing phone' });
    else byName.set(k, lead.id);
  }
  return { leads, unsure };
}

function buildLead(id, touches) {
  const last = (f) => [...touches].reverse().map(f).find(Boolean);
  const okPhone = last((t) => t.phone.status === 'ok' && t.phone);
  const anyPhone = last((t) => t.phone.status === 'fake' && t.phone);
  return {
    id, touches,
    arrived: touches[0].arrived,
    latest: touches.at(-1).arrived,
    name: last((t) => normName(t.name).length >= 2 && t.name) || last((t) => t.name) || 'Unknown caller',
    phone: okPhone || anyPhone || cleanPhone(''),
    email: last((t) => t.email) || '',
    handle: last((t) => t.handle) || '',
    channels: [...new Set(touches.map((t) => t.channel))],
    project: last((t) => t.project) || null,
    budget: last((t) => t.budget) || null,
    budgetText: last((t) => t.budgetText) || '',
    config: last((t) => t.config) || '',
    message: [...new Set(touches.map((t) => t.message).filter((m) => m && m !== '.'))].join(' | '),
    existingOwner: last((t) => t.existingOwner) || '',
    missedCall: touches.some((t) => t.channel === 'Call' && /missed|no answer|busy/i.test(t.callStatus)),
  };
}

// Signals are hints for the model. A word alone never marks a lead as junk (PRD 9.5).
const SIGNALS = {
  broker: /broker|channel partner|\bcp\b|commission|brokerage|i have clients/i,
  vendor: /vendor|supplier|manufacturer|empanel|loan at|followers|drone|collab|promote your|digital marketing|marketing call|loan agent/i,
  job: /\bjob\b|vacancy|resume/i,
  rental: /\brent\b|lease/i,
  elsewhere: /gandhinagar|vadodara|vastral|nikol|plot|tenement|bungalow/i,
  notNow: /next year|not now|not urgent|after \d+ months|just exploring|just checking|will decide/i,
  removal: /by mistake|remove me|please remove|pls remove|unsubscribe|\bstop\b/i,
};

export function applyRules(lead) {
  const signals = Object.keys(SIGNALS).filter((k) => SIGNALS[k].test(lead.message));
  const hasSomething = Boolean(lead.message || lead.budget || lead.project || lead.config);
  const reachableOtherWay = Boolean(lead.email || lead.handle);
  let result = null; // null means the model must read it
  const testLead = lead.touches.every((t) => /test lead: dummy data/i.test(t.name));
  const unreachable = lead.phone.status === 'fake' && !reachableOtherWay;
  // A clear removal request stops the flow. A single word such as stop is only a signal for the model.
  const optOut = /remove me|(please|pls) remove|unsubscribe/i.test(lead.message) || /by mistake[^|]*remove/i.test(lead.message);
  if (optOut) {
    result = { group: 'Likely junk', priority: null, needs_review: 'no', lead_type: 'accidental', decidedBy: 'rules', reason: 'Asked to be removed, so contact stops' };
  } else if (testLead || unreachable) {
    result = { group: 'Likely junk', priority: null, needs_review: 'no', lead_type: 'accidental', decidedBy: 'rules',
      reason: testLead ? 'Test entry from the ad form, not a real person' : 'Fake number and no other way to reach them' };
    if (!testLead) result.lead_type = null;
  } else if (!hasSomething) {
    if (lead.phone.status === 'ok' || reachableOtherWay) {
      result = { group: 'Genuine', priority: 'Cold', reason: lead.missedCall ? 'Missed call, nothing else known yet' : 'Valid contact, nothing else known yet' };
    } else {
      result = { group: 'Likely junk', priority: null, reason: 'No usable number and nothing else to go on' };
    }
    Object.assign(result, { needs_review: 'no', lead_type: result.group === 'Genuine' ? 'buyer' : null, decidedBy: 'rules' });
  }
  return { ...lead, signals, removalRequested: signals.includes('removal'), callback: lead.missedCall, result };
}

export function run(XLSX, inputs) {
  const records = importAll(XLSX, inputs);
  const { leads, unsure } = merge(records);
  return { records, leads: leads.map(applyRules), unsure };
}
