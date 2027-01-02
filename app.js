import { run, FILES } from './lib/pipeline.js';
import { TEAM, TODAY, DIMENSIONS, deskState, report, parseBookings, suggestMatch } from './lib/desk.js';
import { buildRecord, recordKey } from './lib/scoring.js';
import { loadScores, saveScore } from './lib/cache.js';

const OUTCOMES = ['No answer', 'Visit planned', 'Booking in progress', 'Booked', 'Not interested', 'Wrong number', 'Broker', 'Call back', 'Message sent, waiting for number'];
const WHY = ['Real buyer', 'Broker or vendor', 'Wrong or fake number', 'Budget or project fit', 'Buying later', 'Other'];
const RULE_TEXT = {
  'Asked to be removed, so contact stops': { gu: 'કાઢી નાખવા કહ્યું છે, તેથી સંપર્ક બંધ', hi: 'हटाने को कहा है, इसलिए संपर्क बंद' },
  'Test entry from the ad form, not a real person': { gu: 'જાહેરાત ફોર્મની ટેસ્ટ એન્ટ્રી, ખરી વ્યક્તિ નથી', hi: 'विज्ञापन फ़ॉर्म की टेस्ट एंट्री, कोई असली व्यक्ति नहीं' },
  'Fake number and no other way to reach them': { gu: 'ખોટો નંબર છે અને સંપર્કનો બીજો કોઈ રસ્તો નથી', hi: 'नंबर नकली है और संपर्क का कोई और तरीका नहीं' },
  'Missed call, nothing else known yet': { gu: 'મિસ્ડ કૉલ, હજુ બીજી કોઈ માહિતી નથી', hi: 'मिस्ड कॉल, अभी और कोई जानकारी नहीं' },
  'Valid contact, nothing else known yet': { gu: 'સંપર્ક સાચો છે, હજુ બીજી કોઈ માહિતી નથી', hi: 'संपर्क सही है, अभी और कोई जानकारी नहीं' },
  'No usable number and nothing else to go on': { gu: 'કોઈ ઉપયોગી નંબર નથી અને બીજી કોઈ માહિતી નથી', hi: 'कोई काम का नंबर नहीं और कोई जानकारी नहीं' },
};
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
// Numbers typed inside messages are cut to the last four digits as well.
const mask = (s) => String(s ?? '').replace(/\+?\d[\d\s-]{7,}\d/g, (m) => '••••' + m.replace(/\D/g, '').slice(-4)).replace(/\S+@\S+\.\w+/g, '(email)');
// The sales team needs the number to call. The owner view is read only, so it stays hidden there.
const dial = (d) => (/^[6-9]\d{9}$/.test(d) ? `+91 ${d.slice(0, 5)} ${d.slice(5)}` : d.length > 10 ? `+${d}` : d);
const phone = (p) => (p.digits ? `${role() === 'Owner' ? `••••${p.digits.slice(-4)}` : dial(p.digits)}${p.status === 'fake' ? ' (looks fake)' : ''}` : 'No number');
const when = (s) => (s ? s.slice(8, 10) + '/' + s.slice(5, 7) + ' ' + s.slice(11, 16) : '');

let data = null, bookings = [], actions = JSON.parse(safeGet('sld-actions') || '[]');
let ui = { tab: 'home', who: safeGet('sld-who') || '', skipped: [], view: '', loading: false, lead: null, page: {}, f: {}, open: {}, dim: 'Channel', from: '2026-10-05', to: TODAY, drafts: {} };
function safeGet(k) { try { return localStorage.getItem(k); } catch { return null; } }
function act(a) {
  actions.push({ ...a, at: `${TODAY}T${new Date().toTimeString().slice(0, 5)}`, by: role() });
  try { localStorage.setItem('sld-actions', JSON.stringify(actions)); } catch {}
  render();
}
const role = () => $('#role').value;
const isHead = () => role() === 'Sales head';
const readOnly = () => role() === 'Owner';
const toast = (t) => { const e = $('#toast'); e.textContent = t; e.style.display = 'block'; setTimeout(() => (e.style.display = 'none'), 2500); };

$('#role').innerHTML = [...TEAM, 'Sales head', 'Owner'].map((r) => `<option>${r}</option>`).join('');
$('#role').value = 'Sales head';
if (ui.who && [...TEAM, 'Sales head'].includes(ui.who)) $('#role').value = ui.who;
else ui.who = '';
// Picking a name is not a sign in. It only chooses whose work to show.
function pickWho(name) {
  ui.who = name; $('#role').value = name; ui.f = {}; ui.page = {}; ui.skipped = []; ui.view = ''; ui.lead = null; ui.tab = 'home';
  try { localStorage.setItem('sld-who', name); } catch {}
  render();
}
$('#role').onchange = () => {
  ui.f = {}; ui.lead = null; ui.tab = 'home'; ui.page = {}; ui.skipped = []; ui.view = '';
  if (role() !== 'Owner') { ui.who = role(); try { localStorage.setItem('sld-who', ui.who); } catch {} }
  render();
};
$('#lang').onchange = () => render();

const translated = (r, field) => r[`${field}_${$('#lang').value}`] || r[field];
const reason = (l) => (l.result ? RULE_TEXT[l.result.reason]?.[$('#lang').value] || translated(l.result, 'reason') : 'Unscored: the AI has not read this lead yet');
const badge = (l) => {
  const r = l.result;
  if (!r) return '<span class="tag">Unscored</span>';
  return `<span class="tag ${r.group === 'Likely junk' ? 'junk' : esc(r.priority || '')}">${esc(r.group)}${r.priority ? ' · ' + esc(r.priority) : ''}</span>${r.needs_review === 'yes' ? ' <span class="tag review">Needs review</span>' : ''}`;
};
const conf = (l) => (l.result?.confidence == null ? 'Not scored' : l.result.confidence >= 0.85 ? 'High' : l.result.confidence >= 0.75 ? 'Medium' : 'Low');
const card = (l, extra = '') => `<div class="card lead" data-open="${l.id}"><div class="row"><strong>${esc(l.name)}</strong>${badge(l)}${l.callback ? '<span class="tag">Call back</span>' : ''}${l.result?.redirect_from ? `<span class="tag">Redirected from ${esc(l.result.redirect_from)}</span>` : ''}<span class="muted">${l.id}</span></div>
<div>${esc(reason(l))}</div><div class="muted">${esc(l.project || 'Project not known')} · ${esc(mask(l.budgetText) || (l.budget ? `${l.budget.max ?? l.budget.min + '+'} lakh` : 'Budget not known'))} · ${esc(l.channels.join(', '))} · ${esc(phone(l.phone))}${l.owner ? ` · ${l.owner}, due ${when(l.due)}` : ''}${l.followUp ? ` · follow up ${l.followUp}` : ''}</div>${extra}</div>`;
// Fifteen rows to a page. Each table keeps its own page.
const PER_PAGE = 15;
const perPage = (key) => (key === 'tile' ? 10 : PER_PAGE); // the My day lists are shorter
const pageOf = (key, n) => Math.min(ui.page[key] || 0, Math.max(0, Math.ceil(n / perPage(key)) - 1));
const slice = (key, list) => { const p = pageOf(key, list.length); return list.slice(p * perPage(key), (p + 1) * perPage(key)); };
function pager(key, n) {
  const per = perPage(key);
  if (n <= per) return '';
  const p = pageOf(key, n), last = Math.ceil(n / per) - 1;
  const go = (to, label, off) => `<button data-page="${key}" data-to="${to}" ${off ? 'disabled' : ''}>${label}</button>`;
  return `<nav class="pager" aria-label="Pages">${go(0, 'First', p === 0)}${go(p - 1, 'Previous', p === 0)}<span>Rows ${p * per + 1} to ${Math.min(n, (p + 1) * per)} of ${n} · Page ${p + 1} of ${last + 1}</span>${go(p + 1, 'Next', p === last)}${go(last, 'Last', p === last)}</nav>`;
}
const options = (list, value, all) => `<option value="">${all}</option>` + list.map((o) => `<option ${o === value ? 'selected' : ''}>${esc(o)}</option>`).join('');

