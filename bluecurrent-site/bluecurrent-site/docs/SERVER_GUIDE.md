# Server-side guide and limits

## How it fits together
Browser (GitHub Pages) -> Supabase REST/Auth/Storage (protected by Row Level Security) and Edge Functions for anything secret (signup guard, M-Pesa). GitHub Pages is static; it cannot hold secrets or receive M-Pesa callbacks, which is why Supabase is the backend.

## Free-tier limits (Supabase pricing page, checked 6 Dec 2026; re-check before launch)
- Database 500 MB, file storage 1 GB, egress 5 GB, 500,000 Edge Function calls/month, 50,000 monthly active users.
- Free projects **pause after 1 week of inactivity** (first request afterwards is slow). A real business should expect to move to Pro (about USD 25/month), which removes pausing and adds daily backups.
- **No automatic backups on Free.** Export regularly (see below). Logs are kept 1 day.
- Built-in auth email is rate-limited; use custom SMTP. SMS verification needs a paid provider (e.g. Africa's Talking).

## Security model
- RLS is on for every table. Public can read only published programmes/coaches and the site settings row. Only admins write content. Members read only their own bookings and payments. Nobody writes payments from the browser.
- Prices and amounts are copied from the database by `create_booking`; STK Push reads the amount from the booking row.
- A booking becomes confirmed only inside `process_stk_result`, called by the callback function after a successful Safaricom result with matching amount and a receipt. Repeat callbacks do nothing. Mismatches go to status `investigating`.
- The callback URL carries a secret token. For extra protection also restrict by Safaricom IP ranges at a proxy/WAF if you add one.
- Staff pages are hidden in the UI, but the real gate is RLS: a non-admin's save attempts are rejected by the database.
- Signup: server validation, honeypot, minimum fill time, Turnstile, 5 attempts/hour per IP, unique phone, email confirmation. Verified phone ownership needs an SMS OTP provider (`profiles.phone_verified` is reserved for it).

## Backups (free tier)
Monthly at minimum: `supabase db dump -f backup.sql` (needs CLI + DB password) and download it somewhere private. Test a restore on a second free project. Payment rows are never deleted by the app.

## Still to build (honest list)
- Booking/checkout screen in the front end (database + payment functions are ready; call `create_booking` then `mpesa-stk-push`).
- Session schedules and capacity, waitlists, attendance.
- Events, testimonials moderation, gallery uploads, member self-service profile page.
- Email/in-app notifications, refunds and reversals UI, reconciliation (Daraja STK Query job), CSV exports.
- SMS phone verification, cancellation/refund policy, final legal review by a Kenyan lawyer.
