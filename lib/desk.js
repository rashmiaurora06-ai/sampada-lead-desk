// Owners, due times, user actions and the channel report (PRD 9.5, 17.1). No screen code here.
import { cleanPhone, projectFrom } from './pipeline.js';

export const TEAM = ['Hiral', 'Kunal', 'Mehul', 'Pooja', 'Arif'];
export const TODAY = '2026-12-05';
const RANK = { Hot: 0, Warm: 1, Cold: 2 };

// Within 1 hour in office hours (10am to 7pm), otherwise by 11am the next day.
export function dueTime(arrived) {
  const [day, time = '12:00:00'] = arrived.split('T');
  const [h, m] = time.split(':').map(Number);
  const mins = h * 60 + m;
  const d = new Date(`${day}T00:00:00Z`);
  if (mins >= 600 && mins < 1140) d.setUTCMinutes(mins + 60);
  else d.setUTCMinutes((mins < 600 ? 0 : 1440) + 660);
  return d.toISOString().slice(0, 16);
}

export const rank = (l) => (l.result?.group === 'Genuine' ? RANK[l.result.priority] ?? 2 : l.result ? 4 : 3);
export const byUrgency = (a, b) => rank(a) - rank(b) || a.arrived.localeCompare(b.arrived);

const clone = (l) => ({ ...l, result: l.result && { ...l.result }, history: [...(l.history || [])], outcomes: [...(l.outcomes || [])] });

function combine(a, b) {
  const touches = [...a.touches, ...b.touches].sort((x, y) => x.arrived.localeCompare(y.arrived));
  return {
    ...a, touches, arrived: touches[0].arrived, latest: touches.at(-1).arrived,
    channels: [...new Set(touches.map((t) => t.channel))],
    project: a.project || b.project, budget: a.budget || b.budget, email: a.email || b.email, handle: a.handle || b.handle,
    message: [a.message, b.message].filter(Boolean).join(' | '),
    phone: a.phone.status === 'ok' ? a.phone : b.phone,
    missedCall: a.missedCall || b.missedCall,
  };
}

// Rebuilds the current state: base leads, then each logged action in order.
export function deskState(base, unsure, actions = []) {
  const map = new Map(base.map((l) => [l.id, clone(l)]));
  const rejected = new Set();
  const bookings = new Map();
  const removed = new Set();
  for (const a of actions) {
    const lead = map.get(a.id);
    const note = (text) => lead.history.push({ at: a.at, by: a.by, text });
    if (a.type === 'booking') { bookings.set(a.booking, a.id); continue; }
    if (a.type === 'rejectMerge') { rejected.add(`${a.id}+${a.other}`); continue; }
    if (!lead) continue;
    if (a.type === 'override') {
      const before = lead.result?.group || 'Unscored';
      delete lead.result?.reason_gu; delete lead.result?.reason_hi;
      lead.result = { ...(lead.result || {}), group: a.group, priority: a.group === 'Genuine' ? a.priority || 'Warm' : null, needs_review: 'no', reason: `Changed by ${a.by}: ${a.why}`, decidedBy: 'person' };
      note(`Changed ${before} to ${a.group}${lead.result.priority ? ' ' + lead.result.priority : ''}. Reason: ${a.why}`);
    } else if (a.type === 'outcome') { lead.outcomes.push(a); note(`Outcome: ${a.outcome}${a.date ? ' on ' + a.date : ''}${a.note ? '. Note: ' + a.note : ''}`); }
    else if (a.type === 'confirmJunk') { lead.junkConfirmed = true; note('Confirmed as junk'); }
    else if (a.type === 'remove') { removed.add(a.id); map.delete(a.id); }
    else if (a.type === 'merge') {
      const other = map.get(a.other);
      if (!other || a.other === a.id) continue;
      const merged = combine(lead, other);
      merged.history.push(...other.history, { at: a.at, by: a.by, text: `Merged with ${a.other}` });
      merged.outcomes.push(...other.outcomes);
      map.set(a.id, merged); map.delete(a.other);
    } else if (a.type === 'split' && lead.touches.length > 1) {
      map.delete(a.id);
      lead.touches.forEach((t, i) => {
        const id = `${a.id}-${i + 1}`;
        map.set(id, { ...lead, id, touches: [t], arrived: t.arrived, latest: t.arrived, name: t.name || lead.name, phone: t.phone, email: t.email, handle: t.handle, channels: [t.channel], project: t.project, budget: t.budget, message: t.message, missedCall: false, result: null, history: [{ at: a.at, by: a.by, text: `Split from ${a.id}` }], outcomes: [] });
      });
    }
  }
  const leads = [...map.values()];
  // Owner: a repeat buyer keeps the existing one. Others go round robin in arrival order. The order does not
  // depend on the AI result, so reading more leads never moves a lead from one salesperson to another.
  let next = 0;
  for (const l of [...leads].sort((a, b) => a.arrived.localeCompare(b.arrived) || a.id.localeCompare(b.id))) {
    l.due = dueTime(l.latest);
    // A junk lead still uses its turn, so later leads keep their owner.
    const turn = TEAM.includes(l.existingOwner) ? l.existingOwner : TEAM[next++ % TEAM.length];
    if (l.result?.group === 'Likely junk') { l.owner = ''; continue; }
    l.owner = turn;
    if (l.result?.group === 'Not now' && !l.followUp) {
      const d = new Date(l.latest); d.setDate(d.getDate() + 60);
      l.followUp = d.toISOString().slice(0, 10);
    }
  }
  const openUnsure = unsure.filter((u) => map.has(u.a) && map.has(u.b) && !rejected.has(`${u.a}+${u.b}`));
  return { leads: leads.sort(byUrgency), unsure: openUnsure, bookings, removed };
}

