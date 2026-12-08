// Vercel serverless function: reads the litre counter from a photo of a pump display using Claude vision.
// Needs env var ANTHROPIC_API_KEY (set in Vercel > Settings > Environment Variables).
export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return res.status(500).json({ error: 'ANTHROPIC_API_KEY is not set on the server' });
  const { image } = req.body || {};             // base64 JPEG (no data: prefix)
  if (!image || image.length > 3_000_000) return res.status(400).json({ error: 'Missing or too large image' });

  try {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({
        model: process.env.METER_MODEL || 'claude-haiku-5-5',
        max_tokens: 80,
        messages: [{ role: 'user', content: [
          { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: image } },
          { type: 'text', text:
            'This is a photo of a fuel dispenser (petrol pump) electronic display. Find the cumulative total litres/volume counter: ' +
            'one long number with a decimal point and usually 2-3 decimals (for example 317635.470 or 990684.662). ' +
            'Ignore labels and tags such as "1N", "NOZZLE A1", "Cu.Vl", and drop leading zeros. ' +
            'Reply with ONLY a JSON object: {"reading":"<number as shown, with decimals>","clear":true|false}. ' +
            'Use {"reading":null,"clear":false} if no such number is readable. Do not guess digits you cannot see.' },
        ] }],
      }),
    });
    const j = await r.json();
    if (!r.ok) return res.status(502).json({ error: j.error?.message || 'Vision API error' });
    const text = (j.content || []).map((c) => c.text || '').join('');
    let out = {};
    try { out = JSON.parse(text.match(/\{[\s\S]*\}/)[0]); } catch { /* fall through */ }
    const m = out.reading != null ? String(out.reading).replace(/,/g, '').match(/\d+(\.\d+)?/) : null;
    res.json({ reading: m ? m[0].replace(/^0+(?=\d)/, '') : null, clear: !!out.clear && !!m });
  } catch (e) {
    res.status(502).json({ error: e.message });
  }
}
