# साथी भाइ इन्भेष्टमेन्ट – Setup guide

This is a web app that members add to their phone's home screen. It runs for free on
**Supabase** (database, logins, files) and **Vercel** (hosting + a daily reminder job).
Setup takes about 30 minutes and is done once, by one person.

## 1. Supabase (database)

1. Go to https://supabase.com and sign up (GitHub or email).
2. **New project** → name `sathi-bhai`, choose a strong database password (save it),
   region **South Asia (Mumbai)**. Wait ~2 minutes.
3. Left menu **SQL Editor** → **New query** → paste the whole of `supabase/schema.sql` → **Run**.
   You should see "Success. No rows returned".
   Then do the same, one at a time and in order, for each file in `supabase/migrations/`
   (for example `002_payments_rsvp_fines.sql`). When an update adds a new file there, run
   just that new file.
4. **Authentication → Sign In / Providers → Email**: keep Email on, and turn **Confirm email OFF**.
   (Supabase's free email service only sends a few emails per hour, and the chairman approves
   every new account anyway.)
5. Copy three values for step 2:
   - **Project URL**: Project Settings → Data API (looks like `https://abcd1234.supabase.co`)
   - **Publishable key**: Project Settings → API Keys. Starts with `sb_publishable_...`
     (older projects call it the `anon` key). This one is safe in the app.
   - **Secret key**: same page. Starts with `sb_secret_...` (older: `service_role`).
     This one must **never** go in a `VITE_` variable, or it is shipped to every phone.

## 2. Vercel (hosting)

1. Put this folder in a GitHub repository (private is fine).
2. Go to https://vercel.com, **Sign up with GitHub**, choose the free Hobby plan.
3. **Add New → Project** → import the repository. Framework: **Vite** (auto-detected).
4. Open **Environment Variables** and add:

| Name | Value |
| --- | --- |
| `VITE_SUPABASE_URL` | Project URL from Supabase |
| `VITE_SUPABASE_ANON_KEY` | **Publishable** key (`sb_publishable_...`) |
| `SUPABASE_SERVICE_ROLE_KEY` | **Secret** key (`sb_secret_...`), server only |
| `VITE_VAPID_PUBLIC_KEY` | from `secrets-for-vercel.txt` (or run `npm run vapid-keys`) |
| `VAPID_PRIVATE_KEY` | from `secrets-for-vercel.txt` |
| `VAPID_SUBJECT` | `mailto:` + your email |
| `CRON_SECRET` | from `secrets-for-vercel.txt` (any long random text) |

   Anything starting with `VITE_` is built into the app that runs on phones, so only the
   publishable key goes there. After changing a variable, go to **Deployments → ⋯ → Redeploy**,
   because variables are only read when the app is built.
5. **Deploy**. You get a link like `https://sathi-bhai.vercel.app`.
6. Back in Supabase → **Authentication → URL Configuration**: set **Site URL** to that link
   and add `https://YOUR-LINK/reset-password` under Redirect URLs (for "forgot password").

The daily job (`vercel.json`) runs every day at 8:00 AM Nepal time automatically. It sends
meeting reminders, monthly savings reminders, loan due/overdue reminders, and the start/end of
Nepali month reminder to the secretary. Because it touches the database every day, the free
Supabase project will not be paused for inactivity.

## 3. First use

1. **The chairman signs up first.** The very first account automatically becomes the active
   chairman.
2. Send the link to the other 14 members. Each one taps **नयाँ सदस्य**, signs up, and waits.
3. The chairman opens **सदस्य** (Members), approves each person, and sets the treasurer and
   secretary roles on their pages. Set each person's join date there too.
4. The chairman opens **थप → कोष सेटिङ** and checks the amounts. Late fees stay OFF until the
   group decides the monthly due day; set the day, then tick "Charge late fees".
5. Everyone fills **मेरो प्रोफाइल**: photo, home pin (press "Use my current location" while at
   home), citizenship/NID photos, nominee and bank details.

### Add to the phone's home screen
- **Android (Chrome):** open the link → ⋮ menu → **Add to Home screen / Install app**.
- **iPhone (Safari, iOS 16.4 or newer):** open the link → Share → **Add to Home Screen**, then
  open it from the home screen. Notifications only work on iPhone when opened this way.
- Then tap **नोटिफिकेसन अनुमति दिनुहोस्** on the home screen of the app.

## Who can see what

| | Member | Treasurer | Secretary | Chairman |
| --- | --- | --- | --- | --- |
| Fund totals, member list, meetings, notices | ✓ | ✓ | ✓ | ✓ |
| Own payments and loans | ✓ | ✓ | ✓ | ✓ |
| Everyone's payments and loans | | ✓ | ✓ (read) | ✓ |
| Record payments, recommend & hand over loans | | ✓ | | ✓ |
| Final loan approval | | | | ✓ |
| Create meetings, minutes, attendance, notices | | | ✓ | ✓ |
| Approve meeting date/place and minutes | | | | ✓ |
| Citizenship / NID / bank / nominee details | own only | own only | own only | everyone |

These rules are enforced inside the database (row level security), not only in the app.

## Loan rules built in
- Rs 10,000 – 1,00,000, 9% per month simple interest, 3 months, +3% per month after the due date.
- Interest is counted per day (monthly rate ÷ 30), so paying early costs less. Full 3 months on
  Rs 1,00,000 = Rs 27,000.
- Repayments go to penalty first, then interest, then principal (the treasurer can adjust).
- One open loan per member. A guarantor member is required. The money cannot be marked as handed
  over until the cheque (bank + number) and at least 2 witnesses are recorded.
- Rates are copied onto each loan when requested, so changing settings later does not change
  existing loans.

## For developers
```
npm install
cp .env.example .env.local   # fill in values
npm run dev                  # app at http://localhost:5173
npm test                     # loan maths + database permission tests (in-memory Postgres)
npm run build
```
Stack: React + Vite PWA, Supabase (Postgres + RLS + Storage), Vercel functions in `api/`
(`push.ts` for event notifications, `cron.ts` for the daily job), web push via VAPID.
