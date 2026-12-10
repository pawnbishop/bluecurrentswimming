-- Run AFTER 001 and 002 (already included in ALL_IN_ONE_reset_and_install.sql).
-- Makes sure table privileges exist (Row Level Security still decides who can do what) and the audit log can be written.
drop policy if exists audit_insert on audit_logs;
create policy audit_insert on audit_logs for insert to postgres with check (true);
grant select on programmes, coaches, site_settings, events, gallery_items to anon, authenticated;
grant insert, update, delete on programmes, coaches, site_settings, resource_posts, user_roles, events, gallery_items to authenticated;
grant select on resource_posts, profiles, user_roles, bookings, payments, audit_logs to authenticated;
