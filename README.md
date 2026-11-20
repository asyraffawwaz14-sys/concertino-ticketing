# Concertino Ticketing — Phase 2 (auth)

Responsive ticketing frontend for Concertino Jakarta, built with Next.js 15, TypeScript, Tailwind v4 and Supabase Auth.

## Start

```bash
npm install
cp .env.example .env.local   # fill NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
npm run dev -- -p 3002
```

Open http://localhost:3002

### Supabase settings

*Authentication → URL Configuration*:

- Site URL: `http://localhost:3002` (production: the real domain)
- Redirect URLs: `http://localhost:3002/auth/confirm` and the production equivalent

The `/auth/confirm` route accepts both the default email link (`?code=`) and custom templates using `?token_hash={{ .TokenHash }}&type=email`. Custom templates work from any browser; the default one only works in the browser where the user registered.

### Email (SMTP and templates)

Supabase's built-in mailer only delivers to members of your Supabase team and is heavily rate limited, so real customers won't receive verification emails until custom SMTP is set up.

1. **Sender mailbox:** `admin@concertinojakarta.agenzkreatifindonesia.com` (hPanel → *Email*; included with the Business plan).
2. **Supabase → Authentication → Emails → SMTP Settings** → *Enable custom SMTP*:
   - Sender email: `admin@concertinojakarta.agenzkreatifindonesia.com`, sender name: `Concertino Jakarta`
   - Host: `smtp.hostinger.com`, port: `465`
   - Username: the full mailbox address; password: the mailbox password
3. **Authentication → Rate Limits:** raise *emails per hour* to fit expected sign-ups (e.g. 100).
4. **Authentication → Emails → Templates:** paste the HTML from `supabase/templates/`:
   - *Confirm signup* → `confirm-signup.html` (subject: `Confirm your Concertino account`)
   - *Reset password* → `reset-password.html` (subject: `Reset your Concertino password`)
   - *Magic link* → `magic-link.html` (subject: `Your Concertino sign-in link`)
5. **URL Configuration:** Site URL must be `https://concertinojakarta.agenzkreatifindonesia.com` (templates build links from `{{ .SiteURL }}`), and Redirect URLs must allow `https://concertinojakarta.agenzkreatifindonesia.com/**`.

To keep mail out of spam, add SPF, DKIM and DMARC for the sender domain (hPanel → *Email* → *Connect domain* shows the records; they are set automatically when the domain uses Hostinger DNS).

## Database

Current shows: **Concertino Jakarta: December Concert**, 19 December 2026, matinee and evening, at Shoemaker Auditorium, Cikini (`supabase/events/2026-12-19-shoemaker.sql`). 210 seats each: a 14-seat VVIP row in front (invitation only), then rows A–J with an 11-seat left block and 9-seat right block; the FOH desk takes the last 4 places of row J on the right (196 paid seats). Categories, two rows each: VIP – Diamond (A–B), CAT 1 – Ruby (C–D), CAT 2 – Jamrud (E–F), CAT 3 – Sapphire (G–H), CAT 4 – Gold (I–J). Both are drafts until prices and times are set.

Migrations live in `supabase/migrations/` and are applied in filename order (Supabase CLI `supabase db push`, or paste each file into the SQL Editor). `supabase/seed.sql` adds a starter event, *The Prelude*: rows A–J, 32 seats per row in 4 blocks of 8 (320 seats), A–E Sapphire and F–J Gold.

- `profiles` — one row per user, created by a trigger on sign-up; `role` is `customer`, `admin` or `crew`. Only admins (or the SQL Editor) can change roles.
- `venues`, `seats` — physical layout per venue.
- `events`, `ticket_tiers`, `event_seats` — what is on sale, at which price, and each seat's status for that event.

Seat holds (Phase 2) go through database functions, never direct table writes:

- `get_seat_map(event)` — seat status for everyone; `mine` marks the caller's own holds. Who holds a seat is never exposed.
- `hold_seats(event, seats[])` — signed-in users only. Holds all requested seats for 10 minutes or none (`seat_unavailable`), up to the event's `max_seats_per_order` (`too_many_seats`). Concurrent buyers queue on row locks, so a seat can't be held twice.
- `release_seats(event, seats[] | null)` — releases the caller's holds.

Expired holds count as available immediately and are reclaimed by the next `hold_seats`.

Layout details: `seats.row_order` orders rows (VVIP = 0), `venues.layout.markers` draws non-seat areas like the FOH desk, and `ticket_tiers.invitation_only` seats can only be checked out with a free code that has **Can claim VVIP invitation seats** (`includes_vvip`). A zero-total order without a code is refused (`price_not_set`), so an unpriced show can't give seats away. Drafts are visible to staff for preview (linked from `/admin`) but can't be held.

Row Level Security: visitors read published events, tiers and seat status; only admins write.

