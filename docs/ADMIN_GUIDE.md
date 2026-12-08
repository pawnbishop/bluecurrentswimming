# Admin guide: how to edit the site

## Where
1. Open your site and scroll to the footer, tap **Staff** (or go to `YOUR-SITE-ADDRESS/#admin-login`).
2. Log in with your admin account. You are taken straight to the **Admin editor** (`#admin-editor`).
3. Everything on that page saves automatically. Watch the status line near the top: "Saved to the database ✓". If it shows a red error, nothing was saved; read the message.

## What you can edit
| Section in the editor | What it changes on the public site |
|---|---|
| Programmes & packages | Swimming programmes, fitness packages and nutrition subscriptions: name, type, level, price (KES), subscription months, published or not |
| Bundle discount | The swim + fitness/nutrition discount % |
| Contact details | Email, address and opening hours in the Contact section |
| Events | Event title, date and time (Nairobi time), venue, description, price; unpublish or delete |
| Gallery | Upload a photo, caption, alt text, category; publish, unpublish or remove |
| Open / closed status | The "Open now" or "Venue closed now · still reachable online" badge |
| Founder profile | Name, title, bio, portrait photo, WhatsApp number |
| Member resources | TikTok, Instagram and YouTube links shown to logged-in members |
| Coaches | Add coaches and the skill levels they train |

New items start as published unless you untick Published. Seeded programmes start **unpublished**: set a price and publish them when ready.

## Photos and consent
Only publish photos of identifiable people with their consent. For children, get a parent or guardian's written consent first. Always write alt text.

## Not editable yet (needs a future build)
Homepage headline and section text, FAQs, the legal pages' text, hero video, testimonials moderation, event registration and payment screen, session schedules and capacity. For now these are changed in the code (`index.html`) or are not built.

## Staff roles
Anyone can register as a member. To make someone an admin, run this in Supabase SQL Editor (replace the email, keep the `$$` quotes):
```sql
insert into user_roles (user_id, role)
select id, $$admin$$::app_role from auth.users where email = $$staff@example.com$$;
```
Use `super_admin` for the owner. To remove a role: `delete from user_roles where user_id = (select id from auth.users where email = $$staff@example.com$$) and role = $$admin$$::app_role;`
