# Petro Stock: how the platform works (for a UX / performance review)

Source: read from the code. Nothing here was timed on the live site, so the lag notes in section 6 are likely causes, not measurements.

## 1. What it is
A web app (phone and laptop) for an Indian petrol pump. Two 12-hour shifts a day (Day, Night). The pump has petrol (MS) and diesel (HSD) meters and two underground tanks. Credit customers buy on credit and pay later. The owner wants to know, per shift: litres sold, money due, credit given, stock, and who handled what.

## 2. Who uses it and what they see
| Role | Bottom bar / side menu |
|---|---|
| Salesperson | Debt (add credit), My attendance |
| Manager (two kinds) | Debt, Close shift, Cash count, Customers, Workers, Attendance |
| Owner | Home, Shifts, Close shift, Cash count, History, Attendance, Customers, Settings (8 tabs) |
| Admin (separate portal at /admin) | Pumps, machines, tanks, people, look and logo, PDF layout, delete shift |

Sign-in: username and password (created by admin). Every action is checked per role on the server.

## 3. Main flows

### 3.1 Add a credit sale (salesperson, manager)
1. Pick a customer (photo cards or search). 2. Petrol/Diesel and ₹/Litres toggle (remembers a customer's habit after 5 identical entries). 3. Type the amount on an on-screen keypad. 4. Save. A 60-second undo, then "Add another".
Works offline: kept on the phone and sent later.

### 3.2 Close a shift (manager, and owner too): the longest flow
A step bar at the top, Back / Next at the bottom. Each step saves to the server as you type.
1. **Prices:** "No change" or "Price changed" then confirm.
2. **Dip and stock:** type the dip (cm.mm) for the petrol and diesel tanks; stock is worked out from a dip chart.
3. **Meters:** closing reading for each meter, typed or scanned with the camera (the photo is read by Gemini AI). A lower-than-opening reading is blocked unless "Meter reset" is marked with a reason. The scan photo is saved with the reading.
4. **Fuel load:** shown only if a tank's stock rose more than sales explain. Suggests a tanker load in multiples of 3 kL; confirm or "No load".
5. **Salesperson:** who was on each meter. Changing someone asks for confirmation.
6. **Credit:** confirm each credit entry of the shift (or "Confirm all"), edit, delete with reason, or add a missed one. Entries by someone not on duty are highlighted.
7. **Other sales:** oil, lubricant etc. (can be switched off).
8. **Next workers:** who is on the next shift.
9. **Report:** review and press Close shift.
After closing: "Shift submitted successfully", Download PDF, WhatsApp statements to customers (manager opens WhatsApp for each, then marks sent). Edit (with reason) is allowed only for the latest closed shift.
That is 8 to 9 screens and roughly 30 to 60 inputs per shift, done twice a day.

### 3.3 Owner: Shifts tab
- **Latest:** shifts the manager closed and the owner has not confirmed. Opening one shows the full report, Edit report, PDF, and **Confirm this shift**. After confirming, the manager cannot change it.
- **Completed:** all confirmed shifts, paged. Download a date range as CSV or as PDFs.
- The owner can also run Close shift himself (same flow as 3.2).

### 3.4 Customers and credit (owner, manager)
- Customer cards, highest debt first (#1 to #3 marked), filter Owing/All, search, pin a customer to be reminded when the section opens.
- Customer page: balance, "Record payment" (owner only; amount, cash/online, note), ledger table (hide columns), delete an entry with a reason (nothing is truly removed).

### 3.5 Cash count (manager, owner)
A note counter: choose who gave the cash, count notes ₹500 to ₹10 plus coins, save. Standalone record, not part of shift calculations. Owner sees all counts as cards (date and time, name, denominations, total) with filters; cards can be cancelled with a reason.

### 3.6 Other screens
- **Home (owner):** cash waiting, latest shift, sales trend, fuel stock, customers owing, worker shortage/excess.
- **History (owner):** every closed shift with machine rows (open, close, diff, rate, total, scan photo).
- **Attendance:** derived from closed shifts (who was on a meter or sold something).
- **Workers (manager):** add, rename, deactivate, dip chart paste.
- **Settings (owner):** connect to the Rojmel app.
- **Admin portal:** set up pumps, machines, tanks, people; look and PDF letterhead; delete a whole shift.

### 3.7 Rojmel (separate product at /rojmel)
A daily cash book and party ledger for shops, with its own sign-in, tables and screens. Linked to the pump app only by a signed server-to-server connection (pairing, test ping); no pump data flows yet.

## 4. Typical effort for a normal day
Two shift closes (about 9 steps each), 20 to 100 credit entries, confirm each shift as owner, optional cash counts, WhatsApp statements per customer who bought on credit.

## 5. UI conventions
Orange header in the pump company's colours, cards, big keypad on the credit screen, wizard with a step bar, bottom nav on phone and side menu on laptop, toasts for success, plain text for errors.

## 6. Likely causes of lag (from reading the code; not measured)
1. **Every tap is a network round trip.** Each saved value in the shift wizard is a server call that returns the whole shift again (about 7 database queries plus rebuilding the report), then the screen redraws. Dips save 0.25 s after typing, meters 0.45 s.
2. **Slow starts.** The app runs as many small serverless functions; each cold start opens a database connection (pool of 1) and runs a large "create tables if missing" script. The region is Mumbai; if the database is elsewhere, every query pays that distance.
3. **Many sequential queries.** The owner Shifts page and the customers list run queries one after another per shift or customer (no caching).
4. **Camera scan.** The scan sends a frame to Gemini about every 1.2 s, up to 12 times, per meter, and each result also builds and uploads a photo.
5. **PDF and report built in the browser** (jsPDF), loaded when pressed.
6. **No local cache.** Lists reload from the server each time a tab opens; only credit entries and cash counts are queued offline.

## 7. Where it feels complex (my view)
- 8 to 9 mandatory wizard steps, several of which are usually "no change" (prices, other sales, next workers, fuel load).
- Same information entered or confirmed twice: credit entries (salesperson adds, manager confirms, owner confirms the shift).
- Two similar-sounding places for the owner: Shifts and Close shift; 8 tabs on a phone.
- Mixed jargon: MS/HSD, dip, tally/confirm/close, "Needed", Latest/Completed.
- Features added in layers: cash count, attendance, pins, WhatsApp statements, Rojmel, all in one menu.
- Setup per pump (machines, tanks, dip charts) is technical and done in the admin portal.

## 8. Questions to ask an advisor
1. Which of the 9 close-shift steps can be removed, merged or defaulted to "no change"?
2. Should the manager's close and the owner's confirm be one action?
3. Is there a faster way to enter meter readings (camera-first, auto-advance)?
4. How should the owner's 8 tabs be reduced for a phone?
5. What is the minimum a salesperson needs to see?
6. How to make the app feel instant: save locally first and sync in the background, show cached lists at once?
7. Which numbers does the owner actually look at daily, and should Home show only those?
8. Should Rojmel stay inside this app at all?
