# Test checklist (do these before inviting anyone)
1. Site loads at the Pages URL; menu stays at the top on phone and desktop.
2. Programmes page shows nothing until you publish packages (seed rows are drafts).
3. Register with gibberish name, disposable email, fake phone: each is rejected. Register properly: confirmation email arrives; login fails before confirming, works after.
4. Promote your account to super_admin (SETUP step 3). Log in at #admin-login. Edit a package price, tick Published: open the site in a private window; it appears. Refresh: it persists.
5. A normal member account opening #admin-editor is redirected; try saving through the browser console: the database must refuse (RLS).
6. Open/closed toggle changes the badge for logged-out visitors.
7. Resources: logged-out visitors see the login gate; a member sees posts added by admin.
8. Payments (sandbox): create a booking with `select create_booking('<programme id>')` as a member, call the stk-push function, complete on the sandbox phone. Check `payments.status = successful`, `bookings.status = confirmed`. Re-send the same callback: nothing changes.
9. Wrong-amount and failed/cancelled callbacks end as `investigating` / `failed` / `cancelled`.
Record results honestly before moving to a pilot.