// Files picked on the start screen, kept until Next is pressed.
const chosen = new Map();
const chosenFor = (word) => [...chosen.keys()].some((n) => n.includes(word));
const NEXT_LABEL = 'Next: CRM AI filter';
const NEEDS_CHANNEL = 'Add at least one lead file first: Meta, Google, website, call log or Instagram. The booking register alone has bookings, not leads.';
const hasChannel = () => Object.keys(FILES).some((k) => chosenFor(k === 'web' ? 'website' : k === 'call' ? 'call_log' : k));
function showChosen() {
  const names = [...chosen.values()].map((f) => esc(f.name)).join(', ');
  const note = !chosen.size ? '' : hasChannel()
    ? `<p>Added: ${names}${chosenFor('booking') ? '' : ' <span class="muted">(booking register not added, it is optional)</span>'}</p>`
    : `<p>Added: ${names}</p><p role="alert"><strong>${NEEDS_CHANNEL}</strong></p>`;
  // The button is always there, so a click with no lead file explains what is missing.
  $('#picked').innerHTML = `${note}<button class="primary" data-do="next">${NEXT_LABEL}</button>`;
}
// What to do once the leads are on screen.
const nextSteps = () => fold('help', 'What to do next', `<ol><li>Click a name to see the brief and history. Tap a number to call, or copy the reply if there is no number. Then save the outcome.</li>${readOnly() ? '' : '<li>To sort unread leads, enter the passcode and click <strong>Read 5 leads</strong> or <strong>Read 20 leads</strong>.</li>'}${isHead() ? '<li><strong>Read all</strong> is under <strong>Admin</strong>.</li><li>Open <strong>Review pile</strong> to check likely junk.</li>' : ''}${TEAM.includes(role()) ? '' : '<li>Open <strong>Channel report</strong> for results by channel.</li>'}</ol>`);

// A dialling link, only for real looking numbers and never in the read only Owner view.
const callLink = (p) => (p.status === 'ok' && !readOnly() ? `<a href="tel:${/^[6-9]\d{9}$/.test(p.digits) ? '+91' : '+'}${p.digits}" title="Tap to call">${esc(phone(p))}</a>` : esc(phone(p)));
// How to reach a lead: phone first, then the Instagram handle or email they came with.
const ASK_NUMBER = 'Thank you for your message. Please share your phone number or a good time for us to call you.';
const replyFor = (l) => l.result?.suggested_reply || ASK_NUMBER;
function contact(l) {
  if (l.phone.status === 'ok') return callLink(l.phone);
  const bad = l.phone.digits ? `<div class="muted">${esc(phone(l.phone))}</div>` : '';
  const junk = l.result?.group === 'Likely junk';
  const may = !readOnly() && !junk && (isHead() || l.owner === role());
  if (l.handle) return `${bad}<div>Instagram: ${readOnly() ? 'hidden' : '@' + esc(l.handle)}</div>${may ? `<span class="tip"><button data-do="copyrow" data-id="${l.id}" aria-describedby="tip-${l.id}">Copy reply</button><span class="tiptext" role="tooltip" id="tip-${l.id}">${esc(replyFor(l))}</span></span>` : ''}`;
  if (l.email) return `${bad}<div>${readOnly() ? 'Email on file' : `<a href="mailto:${esc(l.email)}${may ? `?body=${encodeURIComponent(replyFor(l))}` : ''}">${esc(l.email)}</a>`}</div>`;
  return `${bad}<strong>No way to reach</strong>`;
}
const shortDate = (s) => (s ? `${+s.slice(8, 10)} ${'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ')[+s.slice(5, 7) - 1]}, ${s.slice(11, 16)}` : '');
const lastOutcome = (l) => { const o = l.outcomes?.at(-1); return o ? `<div class="muted">Last: ${esc(o.outcome)}${o.date ? ' on ' + esc(o.date) : ''}${o.note ? '. ' + esc(o.note) : ''}</div>` : ''; };
function outcomeCell(l) {
  if (readOnly() || !(isHead() || l.owner === role())) return lastOutcome(l) || '<span class="muted">Not recorded</span>';
  const d = ui.drafts[l.id] || {};
  return `<div class="out"><select data-draft="o" data-id="${l.id}" aria-label="Outcome for ${esc(l.name)}">${options(OUTCOMES, d.o, 'Outcome')}</select>
<input type="date" data-draft="date" data-id="${l.id}" min="${TODAY}" value="${esc(d.date)}" aria-label="Call back date" ${d.o === 'Call back' ? '' : 'hidden'}>
<input type="text" data-draft="note" data-id="${l.id}" maxlength="200" placeholder="Call note" value="${esc(d.note)}" aria-label="Call note for ${esc(l.name)}">
<button data-do="saveout" data-id="${l.id}">Save</button></div>${lastOutcome(l)}`;
}
function table(leads) {
  const head = !TEAM.includes(role());
  const row = (l) => `<tr>
<td data-label="Priority">${badge(l)}${l.callback ? ' <span class="tag">Call back</span>' : ''}</td>
<td data-label="Name"><button class="link" data-open="${l.id}">${esc(l.name)}</button><div class="muted">${l.id} · ${esc(l.channels.join(', '))}</div></td>
<td data-label="Contact">${contact(l)}</td>
<td data-label="Why">${esc(reason(l))}${l.result?.redirect_from ? ` <span class="tag">Redirected from ${esc(l.result.redirect_from)}</span>` : ''}</td>
<td data-label="Project">${esc(l.project || 'Not known')}<div class="muted">${esc(mask(l.budgetText) || (l.budget ? `${l.budget.max ?? l.budget.min + '+'} lakh` : ''))}</div></td>
${head ? `<td data-label="Owner">${esc(l.owner)}</td>` : ''}
<td data-label="Call by" class="nowrap">${shortDate(l.due)}${daysLate(l) ? ` <div><span class="tag late">${daysLate(l)} ${daysLate(l) === 1 ? 'day' : 'days'} late</span></div>` : ''}${l.followUp ? `<div class="muted">Follow up ${esc(l.followUp)}</div>` : ''}</td>
<td data-label="Outcome">${outcomeCell(l)}</td></tr>`;
  return `<table class="leads"><thead><tr><th>Priority</th><th>Name</th><th>Contact</th><th>Why</th><th>Project</th>${head ? '<th>Owner</th>' : ''}<th>Call by</th><th>Call outcome</th></tr></thead><tbody>${leads.map(row).join('')}</tbody></table>`;
}

