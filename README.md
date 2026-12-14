# Petro Stock

Petrol pump app: meter scanning (daily sales from reading differences) + customer debt ledger.
React (Vite) frontend + Vercel serverless functions in `client/api` + free Postgres.

## Roles (each device signs in with a PIN)
| PIN | Role | Can do |
|---|---|---|
| `PIN_SALES` | Sales person | add debt, add **online** payments |
| `PIN_STOCK` | Manager A | add debt (stock updates: planned) |
| `PIN_LEDGER` | Manager B | record payments (cash/online), void entries, customer ledgers, daily summary |

## Deploy (Vercel, Root Directory = `client`)
1. Create a free Postgres (Neon or Supabase) and copy its connection string.
2. Vercel > Settings > Environment Variables: `DATABASE_URL`, `PIN_SALES`, `PIN_STOCK`, `PIN_LEDGER`, `GEMINI_API_KEY` (see `client/.env.example`). Use 6-digit PINs.
3. Redeploy. Tables are created automatically on first use.

## Day-end WhatsApp statements
Managers open **📨 Day end**: each customer with transactions today, with a ready-made message. **📤 WhatsApp** opens WhatsApp with the message filled in (the manager presses Send), then **✓ Mark sent** records it. Uses WhatsApp click-to-chat links, so it is free and needs no WhatsApp Business account. Set the pump name in `client/src/config.js`.

## Debt ledger
Append-only: every credit sale and payment is a ledger line; a customer's balance is the sum. Nothing is deleted, only voided with a reason.
Entries made with no signal are kept on the phone and sent later (safe to resend: duplicate-protected).

## Meter reading
`client/api/read-meter.js` sends a camera frame to Google Gemini (free tier) to read the litre counter and the nozzle tag.
Optional `GEMINI_MODEL` (default `gemini-3.5-flash-lite`).
