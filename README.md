# Petro Stock

Petrol pump manager: camera meter scan -> automatic sales, fuel stock, dashboard.

## Deploy
1. **Backend + DB:** Render > New > Blueprint > this repo (uses `render.yaml`). Copy the API URL.
2. **Frontend (Vercel):** Root Directory `client`; env var `VITE_API_URL` = the API URL (no trailing slash); redeploy.
3. Check `<API URL>/api/health` returns `{"ok":true}`.

## Local
`docker compose up -d`, then `cd server && npm i && npm start`, `cd client && npm i && npm run dev`.

## Meter reading
Free, on-device reader for dot-matrix LCD displays (`client/src/reader/`). It starts with built-in digit shapes and learns your display
whenever you confirm a reading. No API key or backend needed.
