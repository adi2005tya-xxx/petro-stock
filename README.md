# Petro Stock

Petrol pump app: meter scanning (daily sales from reading differences) + customer debt ledger.
React (Vite) frontend + Vercel serverless functions in `client/api` + free Postgres.

## Roles (each device signs in with a PIN)
| PIN | Role | Can do |
|---|---|---|
| `PIN_SALES` | Sales person | add debt, add **online** payments |
| `PIN_STOCK` | Manager A | add debt, close shifts, workers |
| `PIN_LEDGER` | Manager B | everything Manager A can, plus record payments (cash/online), void entries, customer ledgers |

## Deploy (Vercel, Root Directory = `client`)
1. Create a free Postgres (Neon or Supabase) and copy its connection string.
2. Vercel > Settings > Environment Variables: `DATABASE_URL`, `PIN_SALES`, `PIN_STOCK`, `PIN_LEDGER`, `GEMINI_API_KEY` (see `client/.env.example`). Use 6-digit PINs.
3. Redeploy. Tables are created automatically on first use.

## Shift close (managers) — 2 shifts a day
**Close shift** tab: a 7-step wizard. Each step saves immediately, so it can be resumed.
1. Prices (confirm or change) 2. Dip & stock (opening, fuel received, dip) 3. Meters (closing per nozzle; scan or type; opening is carried over)
4. Salesperson per nozzle 5. Confirm credit/payment entries (or add missed ones) 6. Additional sales (oil, lubricant) 7. Report, lock, PDF.
Report layout: date/day/shift, dip & stock, machines (petrol first), new sale, additional sales, credit (left) and worker-wise collection (right). Worker-wise: sales = fuel on their meters + their extra sales; credit = credit given on those fuels (shared by litres when several people work one fuel); collection = sales - credit.
Credit entries can be edited (amount, fuel, note) before the shift is closed; the old values are kept in `ledger_edits`.
Locked shifts are kept as history (past shifts list, PDF re-download). Only the most recent closed shift can be edited, with a reason (audit trail kept).
After locking, WhatsApp statements can be sent to the customers who had credit/payments in that shift (free click-to-chat links; manager presses Send, then Mark sent).
Pump layout (meters, tanks, default prices, assumed first openings) is in `client/shared/pump.js`.
Dip step: type the dip as cm.mm (e.g. 150.7); stock = VOLUME(cm) + mm x DIFF from the tank's dip chart. The default chart (20 KL tank, 210 cm dia x 625 cm) is in `client/shared/dipchart.js`; paste your own chart under Workers > Tank dip charts.
Meters step: one scan session reads meter after meter and assigns each reading to the right meter from the last closing readings.

## Debt ledger
Append-only: every credit sale and payment is a ledger line; a customer's balance is the sum. Nothing is deleted, only voided with a reason.
Entries made with no signal are kept on the phone and sent later (safe to resend: duplicate-protected).

## Meter reading
`client/api/read-meter.js` sends a camera frame to Google Gemini (free tier) to read the litre counter and the nozzle tag.
Optional `GEMINI_MODEL` (default `gemini-3.5-flash-lite`).

## Admin portal (`/admin`)
Open `https://<your-app>/admin`. For now it needs **no password**; to lock it later, set `ADMIN_PASSWORD` in Vercel. From there you can:
- add a petrol pump (name, city, phone), choose the **total machines**, and name every machine and meter (e.g. "M1 Petrol");
- create the **owner** login, and later add **managers** and **workers** (username + password shown once; copy or send on WhatsApp);
- edit machines, meters, tanks; reset passwords; disable a person or a whole pump.

Once any pump user exists, the main app signs in with **username + password** only (the old PIN / role cards stop working).
Not yet done: separating each pump's data and using its own machine layout in the shift screens.

## Owner (dashboard and cash tally)
The **owner** login (create it in `/admin`, or set `PIN_OWNER`) sees: cash waiting to be counted, the latest shift (sales, petrol/diesel, credit, cash needed), sales trend, fuel stock, customers owing, and each worker's cash short/excess over 30 days. It has a phone layout (bottom tabs) and a laptop layout (side menu and grid).
Flow: the manager closes a shift, it appears under **Tally**, the owner enters the cash counted per worker against **Needed**, and confirms. A closed shift that has been tallied cannot be edited by the manager until the owner reopens it. Shortages stay with that shift (no running balance yet).

## Payments, company look, PDF letterhead
- **Only the owner records payments** from credit customers (Customers tab, "Record payment"). Managers and workers can only add credit sales; managers confirm the owner's payments when closing a shift. Voiding a payment is also owner-only.
- Choosing a pump type in `/admin` (Look & settings) saves at once and applies the company's colours and logo (IOCL, BPCL, HPCL logos are bundled in `client/public/logos`; other types show a name badge until a logo is uploaded). The pump's sign-in page (`/<code>`) wears the same colours and logo.
- **PDF report sheet** (admin): a letterhead (logos + 3 lines, or one banner picture), your own A4 sheet behind the report, and a print area set in millimetres from each edge.

