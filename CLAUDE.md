# Target Express Air Cargo

Air cargo ERP: Guangzhou / Hong Kong → Dar es Salaam. **This is a live business.** Real staff record real money in it every day, so a wrong figure on a screen is a wrong figure in somebody's books.

- Live: `target-epress.vercel.app` and `www.targetexpressaircargo.com`
- Repo: `Casynino/TargetEpress` — Vercel deploys automatically from `main`
- Database: Neon (`ep-quiet-salad`). **Push schema changes to Neon by hand BEFORE deploying code that reads them**, or production breaks on the next request.

## Stack

Next.js 15 App Router · React 19 (RSC + server actions) · Prisma 6 · Postgres · Tailwind · NextAuth.

## Rules that are not negotiable

**Every `"use server"` export is a public endpoint.** It must call `authorize(...)` itself. A control that is merely unrendered is not a permission — the action is reachable without the button, so guard both.

**Money is always derived, never stored.** Outstanding = `total − amountPaid`, computed at read time. There is no stored balance anywhere, and that is why no figure has ever drifted.

**Sum money as `COALESCE(creditedAmount, amount)`** — never `creditedAmount` alone. Older USD payments have a null credited column and silently count as zero otherwise.

**The ledger is append-only.** A wrong line is answered by a reversing line pointing back at it (`reversesId`), never edited or deleted.

**A credit sale posts NO ledger entry.** Nothing reached an account, so nothing may be counted as cash. Receivables are derived.

**Concurrency idiom:** re-state the condition you read as a conditional `updateMany` claim, then check `count === 0` and throw. The throw unwinds the whole transaction. Used everywhere money moves.

**Cargo is priced at Dar check-in and nowhere else.** `autoPriceShipments` runs when the warehouse checks boxes off the manifest, using the confirmed weight and piece count. `generateInvoice` refuses anything that has not landed.

**Billing rules:** minimum 1 kg chargeable weight; storage free 7 days from arrival, then USD 2/day. Rates live in `PricingRule`, never in code.

**Deleted cargo appears nowhere** but the delete history — including PDFs, labels and QR scans.

## Roles: the owner oversees, the manager supervises, departments do the work

The owner's rule (5 Nov 2026). `DEPARTMENT_WORK` in `lib/rbac.ts` names each department's daily keys (registering, labelling, dispatching, receiving, releasing, bills, payments, pickup notes, expenses, transfers, payroll runs, tickets, sourcing, customer edits) and both ADMIN and MANAGER are `ALL` minus that list — still by subtraction, so a new key defaults to them. They keep every view and every decision (approve, review, sign off, waive, discount, credit, payroll approval, ledger correction). The owner alone keeps settings, the price book, the exchange rate, opening accounts and purge; the manager alone keeps the hands-on exceptions (working a case, correcting a cargo record, undoing an arrival) and staffing. The four departments' own lists are untouched. `npm run check:roles` fails if any of this moves.