// Why a person has to look, worked out from the lead and the AI's confidence.
const whyReview = (l) => {
  if (l.phone.status !== 'ok' && !l.email && !l.handle) return 'No working phone or other way to reach them';
  if (conf(l) === 'Low') return 'The AI is not sure (low confidence)';
  return 'Signals conflict or there is too little to decide';
};
function reviewTable(leads, whyTitle, why, actions) {
  return `<table class="leads"><thead><tr><th>Priority</th><th>Name</th><th>Contact</th><th>${whyTitle}</th><th>Project</th><th>Owner</th><th>Your decision</th></tr></thead><tbody>${leads.map((l) => `<tr>
<td data-label="Priority">${badge(l)}</td>
<td data-label="Name"><button class="link" data-open="${l.id}">${esc(l.name)}</button><div class="muted">${l.id} · ${esc(l.channels.join(', '))}</div></td>
<td data-label="Contact">${contact(l)}</td>
<td data-label="${whyTitle}">${why(l)}</td>
<td data-label="Project">${esc(l.project || 'Not known')}</td>
<td data-label="Owner">${esc(l.owner || 'Not assigned')}</td>
<td data-label="Your decision">${actions(l)}</td></tr>`).join('')}</tbody></table>`;
}

// Filters on the lead list. Every one that is set must match.
const countText = (leads, mine) => `${leads.length === mine.length ? `${mine.length} leads` : `${leads.length} of ${mine.length} leads`}, hottest first, then oldest`;
const results = (leads) => (leads.length ? table(slice('list', leads)) + pager('list', leads.length) : '<p class="muted">No leads match these filters.</p>');
const reachOf = (l) => (l.phone.status === 'ok' ? 'Has phone' : l.handle ? 'Instagram only' : l.email ? 'Email only' : 'No way to reach');
// Lateness is flagged only for Hot and Warm leads that have no outcome yet.
function daysLate(l) {
  const day = l.due?.slice(0, 10);
  if (!day || day >= TODAY || l.outcomes?.length || !['Hot', 'Warm'].includes(l.result?.priority)) return 0;
  return Math.round((Date.parse(TODAY) - Date.parse(day)) / 864e5);
}
const dueOf = (l) => {
  const day = l.due?.slice(0, 10);
  if (!day) return 'No date';
  if (day === TODAY) return 'Due today';
  return day > TODAY ? 'Due later' : daysLate(l) ? 'Overdue' : '';
};
function contactMatches(l, q) {
  const digits = q.replace(/\D/g, '');
  // The read only Owner view can search only what it can see.
  const number = readOnly() ? l.phone.digits?.slice(-4) : l.phone.digits;
  if (digits && /^[\d\s+()-]+$/.test(q)) return (number || '').includes(digits.length > 10 ? digits.slice(-10) : digits);
  return !readOnly() && [l.handle && `@${l.handle}`, l.email].some((v) => v && v.toLowerCase().includes(q));
}
function filtered(s) {
  let mine = s.leads.filter((l) => l.result?.group !== 'Likely junk');
  if (TEAM.includes(role())) mine = mine.filter((l) => l.owner === role());
  const f = ui.f, name = (f.name || '').trim().toLowerCase(), q = (f.contact || '').trim().toLowerCase();
  const leads = mine.filter((l) => (!f.priority || (l.result ? l.result.priority || l.result.group : 'Unscored') === f.priority)
    && (!name || `${l.name} ${l.id}`.toLowerCase().includes(name))
    && (!q || contactMatches(l, q))
    && (!f.reach || reachOf(l) === f.reach)
    && (!f.project || (l.project || 'Not known') === f.project)
    && (!f.owner || l.owner === f.owner)
    && (!f.due || dueOf(l) === f.due)
    && (!f.outcome || (l.outcomes?.at(-1)?.outcome || 'No outcome yet') === f.outcome)
    && (!f.special || special(l, f.special)));
  return { mine, leads };
}
// One click views for the sales team. Each one replaces the filters.
const QUICK = [['All', {}, ''], ['Hot', { priority: 'Hot' }, 'Hot'], ['Warm', { priority: 'Warm' }, 'Warm'],
  ['Needs review', { special: 'Needs review' }, 'review'], ['Needs message', { special: 'Needs message' }, 'msg']];
// Needs message: no working phone, but a handle or email to write to, and nothing recorded yet.
const special = (l, want) => (want === 'Needs review' ? l.result?.needs_review === 'yes'
  : ['Instagram only', 'Email only'].includes(reachOf(l)) && !l.outcomes?.length && l.result?.group !== 'Likely junk');
function quickBar(mine) {
  const now = JSON.stringify(Object.fromEntries(Object.entries(ui.f).filter(([, v]) => v)));
  return QUICK.map(([label, f, css], i) => {
    const n = mine.filter((l) => (!f.priority || l.result?.priority === f.priority) && (!f.special || special(l, f.special))).length;
    return `<button class="quick ${css}" data-quick="${i}" aria-pressed="${now === JSON.stringify(f)}">${label} (${n})</button>`;
  }).join('');
}
// Only the results are redrawn, so the cursor stays in the search box.
function applyFilters() {
  const { mine, leads } = filtered(deskState(data.leads, data.unsure, actions));
  $('#results').innerHTML = results(leads);
  $('#count').textContent = countText(leads, mine);
  $('#quick').innerHTML = quickBar(mine);
  const on = Object.values(ui.f).filter(Boolean).length;
  $('[data-fold="filters"] summary').textContent = `Filters${on ? ` (${on} on)` : ''}`;
}

