# Petro Stock

Petrol pump manager: camera meter scan -> automatic sales, fuel stock, dashboard.

## Deploy
1. **Backend + DB:** Render > New > Blueprint > this repo (uses `render.yaml`). Copy the API URL.
2. **Frontend (Vercel):** Root Directory `client`; env var `VITE_API_URL` = the API URL (no trailing slash); redeploy.
3. Check `<API URL>/api/health` returns `{"ok":true}`.

## Local
`docker compose up -d`, then `cd server && npm i && npm start`, `cd client && npm i && npm run dev`.

## Meter reading (free Gemini vision)
The scanner sends a camera frame to `client/api/read-meter.js` (Vercel function) which asks Google Gemini to read the litre counter.
1. Get a free key: https://aistudio.google.com/apikey (no billing needed).
2. Vercel > project > Settings > Environment Variables: `GEMINI_API_KEY` = your key. Optional: `GEMINI_MODEL` (default `gemini-3.5-flash-lite`).
3. Root Directory = `client`. Redeploy.
Free-tier requests may be used by Google to improve its products; do not photograph anything private.
