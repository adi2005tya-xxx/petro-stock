# Petro Stock

Petrol pump manager: camera meter scan -> automatic sales, fuel stock, dashboard.

## Deploy
1. **Backend + DB:** Render > New > Blueprint > this repo (uses `render.yaml`). Copy the API URL.
2. **Frontend (Vercel):** Root Directory `client`; env var `VITE_API_URL` = the API URL (no trailing slash); redeploy.
3. Check `<API URL>/api/health` returns `{"ok":true}`.

## Local
`docker compose up -d`, then `cd server && npm i && npm start`, `cd client && npm i && npm run dev`.

## Meter reading (vision)
The scanner sends a camera frame to `client/api/read-meter.js` (Vercel serverless function), which asks Claude to read the litre counter.
Set `ANTHROPIC_API_KEY` in Vercel > Settings > Environment Variables (Vercel project Root Directory = `client`), then redeploy.