// AI sorting: five leads per request, two requests at a time.
let ai = { running: false, done: 0, total: 0, cost: 0, error: '', pass: '' };
// A salesperson reads only their own leads. The sales head reads any lead.
function inScope() {
  if (!TEAM.includes(role())) return data.leads;
  const ids = new Set(deskState(data.leads, data.unsure, actions).leads.filter((l) => l.owner === role()).map((l) => l.id));
  return data.leads.filter((l) => ids.has(l.id));
}
const waiting = () => inScope().filter((l) => !l.result);
// Sections that stay folded until clicked, and keep their state when the screen redraws.
const fold = (key, title, body, css = 'card') => `<details class="${css}" data-fold="${key}" ${ui.open[key] ? 'open' : ''}><summary>${title}</summary>${body}</details>`;
function aiPanel() {
  const left = waiting().length;
  const status = `${inScope().filter((l) => l.result?.decidedBy === 'model').length} ${TEAM.includes(role()) ? 'of your leads ' : ''}read by AI, ${left} waiting. Cost this session: $${ai.cost.toFixed(2)}`;
  const controls = ai.running ? `<span>Reading ${ai.done} of ${ai.total}…</span><button data-do="stop">Stop</button>`
    : left ? `<input type="password" id="pass" placeholder="Passcode" value="${esc(ai.pass)}" autocomplete="off"><button data-do="peek" aria-pressed="false">Show</button><button class="primary" data-do="score5">Read 5 leads</button><button data-do="score20">Read 20 leads</button>` : '';
  const setup = ai.running || !isHead() ? '' : (left ? `<button data-do="scoreall">Read all ${left}</button>` : '')
    + (data.leads.some((l) => l.result?.decidedBy === 'model') ? '<button data-do="export">Save AI results for demo</button>' : '');
  const admin = setup ? `<button data-do="admin" aria-expanded="${!!ui.open.admin}" aria-controls="adminbox">Admin ${ui.open.admin ? '▴' : '▾'}</button><div class="row" id="adminbox" ${ui.open.admin ? '' : 'hidden'}>${setup}</div>` : '';
  return `<div class="card"><div class="row"><strong>AI sorting</strong>${controls}${admin}</div><div class="muted">${status}</div>${ai.error ? `<div role="alert">${esc(ai.error)}</div>` : ''}</div>`;
}
async function scoreLeads(limit) {
  ai.pass = $('#pass').value;
  if (!ai.pass) return toast('Enter the passcode first');
  const run = data;
  const queue = waiting().slice(0, limit).map((lead) => ({ lead, record: buildRecord(lead) }));
  Object.assign(ai, { running: true, done: 0, total: queue.length, error: '' });
  render();
  const worker = async () => {
    while (ai.running && queue.length && data === run) {
      const batch = queue.splice(0, 5);
      try {
        const res = await fetch('/api/score', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ passcode: ai.pass, records: batch.map((b) => b.record) }) });
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body.error || `The AI service is not reachable (${res.status}). It runs only on the Vercel link.`);
        body.results.forEach((out, i) => {
          if (out.error) { ai.error = `Some leads stay Unscored: ${out.error}`; return; }
          const { lead, record } = batch[i];
          apply(lead, out.result);
          ai.cost += out.cost;
          saveScore(recordKey(record), out.result);
        });
        if (body.results.every((o) => o.error)) throw new Error(`Stopped: ${body.results[0].error}`);
      } catch (e) { ai.error = e.message; ai.running = false; }
      ai.done += batch.length;
      // Leave the screen alone while someone is working on a lead or typing.
      if (!ui.lead && ui.tab === 'list' && !['INPUT', 'SELECT'].includes(document.activeElement?.tagName)) render();
    }
  };
  await Promise.all([worker(), worker()]);
  ai.running = false;
  render();
}
function apply(lead, result) {
  lead.result = result;
  if (result.project) lead.project = result.project;
}

