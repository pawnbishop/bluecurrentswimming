# Setup (about 45 minutes, all free)

> **Re-uploading the files?** Your own `config.js` holds your Supabase URL and anon key. Re-enter them in the new `config.js` after uploading, or the site drops back to preview mode.

## 1. GitHub and Pages
1. Create a GitHub account and a new **public** repository (e.g. `bluecurrent`).
2. On the repo page choose Add file > Upload files. Drag in everything from this folder (including the hidden `.nojekyll`, `.gitignore`, `.env.example`; if the web uploader skips hidden files, add them with GitHub Desktop or git).
3. Settings > Pages > Source: Deploy from a branch > `main` and `/ (root)` > Save.
4. After a minute the site is at `https://YOUR-USERNAME.github.io/YOUR-REPO/`.
Custom domain later: Settings > Pages > Custom domain.

## 2. Supabase project
1. supabase.com > New project (free plan). Choose a region close to Kenya (e.g. Europe or Mumbai if offered). Save the database password in a password manager.
2. SQL Editor > New query > paste all of `supabase/migrations/001_init.sql` > Run. Then run `002_events_gallery.sql` the same way. Then run `003_grants_audit.sql` and `004_staff_roles.sql`. All must finish with no errors. (Not sure what state your database is in? Run `supabase/ALL_IN_ONE_reset_and_install.sql` instead: it resets and installs everything in one go.)
3. Project Settings > API: copy **Project URL** and the **anon public** key into `config.js`, commit, push. (Never copy the service_role key anywhere.)
4. Authentication > URL Configuration: Site URL = your Pages address; add it under Redirect URLs.
5. Authentication > Providers > Email: keep "Confirm email" ON.
6. Authentication > Rate limits and Emails: the built-in email sender is for testing and is heavily limited. Before real signups, add custom SMTP (e.g. Brevo or Resend free tiers; check their current limits).

## 3. Create the first admin (no public admin signup exists)
1. Register normally on the site with the owner's email and confirm the email.
2. SQL Editor, replace the email:
```sql
insert into user_roles (user_id, role)
select id, $$super_admin$$::app_role from auth.users where email = $$owner@example.com$$;
```
3. Log in at `#admin-login`. The Admin editor now saves to the database. Change roles later the same way (only super_admin can).

## 4. Edge Functions
Install the Supabase CLI (https://supabase.com/docs/guides/cli), then in this folder:
```bash
supabase login
supabase link --project-ref YOUR_PROJECT_REF
cp .env.example .env        # fill in values, never commit .env
supabase secrets set --env-file ./.env
supabase functions deploy register
supabase functions deploy mpesa-stk-push
supabase functions deploy mpesa-callback --no-verify-jwt
```
Turnstile (free CAPTCHA): Cloudflare dashboard > Turnstile > add site, put the site key in `config.js` and the secret in `.env`.

## 5. M-Pesa sandbox
1. developer.safaricom.co.ke: create an app, enable "Lipa na M-Pesa Sandbox", copy consumer key/secret and the test passkey/shortcode into `.env` (`MPESA_ENV=sandbox`).
2. Set `MPESA_CALLBACK_TOKEN` to a long random string. The callback URL is built automatically as `https://PROJECT.supabase.co/functions/v1/mpesa-callback?token=...`.
3. Test with the sandbox phone numbers Safaricom provides. Going live needs a Safaricom Paybill/Till, Go-Live approval and the owner's written OK; then set `MPESA_ENV=production` with production credentials.

## 6. Day-to-day
- Admin edits packages, prices, coaches, open/closed and posts at `#admin-editor`.
- Edits are saved automatically; the status line shows "Saved to the database".