- A dashboard figure must never open a page its reader cannot enter: use `linkFor(role, href)` (`lib/rbac.ts`), which falls back to the tool's read-only twin (receiving → arrived batches, verify queue → payments with Finance) or to no link.
- **The owner's dashboard is about the money and how the business is going**, never a desk's to-do list: the small desk banner (`PageBanner`, no figures — the owner wants it clean, 8 Nov 2026), then quick links, then only the decisions the owner can take (approval queues filtered by `can`, plus credit at risk), then today, this month, and the business charts.
- **Numbers fit their own box** on every screen: big figures are sized in container units (`fitFigure` in `components/app/kpi-card.tsx`, MoneyTile's own rule), never fixed, so a long shilling figure shrinks on a Windows laptop (1366 px, or 1920 at 125%) instead of running out of its card. Check new screens at 390, 820, 1349 and 1519 px wide.

## Developer account

A separate `Role.DEVELOPER` row with its own email and password — never a flag on a staff account. Same pattern as ORA (`/Users/Nino/Desktop/Clients /3-Devs/ORA`). Nothing in the app can create, promote, suspend or reset one: `scripts/create-developer.mjs` (needs the database) is the only way, and `--recover` resets the password.

- **Sign-in** is ONE page for everybody; the account decides the session. A Developer row gets the guarded path: throttled (5 per address / 20 anywhere / 15 min), whole attempt under an advisory lock, 8-hour absolute session. Do not add a Staff/Developer toggle back.
- **The Developer's job is that the SYSTEM WORKS — never the business's operations.** "Needs your attention" lists only technical or integrity problems (servers, schema, settings, money-book promises, the nightly job). A ticket nobody answered, a flight not marked landed or a payment Finance has not verified is someone else's work: show it as data on the Cargo / Money / Messages tabs, never as an alert, and never write a hint that hands the Developer an operational task. Checks live in `lib/developer/diagnose.ts`; every one must be a rule the system promises, tested to return zero on healthy data.
- **Deleting an account deletes the ACCOUNT, never the data.** `deleteUser` (`lib/actions/users.ts`, Developer only) marks the row `INACTIVE`, replaces the password hash, and rewrites the email to `removed-<id>@removed.invalid` (the marker `NOT_REMOVED` filters lists on; the old email goes into the audit line). The row is KEPT so every payment, cargo record and audit line still names the person — a hard `user.delete` would blank that. Never the last owner, never self or a Developer; the name must be typed. New lists of people must use `NOT_REMOVED`.
- **Customers on the Access page** share its one search box (name, phone number or code, two characters to start) and are listed under it, never listed up front. The Developer can **suspend** a customer (`suspendedAt`: no new cargo is registered for them and none of their goods is handed over — `createShipment` and `releaseShipment` refuse; bills, payments and balances are untouched) and **delete** one (`removedAt`: the row is KEPT so every cargo record, bill and payment still names them; they leave the customer list, search and pickers, and their numbers are freed so the same number can register again — what they held is in the audit line). Both are `user.manage`, Developer-only, refused while Working as. **No screen that tracks money may filter on `removedAt`**: a debt must never disappear because a customer was removed. Columns are added by `scripts/neon-customer-access.sql` — run it on Neon BEFORE deploying.
- **The system watches itself, with no extra table.** Unexpected server errors are written by `instrumentation.ts` (`onRequestError` → `lib/developer/server-errors.ts`) as audit lines `system.error`, emails and long numbers blanked, ids in paths replaced by `:id`, rate-limited. The scheduled job writes `job.run` (`lib/developer/job-log.ts`). Both are kept out of "Everything" on Audit and out of the activity counts; Audit has a System pill. Every job in `vercel.json` must be listed in `JOBS` (`lib/developer/jobs.ts`) — `check:developer` fails otherwise. "System checks" (`diagnose.ts`) lists every rule with ok / needs fixing / look / could not be checked.
- **Developer console** (`/app/developer`, English only by design — one reader): Home (health ring, charts, tabs; data in `lib/developer/monitor.ts`), Audit, Access, Business (read-only tables). **Work as** is one press on the person's row; suspend / role / password still ask for a reason.
- **Permissions** are an explicit allow-list in `lib/rbac.ts` (`DEVELOPER`), deliberately NOT part of `ALL`. It holds no money-writing permission; `scripts/check-developer-account.mts` fails if one is added. A refused developer action leaves no audit line (owner's call, 19 Oct 2026: only a change leaves a track).
- **Work as** (`lib/developer-workas.ts`) is FULL ACCESS as the person: the Developer does everything that person can do — money, accounts, roles, passwords — with nothing closed. The owner chose this knowingly (18 Oct 2026) and confirmed it again with every limit removed (19 Oct 2026), so `authorize()` carries no refusal list and the person's own password change is open. Every line is recorded under the DEVELOPER with `workingAs` in the metadata (`lib/audit.ts`); business rows ("received by", status history) still carry the borrowed person, so the audit trail is the truth about who. The Developer's own powers (delete an account, suspend or delete a customer) stay open while working as someone. Developer accounts are still never changed from the app, by anyone, work as included (`blockDeveloperTarget`). Where the person themselves is limited by a business rule (a Manager cannot touch an owner's account), the Developer uses their own account. Do not add a refusal back without asking.
- **Audit — the Developer's track belongs to the Developer.** Only a change (add, modify, remove — including through Work as) leaves a line: the Developer's sign-in and refused attempts are NOT written. Every staff screen that reads the audit trail (`admin/audit`, `finance/audit`, `activity`, `finance/pricing`, `recentActivity`, `approvals`) must put `NOT_DEVELOPER_TRAIL` (`lib/developer-shared.ts`) in its where-clause, so the owner and the manager never see the Developer's lines; a new screen that reads `AuditLog` does the same. Lines the session itself reads (`developer.workas.start/stop`) and a stranger's failed guesses are kept but are not "changes": they sit under the System pill on the Developer's Audit. Every developer line carries `metadata.developer = true`; `scripts/neon-developer-account.sql` adds a trigger that makes those rows append-only. Run that file on Neon BEFORE creating the account.

## Phone: full screen, like an app (owner, 9 Nov 2026)

- The page runs edge to edge (`viewportFit: "cover"` in `app/layout.tsx`). Anything fixed or sticky at the top or bottom pads itself with `env(safe-area-inset-*)`; the home-screen app runs under the status bar (`black-translucent`) and `.status-strip` keeps the clock readable.
- The phone's bar colour follows the app's own night/day switch, never the phone's setting: `ThemeColor` (`components/theme-color.tsx`); colours there and in `globals.css` move together.
- Sign-in on a phone, as on Super Drive: the scene stays in view with the logo and one Sign in button, which opens the card as a pop-up (`components/login-gate.tsx`). From `md` up the card sits on the page. "Get the full-screen app" (`components/install-app.tsx`) shows how to add it to the home screen in a small card (max 19.5rem; on iPhone Safari a "Share ↓" arrow bounces over the toolbar), and opens by itself after sign-in on every visit until the app is installed ("Got it" holds for that visit only).
- Bottom tabs carry one word each; the long names live in the drawer.
- **Dashboards on a phone are clean, as on ZELab (owner, 16 Nov 2026):** below `md` the quick-link row (`ActionPills`) is not drawn, and "Needs your attention" (`AttentionCenter`) is just the list: no heading, no chips, each row a coloured dot, its title and an arrow. A computer keeps both exactly as they are. Every desk, not only the owner's.
- **Service worker** (`public/sw.js`, registered by `RegisterSW` in production only), copied from Super Drive: it stores NOTHING and touches only page navigations, showing "No internet" when a page cannot load. Android Chrome only offers the one-tap **Install the app** button to a site with a service worker that has a fetch handler; without it Android falls back to menu steps. Never add caching to it. iPhone has no one-tap install (Apple allows only Share → Add to Home Screen), so iPhones keep the steps.
- Every phone, not only the iPhone: the install steps follow the browser (Safari, Chrome, Samsung Internet, Huawei, and WeChat/WhatsApp, which must open it in a real browser first). Home-screen icons are solid white (`app/apple-icon.png`, `public/brand/icon-maskable-*.png`) — a transparent icon turns black there and hides the navy globe. iPhone launch screens are `public/brand/splash/` (listed in `app/layout.tsx`). Test new phone screens at 360, 375×667 and 412 wide as well as 390.

## Public website (owner, 16 Nov 2026)

- **Its own look, never a copy** of ORA, Swift or BlueWave. The idea is the cargo's flight: the scene, the sky, the route.
- **Hero** (`components/site/hero.tsx`, `hero-art.tsx`): the owner's own picture brought to life on one WebGL canvas (trucks on the road, planes from China to Tanzania, sea, cloud). `scripts/hero-art/bake.mjs` makes the three files in `public/brand/hero-*.webp` from `source.webp`. The whole scene shows in one screen on a phone, a tablet and a computer: never zoomed, never blurred, no flat block beside it. Words only, and they are the company's own poster (the owner sent it): "Bei zimedondoka, speed ile ile!" in the poster's lettering (`.poster` in `globals.css`, Barlow Condensed 800 italic as `--font-poster`, loaded only by the public layout), then "China → Tanzania · Siku 3–5" small (the days come from `COMPANY.promiseDays`), and the poster's one line of copy from a tablet up. Lettering only: no banner, pill or shape behind any of it (he asked for "a clean look"), modest on a phone, beside or above the scene and never over it. Do not invent Swahili headlines: use the owner's words or the company's own phrases (he rejected "Nunua China. Kwa ndege." as bad Swahili). No tracking box and no flight line in the scene; the owner found them "too much".
- **The sky** (`SiteSky`, `SkyScene`, `.site-sky` in `globals.css`) is one fixed, living layer behind every public page: flying above a sea of cloud, drawn live by a small WebGL shader at about half size (cheap on a phone), a moon and stars by night, soft sun by day, far-off planes crossing. It flies forward as the page is scrolled and leans with the mouse. The owner wants it cinematic but in balance: a photograph of cloud across the whole screen was rejected as "too much, I can't read". No plain white pages and no band of moving words.
- **Glass**: every `.bg-card` inside `.site` is a pane over that sky (blurred on a computer, nearly solid and unblurred on a phone). Small text always sits on a card, never straight on the cloud.
- **Day/night switch must work on every public page.** `.site` (the public layout) scopes the page colours, so the staff app is untouched. Use theme tokens; the fixed colours are Target navy `#182A48` and red `#D81E2A`.
- **Words customers use**: Warehouse, Supplier, Address, Sourcing, Book, Track (the tracking button says "Track", not "Fuatilia"). Not dictionary Swahili ("ghala"). **Very few words**: one heading a section, no line under it, pictures instead. Headings are Sora semibold, tight.
- **Home page order**: hero, then tracking (`TrackPill`) and the next flights straight under it (owner: "the schedule should be here"), the route (four stops on one line; a plane flies it as the page scrolls), sourcing, China markets (read from `ChinaMarket`, one card per photograph), the China address, the real numbers, call to action. Sourcing and the markets lead because buying in China is what fills the planes.
- Check at 360, 375x667, 390, 820, 1024, 1366 and 1728 wide, in day and night.

## The delivery promise is 3–5 days (owner, 17 Nov 2026)

One place: `COMPANY` in `lib/constants.ts` (`promiseSw`, `promiseEn`, `promiseDays`, and the numbers `promiseMinDays` / `promiseMaxDays`). The homepage, footer, sign-in page and share card state it from there, and the dashboards' "Within the … day promise" figure is graded against `promiseMaxDays`, so changing the words without the numbers puts a wrong figure on the owner's screen. Never write the days anywhere else.

## The "by Nino" credit

The line at the foot of the sign-in page ("Air Cargo System by Nino") opens **https://www.casynino.com** in a new tab with `rel="noopener noreferrer"`; the address is written once, in `lib/portfolio.mjs`. The old `/nino` portfolio page in this project is gone (30 Nov 2026): `next.config.mjs` redirects `/nino` and everything under it to casynino.com permanently. Keep the credit's words and look as they are, and do not add the page back.

## Staff guides and the launch reel (owner, 2 Dec 2026)

- **The department guides** (`docs/manuals/TargetExpress-Guide-<Desk>-<Language>.pdf`, named in `FILE_NAMES` in `build.mjs`: Admin and China Warehouse each in English and in Chinese, Dar Warehouse, Finance and Customer Care in English and Swahili) are built from `scripts/manuals/` (`capture.mjs` photographs the screens, `build.mjs` prints the PDFs, `check-pages.mjs` looks at what was printed). The cover carries the hero scene and the logo, and every page's foot says "Developed by Nino" with casynino.com and his two numbers (Tanzania, China), the way the BlueWave guides do. Each guide opens with a "What is new in this edition" chapter: when the system changes in a way a desk will notice, add a line there and move the edition on. The Swahili says "warehouse", never "ghala".
- **Photograph on a COPY of the local database, never the real one:** `createdb -T targetexpress targetexpress_reel`, then `video-reel/tools/scrub.sql` swaps the test names (E2E …) for fictional ones, and the "targetexpress-reel" setting in `.claude/launch.json` runs the app on it (port 3192).
- **The reel** (`video-reel/`, kept out of git: footage, music and renders are large): `tools/capture-reel.mjs` films, `tools/gen-reel.mjs` writes the scenes (every department on a computer, an iPad and a phone, one "Developed by Nino" at the end), `tools/finish-reel.sh` makes the cover and the copies. **Every video's first frame is its cover** (the scene, the mark and the words already on screen), the cover is also embedded in the file and kept as its own picture. The days it states are read from `COMPANY.promiseDays`.

## Language

Every user-facing string goes through i18n: `t(locale, "English")` on the server, `useT()` in client components. English is the key; Chinese is the translation. Run `node scripts/check-i18n.mjs` — it must report zero missing. The China warehouse uses the app in Chinese, so test with `china@` to see what they see.

## Comments

Comments explain constraints the code cannot show — why a guard exists, what broke without it. Match the surrounding voice. Never write "fixed", "audit", or reference a task.

## Git

Commit and push straight to `main` automatically. No branches, no asking. **Never add Co-Authored-By or any AI attribution.**

## Verifying

There is a real dev server (`npx next dev -p 3188` — another project on this machine owns 3177, and hitting it signs you into a different company's app) and a local Postgres. Log in over the CSRF endpoint and drive the real forms with puppeteer-core rather than trusting that it compiles. Demo logins are `<role>@targetexpress.co.tz` with `SEED_ADMIN_PASSWORD` from `.env`.