const screens = {
  home(s) {
    const { mine } = filtered({ ...s });
    const team = TEAM.includes(role());
    const open = (priority) => mine.filter((l) => l.result?.priority === priority && !l.outcomes?.length).length;
    const tile = (n, title, hint, css, to) => `<button class="tile ${css}" data-tile="${to}" aria-pressed="${ui.view === to}"><strong>${n}</strong><span>${title}</span><small>${hint}</small></button>`;
    const hour = new Date().getHours();
    const hello = `Good ${hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening'}, ${team ? role() : 'Sales head'}`;
    const tiles = tile(mine.length, team ? 'My total leads' : 'Total leads', 'Junk not included', 'total', 'All')
      + tile(open('Hot'), 'Hot', 'Call now', 'Hot', 'Hot') + tile(open('Warm'), 'Warm', 'Call today', 'Warm', 'Warm')
      + tile(mine.filter((l) => special(l, 'Needs message')).length, 'Need a message', 'No phone number', 'msg', 'Needs message')
      + (team ? '' : tile(mine.filter((l) => l.result?.needs_review === 'yes').length, 'Needs review', 'Your decision', 'review', 'Needs review'));
    const head = `<div class="row"><h2>${hello}</h2><button data-do="switch">Switch person</button></div><div class="tiles3">${tiles}</div>`;
    if (ui.view) {
      const want = { All: () => true, Hot: (l) => l.result?.priority === 'Hot' && !l.outcomes?.length, Warm: (l) => l.result?.priority === 'Warm' && !l.outcomes?.length,
        'Needs message': (l) => special(l, 'Needs message'), 'Needs review': (l) => l.result?.needs_review === 'yes' }[ui.view];
      const list = mine.filter(want);
      const title = ui.view === 'All' ? (team ? 'My total leads' : 'Total leads') : ui.view === 'Needs message' ? 'Need a message' : ui.view;
      return `${head}<div class="row"><h3>${title}: ${list.length} ${list.length === 1 ? 'lead' : 'leads'}</h3><button data-do="closeview">Close list</button></div>`
        + (list.length ? table(slice('tile', list)) + pager('tile', list.length) : '<p class="muted">Nothing here.</p>');
    }
    if (!team) {
      const perAgent = TEAM.map((t) => `<button class="quick" data-agent="${t}">${t}: <strong>${mine.filter((l) => l.owner === t).length}</strong></button>`).join('');
      return `${head}<div class="card"><h3>Leads per sales agent</h3><div class="row">${perAgent}</div></div><div class="card"><h3>Run the team</h3><div class="row"><button class="primary" data-tab="list">All leads</button><button data-tab="review">Review pile</button><button data-tab="metrics">Success metrics</button><button data-do="newfiles">Import lead files</button></div></div>`;
    }
    const queue = mine.filter((l) => !l.outcomes?.length && !ui.skipped.includes(l.id));
    const l = queue[0];
    const card = !l ? `<div class="card"><h3>Nothing left in your queue</h3>${ui.skipped.length ? '<button data-do="unskip">Show skipped leads again</button>' : ''}</div>`
      : `<div class="card next"><div class="muted">Your next lead</div><div class="row"><h3>${esc(l.name)}</h3>${badge(l)}</div>
<p>${esc(l.project || 'Project not known')}${l.budgetText ? ` · ${esc(mask(l.budgetText))}` : ''}</p><p><strong>Why:</strong> ${esc(reason(l))}</p>
<div class="bigcontact">${contact(l)}</div>${outcomeCell(l)}
<div class="row"><button data-open="${l.id}">See brief and history</button><button data-do="skip" data-id="${l.id}">Skip for now</button></div></div>`;
    return `${head}${card}<button data-tab="list">See all my leads (${mine.length})</button>`;
  },
  list(s) {
    const { mine, leads } = filtered(s);
    const team = TEAM.includes(role());
    const projects = [...new Set(s.leads.map((l) => l.project).filter(Boolean))].sort();
    const pick = (key, label, list) => `<label>${label}<select data-filter="${key}">${options(list, ui.f[key], 'All')}</select></label>`;
    const type = (key, label, hint) => `<label>${label}<input type="search" data-filter="${key}" value="${esc(ui.f[key])}" placeholder="${hint}"></label>`;
    const on = Object.values(ui.f).filter(Boolean).length;
    return nextSteps() + (readOnly() ? '' : aiPanel()) + `<div class="row" id="quick">${quickBar(mine)}</div>` + fold('filters', `Filters${on ? ` (${on} on)` : ''}`, `<div class="filters">
${pick('priority', 'Priority', ['Hot', 'Warm', 'Cold', 'Not now', 'Unscored'])}
${type('name', 'Name', 'Name or lead ID')}
${type('contact', 'Contact', 'Number, handle or email')}
${pick('reach', 'Contact type', ['Has phone', 'Instagram only', 'Email only', 'No way to reach'])}
${pick('project', 'Project', [...projects, 'Not known'])}
${team ? '' : pick('owner', 'Owner', TEAM)}
${pick('due', 'Call by', ['Overdue', 'Due today', 'Due later', 'No date'])}
${pick('outcome', 'Call outcome', ['No outcome yet', ...OUTCOMES])}
</div><button data-do="clearf">Clear filters</button>`) + `<p class="muted" id="count">${countText(leads, mine)}</p>
<div id="results">${results(leads)}</div>`;
  },
  detail(s) {
    const l = s.leads.find((x) => x.id === ui.lead);
    if (!l) { ui.lead = null; return screens.list(s); }
    const r = l.result || {};
    const mine = !readOnly() && (isHead() || l.owner === role());
    return `<button data-do="back">← Back</button>
<div class="card"><div class="row"><strong>${esc(l.name)}</strong>${badge(l)}<span class="muted">${l.id}</span></div><div class="row">${contact(l)}</div>
<p>${esc(reason(l))}</p><div class="muted">Confidence: ${conf(l)} · Owner: ${l.owner || 'Sales head'} · Due: ${when(l.due)} · Lead type: ${esc(r.lead_type || 'Not set')}</div>
<p><strong>Brief</strong></p><pre>${esc(translated(r, 'brief') || 'No brief yet. It is written when the AI reads a Genuine lead.')}</pre>
${r.suggested_reply ? `<p><strong>Suggested reply</strong></p><pre id="reply">${esc(r.suggested_reply)}</pre>${mine ? '<button data-do="copy">Copy reply</button>' : ''}` : ''}
<p class="muted">Rules that fired: ${esc(l.signals?.join(', ') || 'none')}${l.removalRequested ? '. This person may have asked to be removed.' : ''}</p></div>
<div class="card"><strong>Every channel touch (${l.touches.length})</strong>${l.touches.map((t) => `<p>${when(t.arrived)} · ${esc(t.channel)} · ${esc(t.campaign || t.handle)}<br><span class="muted">${esc(mask(t.message || t.budgetText || t.callStatus) || 'No message')}</span></p>`).join('')}</div>
${mine ? `<div class="card"><strong>Tap an outcome</strong><div class="row"><input type="text" id="note" maxlength="200" placeholder="Call note (optional), then tap an outcome" aria-label="Call note" style="width:100%"></div>${lastOutcome(l)}<div class="row">${OUTCOMES.map((o) => `<button data-outcome="${o}">${o}</button>`).join('')}<label class="muted">Call back date <input type="date" id="cbdate" min="${TODAY}"></label></div></div>
<div class="card"><strong>Override</strong><div class="row"><select id="og"><option>Genuine</option><option>Not now</option><option>Likely junk</option></select><select id="op"><option>Hot</option><option selected>Warm</option><option>Cold</option></select></div>
<p class="muted">Tap a reason to save the change:</p><div class="row">${WHY.map((w) => `<button data-why="${w}">${w}</button>`).join('')}</div></div>` : ''}
${isHead() ? `<div class="card row"><strong>Sales head only</strong><input id="other" placeholder="Lead ID to merge, e.g. L-0002"><button data-do="merge">Merge</button>${l.touches.length > 1 ? '<button data-do="split">Split into separate leads</button>' : ''}</div>` : ''}
<div class="card"><strong>Change history</strong>${l.history.map((h) => `<p class="muted">${when(h.at)} · ${esc(h.by)} · ${esc(h.text)}</p>`).join('') || '<p class="muted">No changes yet.</p>'}</div>
<p class="muted">The AI will not delete or reject a lead, contact a buyer, or state a price, availability or approval that is not in the approved project sheet. People make every call and send every message.</p>`;
  },
  review(s) {
    const junk = s.leads.filter((l) => l.result?.group === 'Likely junk' && !l.junkConfirmed);
    const unsureLeads = s.leads.filter((l) => l.result?.needs_review === 'yes');
    const removals = s.leads.filter((l) => l.removalRequested);
    const byId = new Map(s.leads.map((l) => [l.id, l]));
    const section = (t, n, html) => `<h3>${t} (${n})</h3>${html || '<p class="muted">Nothing here.</p>'}`;
    const pair = (u) => [u.a, u.b].map((id) => byId.get(id));
    const person = (l) => `<button class="link" data-open="${l.id}">${esc(l.name)}</button><div class="muted">${l.id} · ${esc(l.channels.join(', '))}</div><div>${esc(phone(l.phone))}</div><div class="muted">${esc(l.project || 'Project not known')}</div>`;
    return section('Likely junk', junk.length, junk.length ? reviewTable(slice('junk', junk), 'Why it looks like junk', (l) => esc(reason(l)),
        (l) => `<button data-restore="${l.id}">Restore</button> <button data-junk="${l.id}">Confirm junk</button>`) + pager('junk', junk.length) : '')
      + section('Needs review', unsureLeads.length, unsureLeads.length ? reviewTable(slice('review', unsureLeads), 'Why it needs review',
        (l) => `<strong>${whyReview(l)}</strong><div>${esc(reason(l))}</div>`, (l) => `<button data-open="${l.id}">Open and decide</button>`) + pager('review', unsureLeads.length) : '')
      + section('Removal requests', removals.length, removals.length ? reviewTable(slice('removal', removals), 'Why it is here', () => 'They asked to be removed, so contact stops',
        (l) => `<button data-remove="${l.id}">Complete removal</button>`) + pager('removal', removals.length) : '')
      + section('Unsure merges', s.unsure.length, s.unsure.length ? `<table class="leads"><thead><tr><th>First lead</th><th>Second lead</th><th>Why it needs review</th><th>Your decision</th></tr></thead><tbody>${slice('merge', s.unsure).map((u) => { const [x, y] = pair(u); return `<tr><td data-label="First lead">${person(x)}</td><td data-label="Second lead">${person(y)}</td><td data-label="Why it needs review">${esc(u.why)}</td><td data-label="Your decision"><button data-merge="${u.a}|${u.b}">Merge</button> <button data-reject="${u.a}|${u.b}">Not the same person</button></td></tr>`; }).join('')}</tbody></table>` + pager('merge', s.unsure.length) : '');
  },
  metrics(s) {
    // Who sorted each lead is taken from before any changes by people.
    const byAI = new Set(data.leads.filter((l) => l.result?.decidedBy === 'model').map((l) => l.id));
    const waiting = s.leads.filter((l) => !l.result);
    const ai = s.leads.filter((l) => l.result && byAI.has(l.id));
    const rules = s.leads.filter((l) => l.result && !byAI.has(l.id));
    const total = s.leads.length;
    const work = s.leads.filter((l) => l.result?.group !== 'Likely junk');
    const mineOf = (agent) => work.filter((l) => l.owner === agent);
    const assigned = TEAM.reduce((n, t) => n + mineOf(t).length, 0);
    const pct = (n, d) => (d ? `${(100 * n / d).toFixed(n && n / d < 0.01 ? 1 : 0)}%` : '0%');
    const bars = (rows, whole) => rows.map(([label, n, colour]) => `<div class="bar"><span>${label}</span><div><i style="width:${n ? Math.max(1, 100 * n / (whole || 1)) : 0}%;background:${colour}"></i></div><b>${n} <span class="muted">${pct(n, whole)}</span></b></div>`).join('');
    const kinds = [
      ['Genuine, Hot', (r) => r.group === 'Genuine' && r.priority === 'Hot', '#2e8b57'],
      ['Genuine, Warm', (r) => r.group === 'Genuine' && r.priority === 'Warm', '#e8871e'],
      ['Genuine, Cold', (r) => r.group === 'Genuine' && r.priority === 'Cold', '#3b7dbf'],
      ['Not now', (r) => r.group === 'Not now', '#7b8794'],
      ['Likely junk', (r) => r.group === 'Likely junk', '#4a5560'],
    ];
    const count = (list, test) => list.filter((l) => test(l.result)).length;
    const review = (r) => r.needs_review === 'yes';
    const row = (label, test) => `<tr><td>${label}</td><td>${count(ai, test)}</td><td>${count(rules, test)}</td><td>${count(ai, test) + count(rules, test)}</td></tr>`;
    return `<div class="tiles">${[['Total leads', total], ['Read by AI', ai.length], ['Sorted by fixed rules', rules.length], ['Waiting for AI', waiting.length]].map(([t, n]) => `<div class="card"><div class="muted">${t}</div><strong>${n}</strong><div class="muted">${pct(n, total)}</div></div>`).join('')}</div>
<div class="card"><h3>Gone through sorting or not</h3>${bars([['Read by AI', ai.length, '#14524a'], ['Sorted by fixed rules', rules.length, '#6a9c93'], ['Waiting for AI', waiting.length, '#c9d1d8']], total)}</div>
<div class="card"><h3>Leads assigned to each sales agent</h3>${bars(TEAM.map((t) => [t, mineOf(t).length, '#14524a']), assigned)}
<div class="scroll"><table><tr><th>Sales agent</th><th>Assigned</th><th>Hot</th><th>Warm</th><th>Needs review</th><th>Outcome recorded</th></tr>${TEAM.map((t) => { const m = mineOf(t); return `<tr><td>${t}</td><td>${m.length}</td><td>${m.filter((l) => l.result?.priority === 'Hot').length}</td><td>${m.filter((l) => l.result?.priority === 'Warm').length}</td><td>${m.filter((l) => l.result?.needs_review === 'yes').length}</td><td>${m.filter((l) => l.outcomes?.length).length}</td></tr>`; }).join('')}</table></div>
<p class="muted">Likely junk is not counted as assigned work.</p></div>
<div class="card"><h3>What the AI decided (${ai.length} leads read)</h3>${bars(kinds.map(([t, test, colour]) => [t, count(ai, test), colour]), ai.length)}
<h3>Needs review</h3>${bars([['Needs a person to check', count(ai, review), '#e0567a']], ai.length)}<p class="muted">Needs review is a flag on top of a group, so it is not added to the total.</p></div>
<div class="card"><h3>All sorted leads</h3><table><tr><th>Group</th><th>Read by AI</th><th>Fixed rules</th><th>Total</th></tr>${kinds.map(([t, test]) => row(t, test)).join('')}
<tr><th>Total sorted</th><th>${ai.length}</th><th>${rules.length}</th><th>${ai.length + rules.length}</th></tr>${row('Of which need review', review)}</table>
<p class="muted">Counts include changes made by people. These show how far sorting has got, not how accurate it is. Accuracy results are in the GitHub README.</p></div>`;
  },
  report(s) {
    const rows = report(s, ui.dim, ui.from, ui.to);
    const per100 = (n, d) => (d ? (100 * n / d).toFixed(1) : '-');
    const waiting = s.leads.filter((l) => l.callback && !l.outcomes.length).length;
    const byId = new Map(s.leads.map((l) => [l.id, l]));
    const match = !isHead() ? '' : !bookings.length ? '<p class="muted">Upload booking_register.xlsx with the other files to match bookings.</p>' : bookings.map((b) => {
      const done = s.bookings.get(b.no);
      const m = done ? null : suggestMatch(b, s.leads);
      return `<div class="card row"><span>${esc(b.no)} · ${esc(b.name)} · ${esc(b.project)}</span>${done ? `<span class="tag">Matched to ${done} ${esc(byId.get(done)?.name)}</span>` : m ? `<span class="muted">Suggested: ${m.lead.id} ${esc(m.lead.name)} (${m.why})</span><button data-book="${esc(b.no)}|${m.lead.id}">Confirm</button>` : '<span class="muted">No matching lead found</span>'}</div>`;
    }).join('');
    return `<div class="card row"><select data-set="dim">${Object.keys(DIMENSIONS).map((d) => `<option ${d === ui.dim ? 'selected' : ''}>${d}</option>`).join('')}</select>
<label>From <input type="date" data-set="from" value="${ui.from}"></label><label>To <input type="date" data-set="to" value="${ui.to}"></label></div>
<div class="scroll"><table><tr><th>${esc(ui.dim)}</th><th>Leads</th><th>Read so far</th><th>Genuine per 100</th><th>Visits per 100</th><th>Bookings per 100</th></tr>
${rows.map((r) => `<tr><td>${esc(r.key)}</td><td>${r.leads}</td><td>${r.scored}</td><td>${r.scored === r.leads ? per100(r.genuine, r.leads) : '-'}</td><td>${per100(r.visits, r.leads)}</td><td>${per100(r.bookings, r.leads)}</td></tr>`).join('')}</table></div>
<p>Missed calls awaiting callback: <strong>${waiting}</strong></p><p class="muted">All 20 hoardings share one number, so calls cannot be split by hoarding. Genuine per 100 shows once every lead in a row has been read.</p>${isHead() ? '<h3>Match bookings</h3>' : ''}${match}`;
  },
};

