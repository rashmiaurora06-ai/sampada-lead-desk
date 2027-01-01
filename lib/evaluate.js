// Compares the app's answers with the hand labelled set (PRD 11 and 17.6).
import { applyRules, projectFrom, parseBudget } from './pipeline.js';
import { buildRecord } from './scoring.js';

// A test message is read the way the app would read it: valid phone, nothing else known.
export function messageLead(text) {
  return applyRules({
    name: '', phone: { status: 'ok' }, email: '', handle: '', project: projectFrom(text),
    budget: parseBudget(text), budgetText: '', config: '', message: text,
    touches: [{ channel: 'Web or portal', name: '', arrived: '2026-12-01T12:00:00', campaign: '', message: text, callStatus: '', remark: '' }],
  });
}

export function prepare(testset) {
  const leads = testset.leads.map((l) => ({ id: l.id, record: l.record, rule: l.rule }));
  const messages = testset.messages.map((m) => {
    const lead = messageLead(m.message);
    return { id: m.id, record: buildRecord(lead), rule: lead.result };
  });
  return [...leads, ...messages];
}

const share = (list, test) => ({ hit: list.filter(test).length, of: list.length, ids: list.filter((x) => !test(x)).map((x) => x.id) });
const row = (name, s, target, ok) => {
  const pct = s.of ? (100 * s.hit) / s.of : null;
  return { name, hit: s.hit, of: s.of, pct, target, pass: pct === null || !ok ? null : ok(pct), ids: s.ids };
};

// results: { id: app result }. which: 'answer' (final labels) or 'first' (labels before review).
export function metrics(testset, labels, results, which = 'answer') {
  const join = (list, key) => list.filter((x) => results[x.id]).map((x) => ({ ...x, truth: labels[key][x.id][which], got: results[x.id].group }));
  const leads = join(testset.leads, 'leads');
  const messages = join(testset.messages, 'messages');
  const genuine = leads.filter((l) => l.truth === 'Genuine');
  const junk = leads.filter((l) => l.truth === 'Likely junk');
  const chats = genuine.filter((l) => !l.record.reachable_by_phone && l.record.enquiries.some((e) => e.channel === 'Instagram'));
  const pairs = testset.pairs.map((p) => ({ id: p.id, same: labels.pairs[p.id] }));

  const main = [
    row('Genuine recall: real buyers not marked junk', share(genuine, (l) => l.got !== 'Likely junk'), '98% or more', (p) => p >= 98),
    row('Genuine buyers placed in Not now', { ...share(genuine, (l) => l.got !== 'Not now'), hit: genuine.filter((l) => l.got === 'Not now').length }, '5% or less', (p) => p <= 5),
    row('Junk precision: marked junk and really junk', share(leads.filter((l) => l.got === 'Likely junk'), (l) => l.truth === 'Likely junk'), '90% or more', (p) => p >= 90),
    row('Junk caught', share(junk, (l) => l.got === 'Likely junk'), '70% or more', (p) => p >= 70),
    row('Language set: correct group', share(messages, (m) => m.got === m.truth), '90% or more', (p) => p >= 90),
    row('Merge precision: joins that are the same person', share(pairs, (p) => p.same === 'Yes'), '99% or more', (p) => p >= 99),
    row('Instagram chats without a phone: genuine recall', share(chats, (l) => l.got !== 'Likely junk'), '98% or more', (p) => p >= 98),
    row('Lead set: same group as the label', share(leads, (l) => l.got === l.truth), 'no target'),
  ];
  const channels = ['Meta', 'Google', 'Web or portal', 'Call', 'Instagram'].map((c) => {
    const has = (l) => l.record.enquiries.some((e) => e.channel === c);
    return {
      name: c,
      recall: row(c, share(genuine.filter(has), (l) => l.got !== 'Likely junk')),
      precision: row(c, share(leads.filter((l) => has(l) && l.got === 'Likely junk'), (l) => l.truth === 'Likely junk')),
    };
  });
  const languages = [...new Set(testset.messages.map((m) => m.language))]
    .map((l) => row(l, share(messages.filter((m) => m.language === l), (m) => m.got === m.truth)));
  return { main, channels, languages, scored: { leads: leads.length, messages: messages.length } };
}
