# TutorMina — Deployment

| Piece | Where it runs | Source |
|---|---|---|
| Frontend (React + Vite) | **Netlify** | `frontend/` (see `frontend/netlify.toml`) |
| Database, Auth, Storage | **Supabase** | `supabase/migrations/` |
| AI / email / video API (FastAPI) | **Hugging Face Space** (Docker) | `ai-api/` |

## Configuration

Everything is set in each platform's dashboard. Templates: `frontend/.env.example`, `ai-api/.env.example`.

**Netlify** (only public values — Vite bakes `VITE_*` into the JavaScript):
`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_AI_API_URL`.

**Hugging Face Space secrets** (all the real secrets live here): `ENVIRONMENT=production`,
`ALLOWED_ORIGINS`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `GROQ_API_KEY`, `RESEND_API_KEY`,
`DAILYCO_API_KEY`, `CRON_SECRET`, plus the optional `ASSEMBLYAI_API_KEY`, `DEEPGRAM_API_KEY`,
`SERPER_API_KEY`. Without `ENVIRONMENT=production`, email tries a local SMTP port that doesn't exist.
Without the two `SUPABASE_*` values every protected endpoint answers `503`.

## Releasing — order matters

The AI API now **requires a signed-in user** on every AI, email and scraping endpoint, and the frontend
now sends the token. Deploy the frontend *before* the API, or AI features break for users still on
the old frontend.

1. **Back up** the production database.
2. **Supabase migrations:** `npx supabase link --project-ref <ref>`, then check
   `npx supabase migration list` and review everything pending before `npx supabase db push`.
   (`00044_service_role_table_grants.sql` lets the API read core tables; see the note inside it.)
   Never run `db reset` against production.
3. **Netlify:** deploy the frontend (push to the production branch). Old tabs recover from stale
   chunks automatically (see `main.tsx`).
4. **Hugging Face Space:** push `ai-api/` (the Dockerfile copies `main.py`, `schools.py`, `security.py`).
   Confirm `https://<space>.hf.space/health` returns `{"status":"healthy"}`.
5. **Smoke test:** sign in → Messages (send one) → My Resources (upload, download) → book a session
   (the booking email arrives) → AI Insights (summarise some text).

**Rollback for the API:** set the Space secret `REQUIRE_AUTH=false` to restore the old open behaviour
while you diagnose. It exposes paid AI endpoints and the email sender to the internet, so treat it
as minutes, not days.

## Mobile checks that need a real device

Automated checks cover layout, but these depend on real browsers: the chat composer staying above
the keyboard on **iPhone Safari** and **Android Chrome**, the camera button in the upload sheet,
file downloads landing in Files/Downloads, and PDF "Open full PDF" on iOS.

## Known follow-ups (not done in this pass)

- **Shared-drive files are publicly readable by URL.** The `shared-drive` bucket is public, so the
  row-level storage policies don't apply to links from `getPublicUrl()`; a "Draft" file is only as
  private as its (unguessable but not secret) URL. The fix is a private bucket with signed URLs;
  all download URLs are produced by `getDownloadUrl()` in `frontend/src/lib/sharedDrive.ts`.
- **Upload size limits** in the UI (100 MB, 500 MB for video) can exceed what the Supabase plan
  allows (Free plan: 50 MB per file). Larger files fail with a clear message, but align the numbers
  with the plan. Resumable (TUS) uploads would make big mobile uploads more reliable.
- **Credentials that were committed** (an admin password in `frontend/create_admins.ts`, now removed
  from the current files) are still in git history. Rotate those accounts' passwords. Rewriting
  history is optional and destructive; do it deliberately (stash first).
- **CSP:** only the safe subset is enforced (`frame-ancestors`, `object-src`, `base-uri`). A full
  policy needs testing against Daily.co video, Google Fonts/Analytics, Supabase and the Space.
- **Lint:** `npm run lint` passes with ~55 React-Compiler advisory warnings (`set-state-in-effect`).