const whoButtons = () => `<div class="who">${TEAM.map((t) => `<button data-who="${t}">${t}</button>`).join('')}<button class="head" data-who="Sales head">Sales head</button></div>`;
const whoScreen = () => `<div class="card start"><h2>Who is working today?</h2><p class="muted">Pick your name to see who to contact first.</p>${whoButtons()}</div>`;
function render() {
  const v = $('#view');
  const tabs = data && (ui.who || readOnly()) ? [...(readOnly() ? [] : [['home', 'My day']]), ['list', 'Lead list'], ...(isHead() ? [['review', 'Review pile']] : []), ...(TEAM.includes(role()) ? [] : [['report', 'Channel report'], ['metrics', 'Success metrics']])] : [];
  // Before the leads arrive there are no tabs, so the chosen one is left alone.
  if (tabs.length && !tabs.some(([k]) => k === ui.tab)) ui.tab = 'list';
  $('#tabs').innerHTML = tabs.map(([k, t]) => `<button class="${ui.tab === k && !ui.lead ? 'on' : ''}" data-tab="${k}">${t}</button>`).join('') + (data && tabs.length ? `${isHead() ? '<button data-do="newfiles">Import lead files</button>' : ''}<span class="muted">Today in this prototype: 5 Dec 2026</span><button class="reset" data-do="reset" title="Demo only: erases saved outcomes and changes in this browser">Reset demo changes</button>` : '');
  if (ui.loading && !data) { v.innerHTML = '<div class="card"><h2>Loading today\'s leads…</h2></div>'; return; }
  if (!data) {
    v.innerHTML = `<div class="card"><h2>Import the lead files</h2><p class="muted">For the sales head. This stands in for the automatic feeds from each channel.</p><p><strong>What to do</strong></p><ol><li>Download the files below (skip this if you already have them).</li><li>Click <strong>Choose files</strong> and select one channel file or several. Add the booking register to match bookings.</li><li>Click <strong>Next: CRM AI filter</strong>.</li></ol><ul><li>Meta ads leads: <a href="sample-data/meta_lead_ads_export.csv" download>meta_lead_ads_export.csv</a></li><li>Google ads leads: <a href="sample-data/google_ads_lead_form_export.csv" download>google_ads_lead_form_export.csv</a></li><li>Website and portal enquiries: <a href="sample-data/website_and_portal_inquiries.xlsx" download>website_and_portal_inquiries.xlsx</a></li><li>Hoarding call log: <a href="sample-data/call_log_virtual_numbers.csv" download>call_log_virtual_numbers.csv</a></li><li>Instagram messages: <a href="sample-data/instagram_dms.json" download>instagram_dms.json</a></li><li>Booking register (optional): <a href="sample-data/booking_register.xlsx" download>booking_register.xlsx</a></li></ul><input type="file" id="files" multiple accept=".csv,.json,.xlsx"><div id="picked"></div><p class="muted">Keep the file names as they are. Files are read and kept in this browser only, until you click Import lead files. This prototype has no connection to any live Sampada system.</p></div>
<div class="card"><h2>Or try the demo</h2><p>Loads the fictional course dataset in one click. No passcode needed.</p><button class="primary" data-do="demo">Load demo</button></div>`;
    $('#files').onchange = (e) => { for (const f of e.target.files) chosen.set(f.name.toLowerCase(), f); e.target.value = ''; showChosen(); };
    showChosen();
    return;
  }
  const s = deskState(data.leads, data.unsure, actions);
  v.innerHTML = !ui.who && !readOnly() ? whoScreen() : ui.lead ? screens.detail(s) : screens[ui.tab](s);
}

