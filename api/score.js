// Server side model calls. The API key stays here and never reaches the browser.
import { timingSafeEqual, createHash } from 'node:crypto';
import { MODELS, PRICES, LOW, SYSTEM, SCHEMA, checkResult } from '../lib/scoring.js';

const hash = (s) => createHash('sha256').update(String(s)).digest();

async function ask(model, record) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({
        model, max_tokens: 4000,
        // The instructions are the same for every lead, so the provider keeps them cached for 5 minutes.
        system: [{ type: 'text', text: SYSTEM, cache_control: { type: 'ephemeral' } }],
        messages: [{ role: 'user', content: JSON.stringify(record) }],
        output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
      }),
    });
    if ((res.status === 429 || res.status >= 500) && attempt < 3) {
      const wait = Number(res.headers.get('retry-after')) || 2 ** attempt * 2;
      await new Promise((r) => setTimeout(r, Math.min(wait, 30) * 1000));
      continue;
    }
    const body = await res.json();
    if (!res.ok) throw new Error(body.error?.message || `Model error ${res.status}`);
    const text = body.content?.find((c) => c.type === 'text')?.text;
    if (!text || body.stop_reason !== 'end_turn') throw new Error(`No answer (${body.stop_reason})`);
    const [inPrice, outPrice] = PRICES[model];
    // Writing the cache costs 1.25 times the input price; reading it is counted at 0.1 times.
    const u = body.usage;
    const written = u.cache_creation_input_tokens || 0, read = u.cache_read_input_tokens || 0;
    const cost = ((u.input_tokens + written * 1.25 + read * 0.1) * inPrice + u.output_tokens * outPrice) / 1e6;
    return { answer: JSON.parse(text), cost, cached: read };
  }
}

async function score(record) {
  const first = await ask(MODELS.first, record);
  if (first.answer.confidence >= LOW && first.answer.needs_review === 'no') {
    return { result: { ...checkResult(first.answer, record), model: MODELS.first }, cost: first.cost, cached: first.cached };
  }
  const second = await ask(MODELS.second, record);
  return { result: { ...checkResult(second.answer, record), model: MODELS.second }, cost: first.cost + second.cost, cached: first.cached + second.cached };
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Use POST' });
  const { ANTHROPIC_API_KEY, APP_PASSCODE } = process.env;
  if (!ANTHROPIC_API_KEY) return res.status(503).json({ error: 'ANTHROPIC_API_KEY is not set in Vercel' });
  if (!APP_PASSCODE) return res.status(503).json({ error: 'APP_PASSCODE is not set in Vercel' });
  const { passcode, records } = req.body || {};
  if (!timingSafeEqual(hash(passcode), hash(APP_PASSCODE))) return res.status(401).json({ error: 'Wrong passcode' });
  if (!Array.isArray(records) || !records.length || records.length > 5 || JSON.stringify(records).length > 60000) {
    return res.status(400).json({ error: 'Send 1 to 5 lead records' });
  }
  const results = await Promise.all(records.map((r) => score(r).catch((e) => ({ error: e.message }))));
  return res.status(200).json({ results });
}
