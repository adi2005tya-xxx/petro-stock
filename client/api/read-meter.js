// Vercel serverless function: reads the litre counter from a photo of a pump display using Google Gemini (free tier).
// Env vars (Vercel > Settings > Environment Variables):
//   GEMINI_API_KEY  (required)  free key from https://aistudio.google.com/apikey
//   GEMINI_MODEL    (optional)  default gemini-3.5-flash-lite
let thinkingSupported;                                           // undefined = untested
export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  const key = process.env.GEMINI_API_KEY;
  if (!key) return res.status(500).json({ error: 'GEMINI_API_KEY is not set in Vercel' });
  const { image } = req.body || {};                        // base64 JPEG without the data: prefix
  if (!image || image.length > 3_500_000) return res.status(400).json({ error: 'Missing or too large image' });
  const model = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';

  const payload = (thinkingOff) => JSON.stringify({
    contents: [{ parts: [
      { text:
        'This is a photo of a fuel dispenser (petrol pump) electronic display. Find the cumulative total litres/volume counter: ' +
        'one long number with a decimal point and usually 2-3 decimals (for example 317635.470 or 990684.662). ' +
        'Ignore labels and tags such as "1N", "NOZZLE A1", "Cu.Vl", "Sale", and drop leading zeros. ' +
        'Also find the nozzle identifier shown on the same display: a short tag such as "1N" at the start of the number line, or the code in a ' +
        'label like "NOZZLE A1" (give just "A1"). If no nozzle tag is visible use null. ' +
        'Reply with ONLY JSON: {"reading":"<the number exactly as shown, with its decimals>","label":"<nozzle tag or null>"}. ' +
        'Use {"reading":null,"label":null} if no litre counter is clearly readable. Never guess digits you cannot see.' },
      { inline_data: { mime_type: 'image/jpeg', data: image } },
    ] }],
    generationConfig: { temperature: 0, maxOutputTokens: 80, responseMimeType: 'application/json',
      ...(thinkingOff ? { thinkingConfig: { thinkingBudget: 0 } } : {}) },    // no "thinking" = faster
  });
  const call = (thinkingOff) => fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
    { method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': key }, body: payload(thinkingOff) });

  try {
    let r = thinkingSupported === false ? await call(false) : await call(true);
    if (r.status === 400 && thinkingSupported !== false) {        // this model rejects the thinking setting: remember and retry without it
      thinkingSupported = false; r = await call(false);
    }
    const j = await r.json();
    if (!r.ok) {
      const code = j.error?.code || r.status;
      return res.status(code === 429 ? 429 : 502).json({ error: (code === 429 ? 'Free limit reached, wait a minute. ' : '') + (j.error?.message || 'Gemini error') });
    }
    const text = (j.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('');
    let out = {};
    try { out = JSON.parse(text.match(/\{[\s\S]*\}/)[0]); } catch { /* unreadable reply */ }
    const m = out.reading != null ? String(out.reading).replace(/,/g, '').match(/\d+(\.\d+)?/) : null;
    const label = out.label ? String(out.label).toUpperCase().replace(/NOZZLE/g, '').replace(/[^A-Z0-9]/g, '').slice(0, 6) : '';
    res.json({ reading: m ? m[0].replace(/^0+(?=\d)/, '') : null, label: label || null });
  } catch (e) {
    res.status(502).json({ error: e.message });
  }
}