// One click demo: the course files that ship with the app, plus saved AI answers if there are any.
// The loaded files are remembered in this browser, so a refresh does not ask for them again.
function store(mode, work) {
  return new Promise((done) => {
    try {
      const open = indexedDB.open('sampada-lead-desk-files', 1);
      open.onupgradeneeded = () => open.result.createObjectStore('kept');
      open.onerror = () => done(null);
      open.onblocked = () => done(null);
      open.onsuccess = () => {
        try {
        const tx = open.result.transaction('kept', mode);
        const req = work(tx.objectStore('kept'));
        tx.oncomplete = () => { open.result.close(); done(req.result); };
        tx.onerror = tx.onabort = () => { open.result.close(); done(null); };
        } catch { done(null); }
      };
    } catch { done(null); }
  });
}
const remember = (what) => store('readwrite', (o) => o.put(what, 'last'));
async function keep(files, demo) {
  try {
    await remember(demo ? { demo: true } : { files: await Promise.all(files.map(async (f) => ({ name: f.name, bytes: await f.arrayBuffer() }))) });
  } catch (e) { console.warn('Files not kept for refresh', e); }
}
const forget = () => store('readwrite', (o) => o.delete('last'));
async function restore() {
  const last = await store('readonly', (o) => o.get('last'));
  if (data) return;
  ui.loading = true; render();
  if (!last || last.demo) await loadDemo();
  else await load(last.files.map((f) => (f.bytes ? new File([f.bytes], f.name) : f)));
  ui.loading = false; render();
}
async function loadDemo() {
  if (!ui.loading) toast('Loading the demo…');
  try {
    const files = await Promise.all([...Object.values(FILES), 'booking_register.xlsx'].map(async (name) => {
      const res = await fetch(`sample-data/${name}`);
      if (!res.ok) throw new Error(name);
      return new File([await res.blob()], name);
    }));
    const res = await fetch('demo-scores.json');
    await load(files, res.ok ? await res.json() : {}, true);
  } catch (e) { console.error(e); toast('The demo files could not be loaded'); }
}
function exportScores() {
  const out = Object.fromEntries(data.leads.filter((l) => l.result?.decidedBy === 'model').map((l) => [recordKey(l.key), l.result]));
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(out)], { type: 'application/json' }));
  a.download = 'demo-scores.json';
  a.click();
  URL.revokeObjectURL(a.href);
}

async function load(files, shipped = {}, demo = false) {
  const find = (word) => files.find((f) => f.name.toLowerCase().includes(word));
  const picked = { meta: find('meta'), google: find('google'), web: find('website'), call: find('call_log'), instagram: find('instagram') };
  const used = Object.keys(picked).filter((k) => picked[k]);
  if (!used.length) return toast('Add at least one channel file');
  try {
    const inputs = {};
    for (const [k, f] of Object.entries(picked)) if (f) inputs[k] = k === 'web' ? await f.arrayBuffer() : (await f.text()).replace(/^\uFEFF/, '');
    data = run(window.XLSX, inputs);
    // Lead IDs depend on which channels were loaded, so saved changes only carry over to the same set.
    const set = used.join(',');
    if ((safeGet('sld-files') || Object.keys(FILES).join(',')) !== set) { actions = []; try { localStorage.removeItem('sld-actions'); } catch {} }
    try { localStorage.setItem('sld-files', set); } catch {}
    const saved = await loadScores();
    for (const lead of data.leads) {
      if (lead.result) continue;
      lead.key = buildRecord(lead);
      const k = recordKey(lead.key);
      const hit = saved.get(k) || shipped[k];
      if (hit) apply(lead, hit);
    }
    bookings = find('booking') ? parseBookings(window.XLSX, await find('booking').arrayBuffer()) : [];
    render();
    // Saved after the leads are on screen, so a browser that cannot save never blocks them.
    keep(files, demo);
    if (!ui.loading) toast(`Imported ${data.records.length} records as ${data.leads.length} people`);
  } catch (e) { console.error(e); toast('Could not read the files. Check that they are the original exports.'); }
}