**Team roles:** in **/admin → Team**, enter the email of someone's Concertino account (they must register first) and choose **Crew** (door check-in only) or **Admin** (everything). Members can be switched or removed there. `admin_set_role` refuses to demote the last admin, and every change is logged in `role_changes`.

## Payments: manual transfer (current default)

While the payment gateways are under review, orders are paid by bank transfer or QRIS and confirmed by an admin. The mode lives in `payment_settings` and is switched in **/admin → Payment settings**.

1. Buyer holds seats → **Checkout** creates the order and locks the seats for the configured window (default 60 minutes).
2. The order page shows the amount, bank account, QRIS and the order code to use as the transfer note. The buyer uploads a proof (private `payment-proofs` bucket); seats then stay locked for 48 hours.
3. Admin opens **/admin**, views the proof and clicks **Confirm paid** (seats become sold) or **Reject** with a note (seats are released).

First-time setup: sign in as admin → **/admin → Payment settings** → enter bank, account number, account holder and upload the QRIS image → Save.

When Midtrans is approved, add its keys (below) and switch the mode to **Midtrans** in the same screen. Orders already created keep their original method.

## Managing events (admin)

**/admin** lists every event (drafts included); click one to open **/admin/events/[id]**:

- **Details & publishing**: title, subtitle, description, date, start and door times (WIB) or *time to be announced*, venue, max seats per buyer, and **Save & publish / Unpublish / Cancel show**.
- **Categories & prices**: rename, price and recolour each category, with live counts of sold, held, blocked and remaining seats.
- **Block seats**: pick seats on the map and block them (crew, cameras, broken seats) or release them. Held, in-checkout and sold seats can't be blocked.

Database guards: an event can't be published while a paid category is priced at Rp0 (`unpriced_tiers`), and a published event's paid prices can't be set to Rp0. Blocking goes through `admin_block_seats` (admins only). Price changes apply to new orders; existing orders keep the price they were created with.

## Promo and invitation codes

Admins create codes in **/admin → Promo & invitations**: type (Invitation, KOL, Sponsor, Media, Promo), who it's for, benefit (free seats, % off or Rp off), max uses, seats per use, expiry and notes. Codes are generated as `KOL-XXXXXX`-style strings that are hard to guess.

Buyers enter the code after holding seats and before checkout. `check_promo` previews it against their held seats; `create_order` applies it under a row lock so `max_uses` can't be exceeded. A code that brings the total to Rp0 books the seats immediately (`payment_type = invitation`), with no transfer needed.

Every redemption is an order linked to its code, so the admin table shows uses, seats issued, amount waived and who redeemed each code. Deactivating a code stops new redemptions without touching existing orders. Buyers can cancel an unpaid transfer order (before uploading a proof) to restart checkout with a code.

## E-tickets

When an order becomes paid (Midtrans settlement, admin-confirmed transfer, or a free invitation), `finalize_order` issues one row in `tickets` per seat inside the same transaction. Each ticket has a 64-character random `token`; a partial unique index allows only one live ticket per seat.

- `/tickets` lists the signed-in user's tickets; `/tickets/[id]` shows one full-screen for the door. QR codes are rendered server-side as SVG with the `qrcode` package.
- The QR encodes `https://<domain>/scan/<token>`. Admins and crew who open it see whether the ticket is valid, already used or void; anyone else sees a neutral message, and RLS hides ticket data from them even with the token.
- Tickets are never written directly by clients; check-in (Phase 6) will mark them `used` through a function.

## Door check-in

**/check-in** (admins and crew): pick the show being worked, tap **Start camera** and point at guests' QR codes. Scanning runs in the page with `jsqr`, so it works in any mobile browser including iOS Safari (HTTPS required for camera access); a code can also be pasted. Results show large: **CHECKED IN**, **ALREADY CHECKED IN** (with the first time), **WRONG SHOW**, **TICKET VOID** or **NOT A VALID TICKET**. The side panel shows guests in per category and the latest scans, refreshing every 15 seconds.

- `check_in_ticket(token, event)` locks the ticket row, so two scanners can't admit the same ticket, and refuses tickets for another show without using them up.
- `undo_check_in(ticket)` (admins only) reverses a mistaken check-in.
- Every scan is written to `check_ins` (staff-readable audit log).
- Crew who open a QR with the phone camera land on `/scan/<token>`, which now has a **Check in guest** button.

To give someone door access, add them as **Crew** in **/admin → Team**.

## Emails to buyers

Sent from the server through Hostinger SMTP (`src/lib/mailer.ts`, templates in `src/lib/emails.ts`):

| When | To | Email |
| --- | --- | --- |
| Buyer uploads a transfer proof | Buyer | Proof received, payment awaiting admin verification, seats reserved |
| (same) | Admin (`ADMIN_NOTIFY_EMAIL`) | New transfer to verify, link to /admin |
| Admin confirms, Midtrans settles, or an invitation is claimed | Buyer | E-tickets: one inline QR per seat plus a link to /tickets |
| Admin rejects | Buyer | Payment not verified, with the admin's note |

