# CircuitX'26 – Santa Doom

Website for CircuitX'26, a 16-hour overnight hackathon by IEEE PES and IEEE CASS at BMS Institute of Technology and Management (19–20 December 2026). Live at https://circuitx26.vercel.app

**Stack:** Next.js 16 (App Router) · React 18 · TypeScript · plain CSS (`src/styles`, plus a few CSS modules) · Supabase (database, Google sign-in, private photo storage) · Vercel (hosting + Web Analytics) · lucide-react icons.

## What's in the site

| Area | Route | Notes |
| --- | --- | --- |
| Home | `/` | Hero countdown, partner logos, journey (six gauntlet stones), prizes, announcements, FAQs |
| About, Themes, Schedule, FAQ & contact | `/about` `/themes` `/schedule` `/faq` | Content comes from `src/config` and `src/data` |
| Team | `/team` | Approved organisers only, read through a safe database function |
| Organisers form | `/join-team` | Google sign-in; organisers submit details and a cropped photo |
| Build timer | `/timer` | Big-screen 16-hour clock for the venue (see below) |
| Legal | `/privacy` `/terms` | |
| Admin panel | `/admincircuitx` | Google sign-in, allow-listed admins only |

Old URLs such as `/guidelines`, `/domains` and `/announcements` redirect to their new homes (see `next.config.mjs`).

## Run it locally

Requires **Node.js 22 or newer**.

    npm install
    npm run dev      # http://localhost:3000
    npm run lint
    npm run build && npm start

Create `.env.local` in the project root:

    NEXT_PUBLIC_SUPABASE_URL=your-project-url
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=your-publishable-key
    NEXT_PUBLIC_SITE_URL=https://circuitx26.vercel.app   # optional

These are public keys; no secret keys are used anywhere. Access is enforced by row level security in the database.

> This repo uses a recent Next.js. Before changing framework-level code, read the guides in `node_modules/next/dist/docs/` (see `AGENTS.md`). Note that `src/proxy.ts` is the Next 16 replacement for middleware.

## Where to edit things

| What | Where |
| --- | --- |
| Event facts: dates, venue, build start/end, team size, registration status and links, contacts, social links, prize amounts, nav | `src/config/event.ts` |
| Registration button | Set `registration.status` to `"open"` and fill `registration.unstopUrl`; every button updates. Set `registration.pptTemplateUrl` to show the template download |
| FAQs | `src/data/faqs.ts` |
| Schedule page | `src/data/schedule.ts` |
| Themes and focus areas | `src/data/themes.ts` |
| Announcements | Admin panel (stored in Supabase). `src/data/announcements.ts` is the old hard-coded list and is no longer used |
| Journey steps on the home page | `src/components/Route.tsx` |
| Colours, fonts, global styles | `src/styles/base.css` (tokens at the top), `sections.css`, `art.css` |
| Logos, art, social image | `public/brand`, `public/art`, `public/logos`, `public/og.jpg`; gauntlet image in `src/img` |
| Session timeouts | `src/lib/session-policy.ts` |

If the official start or end time changes, update `build.start` / `build.end` in `event.ts` and the matching entries in `schedule.ts`, so the home countdown and schedule page agree with the timer.

## Supabase setup (once)

1. Create a Supabase project and copy its URL and publishable key into the env vars above.
2. Run the files in `supabase/migrations/` **in order** in the SQL Editor:
   1. `20261121000000_init.sql` – admins, teams, organiser submissions, form switch, audit log, photo bucket, security rules
   2. `20261121010000_grants.sql`
   3. `20261122000000_society.sql`
   4. `20261122010000_public_team.sql` – public Team page support
   5. `20261123000000_announcements.sql`
   6. `20261124000000_member_edit_guard.sql`
   7. `20261201000000_event_timer.sql` – build timer (safe to run again)
3. In the init migration, change the seeded super admin email to your own Google account before running it (or insert your row into `admins` afterwards).
4. **Authentication → Providers:** enable Google. **Authentication → URL configuration:** add your site URL and `http://localhost:3000`, and allow the redirect `/auth/callback` on both.

## Admin panel

Sign in at `/admincircuitx` with an allow-listed Google account. Admins and their modules are managed by super admins on the Admins page.

| Module | Permission | What it does |
| --- | --- | --- |
| Team management | `team.manage` | Review organiser submissions, approve or reject, set roles, show or hide on the Team page, export CSV, open or close the organisers form, manage the teams list |
| Announcements | `announcements.manage` | Publish, edit, unpublish or delete announcements; mark one to open as a popup |
| Build timer | `timer.manage` | Control the live `/timer` screen (below) |
| Admins | super admin only | Add admins and choose which modules each can use |

Admin sessions end after 30 minutes idle (1 hour maximum); the organisers form after 10 minutes idle (30 minutes maximum). Every admin action is written to the audit log.

**Adding a module:** add a line to `src/lib/modules.ts`, add the key to `Permission` in `src/lib/auth/permissions.ts`, guard its pages with `requireAdmin("<key>")`, and add it to the sidebar in `(panel)/layout.tsx` and `AdminShell.tsx`.

## Build timer (`/timer`)

A full-screen clock for the venue projector. It counts down to the start, switches to the 16-hour build clock on its own, and ends with "Time's up".

- Every screen syncs to the server clock (`/api/time`), so a wrong laptop clock doesn't matter. The screen stays awake while open. Press F11 for full screen.
- Colours shift as time runs out (emerald, then amber in the last 3 hours, ember in the last hour), the digits pulse in the last 10 minutes, and the last 10 seconds fill the screen.
- Admin → Build timer lets you **pause and resume**, **change the start time and duration** (Indian time; the end follows), **add or remove minutes**, **show a one-line message** on every screen, and **reset** to the original schedule. Changes reach open screens within a second or two.
- If the database is unreachable, the timer falls back to the schedule in `event.ts`.
- To test a moment in time, open `/timer?at=2026-12-20T08:49:30+05:30`.

## Deploy (Vercel)

1. Push to GitHub and import the repo in Vercel (framework: Next.js, defaults).
2. Add the environment variables from above in **Project Settings → Environment Variables**.
3. Make sure the Supabase redirect URLs include the production domain.
4. Deploy. Each push to the main branch redeploys.

The home and announcements pages refresh every 5 minutes; saving in the admin panel refreshes them immediately.
