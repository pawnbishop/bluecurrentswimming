# BlueCurrent Movement Club website

Static front end (GitHub Pages) + free Supabase backend (database, login, storage, Edge Functions).
**Status: internal testing. Nothing here has been run against a real Supabase project yet. Follow the test checklist in docs/TESTING.md before showing it to customers.**

## Layout
- `index.html`, `config.js`, `js/backend.js`, `assets/` : the website (GitHub Pages serves these)
- `supabase/migrations/001_init.sql` and `002_events_gallery.sql` : tables, security rules (RLS), payments, audit log, storage
- `supabase/functions/` : `register` (signup guard), `mpesa-stk-push`, `mpesa-callback`
- `docs/` : SETUP, ADMIN_GUIDE (how to edit the site), SERVER_GUIDE, TESTING, and `register-single-file.ts` (paste-in version of the signup function)

## Quick start
1. Upload this folder to a new GitHub repository (see docs/SETUP.md step 1).
2. Turn on GitHub Pages: Settings > Pages > Deploy from branch > `main` / root.
3. Create a free Supabase project, run `001_init.sql`, fill `config.js`, deploy the functions (docs/SETUP.md).
4. Without step 3 the site still works as a preview (edits are not saved).

## Rules
- Never commit `.env`, the Supabase `service_role` key, Daraja keys or passwords.
- The `anon` key in `config.js` is meant to be public; the database security rules protect your data.
- Live M-Pesa payments stay OFF (`MPESA_ENV=sandbox`) until the owner approves.
