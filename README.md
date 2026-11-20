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

Migrations live in `supabase/migrations/` and are applied in filename order (Supabase CLI `supabase db push`, or paste each file into the SQL Editor). `supabase/seed.sql` adds a starter event, *The Prelude*: rows A–J, 32 seats per row in 4 blocks of 8 (320 seats), A–E Sapphire and F–J Gold.

- `profiles` — one row per user, created by a trigger on sign-up; `role` is `customer`, `admin` or `crew`. Only admins (or the SQL Editor) can change roles.
- `venues`, `seats` — physical layout per venue.
- `events`, `ticket_tiers`, `event_seats` — what is on sale, at which price, and each seat's status for that event.

Seat holds (Phase 2) go through database functions, never direct table writes:

- `get_seat_map(event)` — seat status for everyone; `mine` marks the caller's own holds. Who holds a seat is never exposed.
- `hold_seats(event, seats[])` — signed-in users only. Holds all requested seats for 10 minutes or none (`seat_unavailable`), up to the event's `max_seats_per_order` (`too_many_seats`). Concurrent buyers queue on row locks, so a seat can't be held twice.
- `release_seats(event, seats[] | null)` — releases the caller's holds.

Expired holds count as available immediately and are reclaimed by the next `hold_seats`.

Row Level Security: visitors read published events, tiers and seat status; only admins write. To grant a role:

```sql
update public.profiles set role = 'admin'  -- or 'crew'
where id = (select id from auth.users where email = 'person@example.com');
```

## Routes

- `/` — homepage, featuring the next published event
- `/events/[slug]` — event details and ticket categories
- `/events/[slug]/seats` — live seat map; signed-in users hold up to 6 seats for 10 minutes (checkout not enabled yet)
- `/seats` — redirects to the next event's seat map
- `/login`, `/register` — Supabase email + password auth
- `/forgot-password`, `/reset-password` — password reset by email
- `/account` — signed-in member area (protected by `src/middleware.ts`)
- `/auth/confirm` — email verification callback
- `/auth/signout` — POST to sign out
- `/admin` — admins only (quota demo for now)
- `/check-in` — admins and crew only (scan simulation for now)

**Important:** Accounts and event data are real, but no orders, tickets, payments or check-ins are created yet. Midtrans checkout, e-tickets and the admin editor are still to be built. Do not use this to sell tickets.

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