// What is typed in a row is kept until saved, even if the list redraws.
document.addEventListener('toggle', (e) => { const k = e.target.dataset?.fold; if (k) ui.open[k] = e.target.open; }, true);
document.addEventListener('input', (e) => {
  const { draft, id, filter } = e.target.dataset;
  if (filter) { ui.f[filter] = e.target.value; ui.page = {}; return applyFilters(); }
  if (!draft) return;
  (ui.drafts[id] ||= {})[draft] = e.target.value;
  if (draft === 'o') e.target.parentElement.querySelector('[data-draft="date"]').hidden = e.target.value !== 'Call back';
});
document.addEventListener('change', (e) => { const k = e.target.dataset.set; if (k) { ui[k] = e.target.value; ui.page = {}; render(); } });
document.addEventListener('click', (e) => {
  const t = e.target.closest('[data-tab],[data-open],[data-do],[data-outcome],[data-why],[data-restore],[data-junk],[data-remove],[data-merge],[data-reject],[data-book],[data-quick],[data-page],[data-who],[data-tile],[data-agent]');
  if (!t) return;
  const d = t.dataset, id = ui.lead;
  if (d.who) return pickWho(d.who);
  if (d.agent) { ui.f = { owner: d.agent }; ui.open.filters = true; ui.tab = 'list'; ui.page = {}; return render(); }
  // A tile opens its list under the tiles. Tapping it again closes it.
  if (d.tile) { ui.view = ui.view === d.tile ? '' : d.tile; ui.page.tile = 0; return render(); }
  if (d.do === 'closeview') { ui.view = ''; return render(); }
  if (d.do === 'switch') { ui.who = ''; ui.view = ''; ui.lead = null; $('#role').value = 'Sales head'; try { localStorage.removeItem('sld-who'); } catch {} return render(); }
  if (d.do === 'skip') { ui.skipped.push(d.id); return render(); }
  if (d.do === 'unskip') { ui.skipped = []; return render(); }
  if (d.page) { ui.page[d.page] = +d.to; const at = t.closest('nav').previousElementSibling; const y = at.getBoundingClientRect().top + scrollY - 8; render(); return scrollTo(0, Math.min(y, scrollY)); }
  if (d.quick) { ui.f = { ...QUICK[d.quick][1] }; ui.page = {}; return render(); }
  if (d.restore) return act({ type: 'override', id: d.restore, group: 'Genuine', priority: 'Warm', why: 'Restored from review pile' });
  if (d.junk) return act({ type: 'confirmJunk', id: d.junk });
  if (d.remove) return confirm('Remove this person from the CRM?') && act({ type: 'remove', id: d.remove });
  if (d.merge) { const [a, b] = d.merge.split('|'); return act({ type: 'merge', id: a, other: b }); }
  if (d.reject) { const [a, b] = d.reject.split('|'); return act({ type: 'rejectMerge', id: a, other: b }); }
  if (d.book) { const [booking, lead] = d.book.split('|'); return act({ type: 'booking', booking, id: lead }); }
  if (d.open) { ui.lead = d.open; scrollTo(0, 0); }
  if (d.tab) { ui.tab = d.tab; ui.lead = null; ui.page = {}; if (d.tab === 'home') ui.view = ''; }
  if (d.do === 'demo') return loadDemo();
  if (d.do === 'clearf') { ui.f = {}; ui.page = {}; return render(); }
  if (d.do === 'saveout') {
    const x = ui.drafts[d.id] || {};
    if (!x.o) return toast('Pick an outcome first');
    if (x.o === 'Call back' && !x.date) return toast('Pick the call back date first');
    delete ui.drafts[d.id];
    act({ type: 'outcome', id: d.id, outcome: x.o, date: x.o === 'Call back' ? x.date : '', note: (x.note || '').trim() });
    return toast('Outcome saved');
  }
  if (d.do === 'admin') {
    ui.open.admin = !ui.open.admin;
    $('#adminbox').hidden = !ui.open.admin;
    t.setAttribute('aria-expanded', ui.open.admin);
    t.textContent = `Admin ${ui.open.admin ? '▴' : '▾'}`;
    return;
  }
  if (d.do === 'peek') { const p = $('#pass'), show = p.type === 'password'; p.type = show ? 'text' : 'password'; t.textContent = show ? 'Hide' : 'Show'; t.setAttribute('aria-pressed', show); return; }
  if (d.do === 'next') return hasChannel() ? load([...chosen.values()]) : alert(NEEDS_CHANNEL);
  if (d.do === 'export') return exportScores();
  if (d.do === 'score5') return scoreLeads(5);
  if (d.do === 'score20') return scoreLeads(20);
  if (d.do === 'scoreall') return confirm(`Read all ${waiting().length} leads? This uses your API credits and takes a while. Keep this tab open.`) && scoreLeads(Infinity);
  if (d.do === 'stop') ai.running = false;
  if (d.do === 'back') ui.lead = null;
  if (d.do === 'newfiles') { data = null; bookings = []; chosen.clear(); ui.lead = null; ui.tab = 'list'; ui.f = {}; ui.page = {}; forget(); }
  if (d.do === 'reset') { ui.skipped = []; actions = []; try { localStorage.removeItem('sld-actions'); } catch {} }
  if (d.do === 'copy') return navigator.clipboard.writeText($('#reply').textContent).then(() => toast('Copied. Nothing was sent.'));
  if (d.do === 'copyrow') {
    const lead = deskState(data.leads, data.unsure, actions).leads.find((l) => l.id === d.id);
    return navigator.clipboard.writeText(replyFor(lead)).then(() => toast('Reply copied. Send it on Instagram. Nothing was sent.'));
  }
  if (d.do === 'split') return act({ type: 'split', id });
  if (d.do === 'merge') {
    const other = $('#other').value.trim().toUpperCase();
    const known = deskState(data.leads, data.unsure, actions).leads.some((l) => l.id === other);
    return known && other !== id ? act({ type: 'merge', id, other }) : toast('Enter another lead ID that exists');
  }
  if (d.outcome) {
    const date = d.outcome === 'Call back' ? $('#cbdate').value : '';
    if (d.outcome === 'Call back' && !date) return toast('Pick the call back date first');
    act({ type: 'outcome', id, outcome: d.outcome, date, note: $('#note').value.trim() });
    return toast('Outcome saved');
  }
  if (d.why) { act({ type: 'override', id, group: $('#og').value, priority: $('#op').value, why: d.why }); return toast('Change saved'); }
  render();
});
render();
restore();
