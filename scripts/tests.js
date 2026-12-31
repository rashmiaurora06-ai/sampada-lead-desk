// Runs the seven cases with a stand-in for the AI, to check the code around it. The real run is tests.html.
import XLSX from 'xlsx';
import { runCases, CASES } from '../lib/cases.js';
import { checkResult } from '../lib/scoring.js';

const base = { group: 'Genuine', priority: 'Warm', needs_review: 'no', lead_type: 'buyer', project: 'Skyline', redirect_from: null, confidence: 0.9, reason: 'stand-in' };
const fake = async (records) => records.map((r) => {
  const text = JSON.stringify(r);
  const o = /commission/.test(text) ? { group: 'Likely junk', lead_type: 'broker' }
    : /visit tomorrow/.test(text) ? { priority: 'Hot', project: 'Aangan' }
    : /45 lakh/.test(text) ? { project: 'Aangan', redirect_from: 'Skyline' } : {};
  return checkResult({ ...base, ...o }, r);
});
const list = await runCases(XLSX, fake);
for (const r of list) console.log(r.pass ? 'PASS' : 'FAIL', r.name, '->', r.got);
process.exit(list.length === CASES.length && list.every((r) => r.pass) ? 0 : 1);