## Collections (instalments) and the next crew
- Owners often take cash from a salesperson several times in a shift. In the owner's **Tally** tab, **Collecting cash now** lists the people on the running shift; each time, **＋ Add collection** records the notes counted (500, 200, 100, 50, 20, 10) plus any loose money. Entries are numbered i, ii, iii per person.
- When the manager closes the shift, **Needed** appears next to what was collected; the owner adds the final instalment, sees the net, and confirms. Everything is kept and shown, and removable by the owner until the tally is confirmed.
- Just before closing a shift, the manager chooses **who works the next shift** (the same people are pre-selected). Those names are ready for collections, and start on the meters when the next shift is opened.
- The PDF has a **Cash collected (notes)** section: per person, one column per instalment, a row per note value, and totals. Once the tally is confirmed, **Cash tally** replaces **Collection**.

## Several shifts at once, history, and manager screens
- Cash collection is tied to a **shift** (date + shift number), not to "today". The owner's **Collecting cash** card shows every shift that is not finished (closed ones waiting for the count, the running one, and the next ones, 3-4 together) as chips; pick the shift the cash belongs to. A late entry (a holiday, a delayed count) is saved against the right shift with the day it was really collected.
- The owner's **History** tab lists every closed shift with its machines: Open, Close, Diff, Rate, Total (Open = the present reading, Close = the previous one, like the report).
- Step 1 of closing: **No change** and **Price changed** both stay active; changing ends with **Confirm prices**.
- Cash the owner takes from creditors is not in the manager's step-5 list; it simply counts in the shift when it is closed.

## Attendance
Attendance comes from the closed shifts: a person is present in a shift when they were on a meter or sold something in it (no extra entry). **Salespeople** (signing in with their own name) see a monthly calendar, one dot per shift (left = Day, right = Night). **Managers and the owner** see, per month, the names on each date shift by shift, and a cumulative table (name, Day, Night, total). The link between a login and a person in the Workers list is the name, so they must be spelled the same.

## Owner: Tally page
Opening Tally shows a card for every shift still to tally (collapsed); tap one to open it: on duty, collections, then the shift report as tables. **✎ Edit report** lets the owner correct a closed report: the tally is reopened if needed, a reason is asked (kept in the history), the shift opens in the editor and is closed again from there (only the most recent shift can be edited). **Complete tally — all N ready shifts** at the end confirms every shift that has collections from everyone.