`order_emails` records each kind once per order (`claim_order_email` / `release_order_email`), so retries and double clicks never send duplicates, and a failed send can be retried. Proof uploads and admin reviews go through `/api/orders/[id]/proof` and `/api/admin/orders/[id]/review` so the server can send mail after the database change.

Setup: add `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` and optionally `ADMIN_NOTIFY_EMAIL` to `.env.local` and Hostinger's environment variables (see `.env.example`). Without `SMTP_PASS` the site works normally and emails are skipped.

## Payments (Midtrans)

Flow: hold seats → **Checkout** creates an order (`create_order`) and keeps the seats locked for 15 minutes → the customer pays on the Midtrans Snap page → Midtrans calls our webhook → the server verifies the signature, re-reads the transaction from Midtrans, checks the amount, and calls `finalize_order`, which marks the seats sold (or releases them on expiry, cancellation or failure). A payment that arrives after its seats were released marks the order `conflict` for a manual refund.

Setup (start with **Sandbox**):

1. Midtrans Dashboard (sandbox) → *Settings → Access Keys*: copy the **Server Key**.
2. Supabase → *Project Settings → API Keys*: copy the **service_role / secret** key.
3. Put both in `.env.local` **and** in Hostinger's environment variables, then redeploy:
   - `MIDTRANS_SERVER_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `MIDTRANS_IS_PRODUCTION=false`
4. Midtrans Dashboard → *Settings → Payment → Notification URL*: `https://concertinojakarta.agenzkreatifindonesia.com/api/midtrans/notification`
5. Test with the [Midtrans sandbox simulator](https://simulator.sandbox.midtrans.com/) (e.g. QRIS or a virtual account).

Without the keys, checkout answers "Payments are not configured yet." Switch to production only after Midtrans approves the merchant account: use the production Server Key and set `MIDTRANS_IS_PRODUCTION=true`.

## Routes

- `/` — homepage, featuring the next published event
- `/events/[slug]` — event details and ticket categories
- `/events/[slug]/seats` — live seat map; signed-in users hold up to 6 seats for 10 minutes, then check out
- `/orders/[code]` — order status (owner only): Midtrans link, or bank/QRIS details and proof upload for manual transfer
- `/api/checkout` — creates the order and Midtrans payment page
- `/api/midtrans/notification` — Midtrans webhook
- `/seats` — redirects to the next event's seat map
- `/login`, `/register` — Supabase email + password auth
- `/forgot-password`, `/reset-password` — password reset by email
- `/account` — signed-in member area (protected by `src/middleware.ts`)
- `/auth/confirm` — email verification callback
- `/auth/signout` — POST to sign out
- `/tickets`, `/tickets/[id]` — the user's e-tickets with QR codes
- `/scan/[token]` — QR target; staff see ticket validity
- `/admin` — admins only: orders with transfer proofs to confirm or reject, sales and invitation totals, promo & invitation codes, payment settings, team roles
- `/check-in` — admins and crew: camera QR scanning, live door stats, recent scans

**Important:** Accounts, event data and orders are real. Payments are manual transfers confirmed by an admin until a gateway is approved. Do not use this to sell tickets.

## Deploy to Hostinger (Node.js Web App)

Production domain: `https://concertinojakarta.agenzkreatifindonesia.com`. Requires the Business or Cloud plan. Auth and data stay in Supabase.

1. **Create the web app:** hPanel → *Websites* → *Add website* → *Node.js Web App*. Choose *Import Git repository* → *Connect with GitHub* → pick `concertino-ticketing`, branch `main`.
2. **Build settings:**
   - Framework preset: **Next.js**
   - Node version: **22**
   - Root directory: `/`
   - Package manager: npm
   - Build command: `npm run build`
   - Start command: `npm start`
   - Output directory: `.next`
3. **Environment variables** (set them **before** the first build, since `NEXT_PUBLIC_*` is embedded at build time):
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
4. **Domain:** in the web app's *Domains* settings, connect `concertinojakarta.agenzkreatifindonesia.com`.
   - If `agenzkreatifindonesia.com` uses Hostinger DNS, hPanel creates the record automatically.
   - Otherwise add the CNAME or A record hPanel shows at your DNS provider.
   - Wait for SSL to turn active (usually minutes, up to 24 hours for DNS).
5. **Supabase → Authentication → URL Configuration:**
   - Site URL: `https://concertinojakarta.agenzkreatifindonesia.com`
   - Redirect URLs: add `https://concertinojakarta.agenzkreatifindonesia.com/auth/confirm` (keep the localhost one for development)
6. Every push to `main` redeploys automatically. Saving environment variables also triggers a redeploy.

Before selling real tickets, implement seat locking, Midtrans payment verification and admin roles, and run a security review.
