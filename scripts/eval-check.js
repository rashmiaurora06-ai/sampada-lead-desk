// Checks the scoring arithmetic with a stand-in for the AI. It does not measure the AI; eval.html does.
import { readFileSync } from 'node:fs';
import assert from 'node:assert';
import { prepare, metrics } from '../lib/evaluate.js';

const load = (f) => JSON.parse(readFileSync(new URL(`../evals/${f}`, import.meta.url)));
const testset = load('testset.json');
const labels = load('labels.json');
const items = prepare(testset);
assert.equal(items.length, 160);
const truth = (id) => (labels.leads[id] || labels.messages[id]).answer;
const perfect = Object.fromEntries(items.map((i) => [i.id, { group: truth(i.id) }]));
for (const r of metrics(testset, labels, perfect).main) assert.notEqual(r.pass, false, r.name);
const allJunk = Object.fromEntries(items.map((i) => [i.id, { group: 'Likely junk' }]));
assert.equal(metrics(testset, labels, allJunk).main[0].pct, 0);
const ruled = items.filter((i) => i.rule);
console.log('OK.', ruled.length, 'records are decided by rules:', ruled.filter((i) => i.rule.group !== truth(i.id)).map((i) => `${i.id} rule ${i.rule.group}, label ${truth(i.id)}`));
