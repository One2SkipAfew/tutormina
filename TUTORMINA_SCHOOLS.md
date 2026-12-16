# TutorMina Schools

A school-facing offshoot of TutorMina. It reuses TutorMina's Supabase project, Netlify site, AI API (Hugging Face Space) and Daily.co video, so it adds **no new accounts or hosting costs**.

## How it fits into the existing stack

| Piece | What Schools uses |
|---|---|
| Frontend | Same Vite app and Netlify site. `src/main.tsx` loads `src/schools/` instead of TutorMina when the hostname starts with `schools.` **or** the path starts with `/schools`. It's a separate lazy chunk, so TutorMina visitors never download it. |
| Database | Same Supabase project. Migration `00039_tutormina_schools.sql` adds `sch_*` tables, RLS policies, RPCs and a private `school-files` storage bucket. No existing table is changed. |
| Auth | Same Supabase Auth. School users get a normal `profiles` row (role `customer`) from the existing trigger; everything school-related lives in `sch_members` / `sch_role_assignments`. |
| AI Insights | Existing `/generate-insights` endpoint. Learner names are replaced with "Learner 1, 2…" before anything is sent. |
| Video | Existing Daily.co account. New endpoint `POST /schools/live-classes/join` in `ai-api/schools.py` reuses `_create_daily_room` / `_create_meeting_token`. |

## Roles

- **Super Admin**: registers the school, has full control, and is the only role that can grant Admin.
- **Admin**: whole school when unscoped, or scoped to a **grade** (e.g. Grade 4 head) or a **sport** (e.g. Head of Rugby).
- **Teacher**: assigned to a **class** (e.g. 4A) or a whole **grade**, optionally for one **subject**.
- **Coach**: assigned to a **team** (sport + age group + boys/girls, e.g. U13 Girls Netball) or a whole **sport**.
- **Parent**: sees only their linked child(ren): released marks, published report cards, notices aimed at them, and their child's online classes.

One person can hold several roles. The "Viewing as" button in the top bar switches between them, and each view has its own colour.

## Setup checklist (production)

1. **Database.** Push the migration to the hosted project:
   ```bash
   npx supabase db push
   ```
   (or paste `supabase/migrations/00039_tutormina_schools.sql` into the Supabase SQL editor).
2. **Supabase Auth → URL Configuration → Redirect URLs.** Add `https://schools.tutormina.africa/**`. This lets confirmation and password-reset emails land on the Schools app.
3. **Netlify → Domain management → Add domain alias.** Add `schools.tutormina.africa` to the *existing* TutorMina site. Then add a DNS record where `tutormina.africa` is managed:
   - Netlify DNS: added automatically.
   - Other DNS: `CNAME schools → <your-site>.netlify.app`.

   HTTPS is issued automatically. No new site, no rebuild, no extra env vars.
4. **AI API (Hugging Face Space).** Redeploy with the new `ai-api/schools.py`; the Dockerfile now copies it. Add `https://schools.tutormina.africa` to the Space's `ALLOWED_ORIGINS` secret.
5. **Daily.co.** Nothing to change. School live classes use the same API key.

Until DNS is ready, everything also works at `https://tutormina.africa/schools`.

## Running locally

- Open <http://localhost:5555/schools> (or :5173 with `npm run dev`).
- Local test school created during development: **Greenfield Primary (Demo)**, Super Admin `demo-head@schools.test` / `SchoolsDemo!2026`. It is local only and has demo data loaded.
- On localhost the TutorMina and Schools apps share one login (same origin). On production they're on different subdomains, so sessions are separate.

## Demo script for the pilot school

1. **Register the school** (`/register`). You become Super Admin.
2. On Home, tap **Load demo data**. This adds 3 classes, 3 teams, 24 learners, 4 subjects per class with week/month/term/mid-year/annual plans, two terms of marks, notices and a live class. It also links you as a parent of one learner.
3. **People & Accounts → Create account.** Create a teacher, coach, or parent account with a username and password (email and phone are optional). Share their ready-to-use credentials via **WhatsApp**, **SMS**, **Email**, **Copy**, **Print card**, or **Download .txt**. They sign in immediately at `/signin` without registering. You can also edit details, reset passwords, or remove accounts from their profile.
4. **Courses & Marks.** Open a subject, add a test, and capture marks for the whole class on one screen. Then tap **Save & show parents**.
5. **Report Cards.** Pick a class and term; marks roll up automatically into CAPS levels 1–7. Add comments, **Publish**, and **Print / save PDF**.
6. **Notices & Files.** Share a worksheet with one class, a grade, one learner's family, all parents, or staff only.
7. **AI Insights.** Show class averages, level spread, who needs support, then **Get AI insights**.
8. **Live Classes.** Start a class; parents of that class see a **Join** button.
9. Switch to **Parent** (top-right) on a phone: My Children → Results / Coming up / Reports, Message teacher, Notices.

## Not in this first iteration

- Invites are shared by link (WhatsApp/email/copy); the platform doesn't send invite emails itself yet. Resend could be wired into `ai-api/schools.py` later.
- Files in `school-files` are readable by any member of that school who has the path. The resource list itself is audience-filtered, and links are 10-minute signed URLs.
- No push notifications or native app yet. Parents can "Add to Home Screen"; a web manifest is included.
- Attendance tracking and timetables aren't built yet.