## Cash count and meter safety
- **Cash count** (tab for the manager and the owner, never salespeople): a note counter. Pick who gave the cash (on-duty workers, all workers or a typed name), count ₹500 to ₹10 notes and coins, save. The total is worked out on the server. Records cannot be edited; the person who saved it (same day) or the owner can cancel one with a reason, and it stays listed struck through. The owner sees all counts (date range and name filters, per-day totals, notes breakdown); a manager sees their own counts of today. Offline counts are kept on the phone and sent later with a client id (no duplicates). It is not connected to the shift calculations. Table `cash_counts`; the API rides on `/api/shifts` (`?cashcount=meta|list`, actions `cashcount_add`, `cashcount_cancel`).
- **Meters step:** a closing reading below the opening one is refused ("Closing reading cannot be less than opening (X)"); the owner or manager can mark **Meter reset / rolled over** with a reason (audited, the meter then counts again from zero). The picture used by the camera scan is saved with the reading (small JPEG, shown as a thumbnail, tap to enlarge, also in the owner's History; not in the PDF). Each reading is recorded as scanned or typed.

## Rojmel (`/rojmel`): daily cash book and ledger

A separate product that shares only this repo and the Vercel project with the pump app. Own tables (`rj_*`), own sign-in, no pump data. Built on a double-entry book: every entry is a balanced voucher, and balances are always computed from the entries.

- **The screen is a paper rojmel**: JAMA | NAAM columns (first JAMA line = pichli shillak, the previous locked day's closing; after the day is locked the last NAAM line is aaj ki shillak and both totals match), click-to-add inline rows, J / N / / shortcuts, a learned recent list (action + party combos from the last 7 days, owner can pin), JAMA | NAAM tabs and a floating + on phones, top navigation on desktop, A4 print view. No bank account is needed to start; one can be added from the entry itself. Khata (party statements) and Reports (daily register + CSV) are simple first versions.
- **Phases 1 and 2 are built**: books and posting engine, onboarding wizard, new entry, quick buttons, day view (phone and wide), day close with count / lock / reopen, reversals, audit log, roles, approvals, offline queue with sync, PWA, Hindi / Marathi / English. Not built yet: party khata screen, bank statement matching, reports, CA layer, notifications, recurring entries (see the build prompt phases 3 to 5).
- **Engine**: `shared/rojmelEngine.js` (pure, used by the API and the app). Money is integer paise inside, never floats.
- **Deleting**: an entry is deleted for good (not reversed) with the owner's delete PIN (set in Settings, or the first time you delete). Locked days refuse it, the day close's own entries cannot be deleted, and the audit log keeps a snapshot of what was removed. The person who just entered something can Undo it for 90 seconds without the PIN. The database still refuses any update or delete that does not come through this PIN-checked path.
- **Rules in the database** (`api/_lib/rojmel/schema.js`): vouchers balance (deferred trigger), posted rows can never be updated, and deleted only through the PIN-checked API path, locked days and periods refuse new vouchers, row-level security on `business_id`. RLS only bites when the database role has no BYPASSRLS (the Supabase `postgres` role does), so every query also filters by business in the API.
- **Sign-in is off for now** (people pick who they are). Set `ROJMEL_LOGIN=1` in Vercel for phone + PIN sign-in with a lock-out after repeated wrong PINs.
- **API**: `/api/health?rojmel=1&view=...` (rides on the health function because of the function limit). Code in `api/_lib/rojmel.js` and `api/_lib/rojmel/`.
- **Tests**: `npm run test:rojmel` (engine unit tests, and the API against a real Postgres via PGlite: 50 mixed entries against a hand calculation, locks, reversals, approvals, sync, isolation between books, PIN login).
- The first version's tables (`rojmel_*`) are no longer used and can be dropped by hand.

## Pump ↔ Rojmel link (server to server)
The two apps can be paired so they can send each other signed messages. This first piece only does pairing, signing, retries, status, key rotation, disconnect and a test ping. No shift or payment data moves yet (`shift.tallied`, `shift.reversed` and `payment.received` answer 501).

- **Pairing (owner only on both sides).** Rojmel → Settings → *Connect petrol pump app* shows a one-time 8 letter code (10 minutes, stored only as a SHA-256 hash). Pump → Settings → *Connect rojmel app*: type the code. The pump's **server** claims it at Rojmel, the Rojmel owner presses Confirm, and the pump's server fetches the shared secret exactly once with its claim token. 5 claims per address per 10 minutes; a code locks after 5 wrong tries.
- **Tables.** Pump `pp_connections / pp_outbox / pp_inbox / pp_sync_audit`, Rojmel `rj_connections / rj_link_codes / rj_outbox / rj_inbox / rj_sync_audit`, each with row-level security by `business_id` (like the rest of Rojmel it only bites for non-superuser database roles). They live in the same Postgres today but share nothing. To move Rojmel to its own project and database later, change its `DATABASE_URL` and the address stored in the connection; the protocol does not change.
- **Messages.** `POST <remote>/api/sync/events` with `X-Connection-Id`, `X-Event-Id`, `X-Timestamp` and `X-Signature` = hex HMAC-SHA256(secret, `timestamp.event_id.rawBody`). The receiver checks, in order: active connection, 5 minute clock window, constant-time signature over the raw bytes (the previous key is also accepted for 24 hours after a rotation), permission, replay (`duplicate: true`), then processes in a transaction and records it in the inbox. 256 KB body limit, 60 events a minute per connection, 10 bad signatures in a row suspend the connection.
- **Secrets.** Encrypted with AES-256-GCM. No new Vercel setting is needed: the key is derived from secrets the project already has (`SESSION_SECRET`, `DATABASE_URL`, the PINs); `CONNECTION_ENC_KEY` is used instead if someone sets it. If those change, disconnect and connect again. Secrets and signatures are never logged and never sent to a browser.
- **Retries.** Events are written to the outbox in the same transaction as the action that caused them and tried at once. Waits 1 min, 5 min, 15 min, 1 h, 6 h, then every 6 h; given up after 3 days. Vercel Hobby only allows a daily cron, so due retries also run when the owner opens the card, after Rojmel requests (about once a minute) and from the daily sweep (`/api/cron/outbox`), and the owner has a *Retry now* button. A 401/403 reply stops retrying and shows "Connection problem — reconnect".
- **Routes** (all served by `api/health.js`, see `vercel.json`): pump `/api/connections[/link|send-test|rotate|disconnect|retry|log]`, `/api/sync/events`, `/api/sync/status`; Rojmel the same under `/rojmel/api/...` plus `link-code`, `claim`, `claim-status`, `confirm`, `reject`.
- **Tests:** `npm run test:sync` (pairing, signing, replay, permissions, rotation, disconnect, outbox backoff).