export function parseBookings(XLSX, data) {
  const wb = XLSX.read(data, { type: 'array', raw: true });
  return XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: '', raw: false }).map((r) => ({
    no: r['Booking No.'], date: String(r['Booking Date']).split('-').reverse().join('-'), name: r['Buyer Name (as per KYC)'],
    phone: cleanPhone(r.Mobile), project: projectFrom(r.Project), source: r['Source (as told by customer)'],
  }));
}

// Suggests a lead for a booking. The sales head confirms it.
export function suggestMatch(booking, leads) {
  const phone = leads.find((l) => booking.phone.key && l.touches.some((t) => t.phone.key === booking.phone.key));
  if (phone) return { lead: phone, why: 'same phone' };
  const words = booking.name.toLowerCase().replace(/(bhai|ben|kumar)\b/g, '').split(/\s+/);
  const first = words[0], last = words.at(-1);
  const named = leads.filter((l) => l.project === booking.project && l.name.toLowerCase().startsWith(first) && l.name.toLowerCase().includes(last));
  return named.length === 1 ? { lead: named[0], why: 'similar name and same project' } : null;
}

const hoarding = (t) => (t.channel === 'Call' ? t.campaign : null);
export const DIMENSIONS = { Channel: (t) => t.channel, Campaign: (t) => (t.channel === 'Call' ? null : t.campaign), 'Hoarding or board number': hoarding, Project: (t) => t.project };

// Each lead counts once, under its first touch in the date range.
export function report(state, dimension, from, to) {
  const rows = new Map();
  const booked = new Set(state.bookings.values());
  for (const l of state.leads) {
    const t = l.touches.find((x) => x.arrived.slice(0, 10) >= from && x.arrived.slice(0, 10) <= to && DIMENSIONS[dimension](x));
    if (!t) continue;
    const key = DIMENSIONS[dimension](t);
    const r = rows.get(key) || { key, leads: 0, scored: 0, genuine: 0, visits: 0, bookings: 0 };
    r.leads++;
    if (l.result) r.scored++;
    if (l.result?.group === 'Genuine') r.genuine++;
    if (l.outcomes.some((o) => /visit/i.test(o.outcome)) || l.touches.some((x) => /visit/i.test(x.callStatus))) r.visits++;
    if (booked.has(l.id)) r.bookings++;
    rows.set(key, r);
  }
  return [...rows.values()].sort((a, b) => b.leads - a.leads);
}
