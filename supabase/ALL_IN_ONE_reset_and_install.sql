-- BlueCurrent: ALL-IN-ONE reset and install (safe to run on a new or half-set-up project).
-- It deletes ONLY BlueCurrent's own tables/functions (and any test data in them), then rebuilds everything.
-- It does NOT delete login accounts in Authentication > Users; those are re-linked at the end.
begin;

drop trigger if exists on_auth_user_created on auth.users;
drop table if exists gallery_items, events, payment_callbacks, payments, bookings, resource_posts, coaches, programmes, site_settings, user_roles, profiles, audit_logs, signup_attempts cascade;
drop function if exists has_role(app_role) cascade;
drop function if exists is_admin() cascade;
drop function if exists is_active_member() cascade;
drop function if exists handle_new_user() cascade;
drop function if exists log_change() cascade;
drop function if exists set_suspended(uuid, boolean, text) cascade;
drop function if exists create_booking(uuid) cascade;
drop function if exists process_stk_result(text, integer, text, text, numeric) cascade;
drop function if exists expire_unpaid() cascade;
drop function if exists assign_role(text, app_role) cascade;
drop function if exists remove_role(text, app_role) cascade;
drop function if exists list_staff() cascade;
drop type if exists app_role cascade;
drop policy if exists media_read on storage.objects;
drop policy if exists media_insert on storage.objects;
drop policy if exists media_update on storage.objects;
drop policy if exists media_delete on storage.objects;

-- BlueCurrent Movement Club: schema, security (RLS), payments, audit. Run once in Supabase SQL Editor.
create extension if not exists pgcrypto;

create type app_role as enum ('super_admin','admin','coach','moderator','event_manager','member');

-- ===== Identity =====
create table profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null check (char_length(full_name) between 5 and 60),
  phone text unique check (phone ~ '^254[17][0-9]{8}$'),
  phone_verified boolean not null default false,  -- set true only by a server-side SMS OTP flow
  suspended boolean not null default false,
  suspended_reason text,
  created_at timestamptz not null default now()
);
create table user_roles (
  user_id uuid not null references auth.users(id) on delete cascade,
  role app_role not null,
  primary key (user_id, role)
);

create function has_role(r app_role) returns boolean language sql stable security definer set search_path = public as
$$ select exists (select 1 from user_roles where user_id = auth.uid() and role = r) $$;
create function is_admin() returns boolean language sql stable security definer set search_path = public as
$$ select exists (select 1 from user_roles where user_id = auth.uid() and role in ('admin','super_admin')) $$;
create function is_active_member() returns boolean language sql stable security definer set search_path = public as
$$ select exists (select 1 from profiles where id = auth.uid() and not suspended) $$;

create function handle_new_user() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (id, full_name, phone)
  values (new.id, coalesce(new.raw_user_meta_data->>'full_name', 'New member'), new.raw_user_meta_data->>'phone');
  insert into user_roles (user_id, role) values (new.id, 'member');
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function handle_new_user();

-- ===== Website content =====
create table site_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id)
);
create table programmes (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9-]{2,80}$'),
  category text not null check (category in ('swim','fit','nut')),
  name text not null check (char_length(name) between 3 and 60),
  level text not null default 'All levels' check (level in ('Beginner','Intermediate','Advanced','All levels')),
  format text not null default '',
  description text not null default '' check (char_length(description) <= 400),
  price_kes integer not null default 0 check (price_kes >= 0),   -- 0 = price not yet set
  months integer not null default 0 check (months between 0 and 24),
  published boolean not null default false,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);
create table coaches (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 3 and 60),
  role text not null default 'Coach',
  bio text not null default '',
  levels text[] not null default '{}',
  photo_url text,
  published boolean not null default true,
  sort_order integer not null default 0
);
create table resource_posts (
  id uuid primary key default gen_random_uuid(),
  platform text not null check (platform in ('TikTok','Instagram','YouTube')),
  title text not null check (char_length(title) between 1 and 120),
  posted_by text not null default '',
  url text not null check (url ~ '^https://'),
  created_at timestamptz not null default now()
);

-- ===== Bookings and payments =====
create table bookings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id),
  programme_id uuid not null references programmes(id) on delete restrict,
  status text not null default 'pending_payment' check (status in ('pending_payment','confirmed','cancelled','expired')),
  amount_kes integer not null check (amount_kes > 0),            -- copied from the database price, never from the browser
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '30 minutes'
);
create unique index one_active_booking on bookings (user_id, programme_id) where status in ('pending_payment','confirmed');

create table payments (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references bookings(id),
  user_id uuid not null references auth.users(id),
  amount_kes integer not null check (amount_kes > 0),
  phone text not null,
  status text not null default 'pending' check (status in ('pending','successful','failed','cancelled','expired','investigating','refunded','reversed')),
  checkout_request_id text not null unique,
  merchant_request_id text,
  mpesa_receipt text unique,
  result_code integer,
  result_desc text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table payment_callbacks (            -- raw log, service role only
  id uuid primary key default gen_random_uuid(),
  checkout_request_id text not null unique,
  raw jsonb not null,
  received_at timestamptz not null default now()
);
create table audit_logs (
  id bigint generated always as identity primary key,
  actor uuid, action text not null, entity text not null, entity_id text, details jsonb,
  at timestamptz not null default now()
);
create table signup_attempts (ip_hash text not null, created_at timestamptz not null default now());
create index on signup_attempts (ip_hash, created_at);

-- ===== Audit trigger =====
create function log_change() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into audit_logs(actor, action, entity, entity_id, details)
  values (auth.uid(), tg_op, tg_table_name,
          coalesce((case when tg_op='DELETE' then to_jsonb(old) else to_jsonb(new) end)->>'id', (case when tg_op='DELETE' then to_jsonb(old) else to_jsonb(new) end)->>'key'),
          case when tg_op='DELETE' then to_jsonb(old) else to_jsonb(new) end);
  return null;
end $$;
create trigger audit_programmes after insert or update or delete on programmes for each row execute function log_change();
create trigger audit_coaches after insert or update or delete on coaches for each row execute function log_change();
create trigger audit_settings after insert or update or delete on site_settings for each row execute function log_change();
create trigger audit_roles after insert or update or delete on user_roles for each row execute function log_change();
create trigger audit_payments after update on payments for each row execute function log_change();

-- ===== Row Level Security =====
alter table profiles enable row level security;
alter table user_roles enable row level security;
alter table site_settings enable row level security;
alter table programmes enable row level security;
alter table coaches enable row level security;
alter table resource_posts enable row level security;
alter table bookings enable row level security;
alter table payments enable row level security;
alter table payment_callbacks enable row level security;
alter table audit_logs enable row level security;
alter table signup_attempts enable row level security;

create policy profiles_read on profiles for select using (id = auth.uid() or is_admin());
create policy roles_read on user_roles for select using (user_id = auth.uid() or is_admin());
create policy roles_write on user_roles for all using (has_role('super_admin')) with check (has_role('super_admin'));
create policy settings_read on site_settings for select using (true);
create policy settings_write on site_settings for all using (is_admin()) with check (is_admin());
create policy programmes_read on programmes for select using (published or is_admin());
create policy programmes_write on programmes for all using (is_admin()) with check (is_admin());
create policy coaches_read on coaches for select using (published or is_admin());
create policy coaches_write on coaches for all using (is_admin()) with check (is_admin());
create policy posts_read on resource_posts for select to authenticated using (is_active_member());
create policy posts_write on resource_posts for all using (is_admin()) with check (is_admin());
create policy bookings_read on bookings for select using (user_id = auth.uid() or is_admin());
create policy payments_read on payments for select using (user_id = auth.uid() or is_admin());
create policy audit_read on audit_logs for select using (is_admin());
-- No insert/update policies on bookings, payments, callbacks or attempts: only server functions (service role) write them.

-- Members may change only their own display name. Phone, suspension and verification flags are server-controlled.
revoke update on profiles from authenticated, anon;
grant update (full_name) on profiles to authenticated;
create policy profiles_update_self on profiles for update using (id = auth.uid()) with check (id = auth.uid());

create function set_suspended(p_user uuid, p_flag boolean, p_reason text) returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'not allowed'; end if;
  update profiles set suspended = p_flag, suspended_reason = case when p_flag then p_reason else null end where id = p_user;
  insert into audit_logs(actor, action, entity, entity_id, details) values (auth.uid(), 'SUSPEND', 'profiles', p_user::text, jsonb_build_object('flag', p_flag, 'reason', p_reason));
end $$;

-- ===== Server-authoritative booking =====
create function create_booking(p_programme uuid) returns uuid language plpgsql security definer set search_path = public as $$
declare prog programmes%rowtype; bid uuid;
begin
  if auth.uid() is null or not is_active_member() then raise exception 'Sign in with an active account'; end if;
  select * into prog from programmes where id = p_programme and published;
  if not found then raise exception 'Programme not available'; end if;
  if prog.price_kes <= 0 then raise exception 'Price not set yet. Please contact us on WhatsApp'; end if;
  insert into bookings (user_id, programme_id, amount_kes) values (auth.uid(), prog.id, prog.price_kes) returning id into bid;
  return bid;
exception when unique_violation then raise exception 'You already have an active booking for this programme';
end $$;
grant execute on function create_booking(uuid) to authenticated;

-- ===== Idempotent payment result processing (called only by the callback Edge Function) =====
create function process_stk_result(p_checkout text, p_code integer, p_desc text, p_receipt text, p_amount numeric)
returns text language plpgsql security definer set search_path = public as $$
declare pay payments%rowtype;
begin
  select * into pay from payments where checkout_request_id = p_checkout for update;
  if not found then return 'unknown'; end if;
  if pay.status not in ('pending','expired') then return 'duplicate'; end if;   -- repeat callbacks change nothing
  if p_code = 0 then
    if p_amount is distinct from pay.amount_kes::numeric or p_receipt is null then
      update payments set status='investigating', result_code=p_code, result_desc='Amount or receipt mismatch', updated_at=now() where id = pay.id;
      return 'investigating';
    end if;
    update payments set status='successful', mpesa_receipt=p_receipt, result_code=0, result_desc=p_desc, updated_at=now() where id = pay.id;
    update bookings set status='confirmed' where id = pay.booking_id and status = 'pending_payment';
    if not found then
      update payments set status='investigating', result_desc='Paid after booking closed' where id = pay.id;
      return 'investigating';
    end if;
    return 'successful';
  end if;
  update payments set status = case when p_code = 1032 then 'cancelled' else 'failed' end, result_code=p_code, result_desc=p_desc, updated_at=now() where id = pay.id;
  return 'failed';
end $$;
revoke execute on function process_stk_result(text,integer,text,text,numeric) from public, anon, authenticated;
grant execute on function process_stk_result(text,integer,text,text,numeric) to service_role;

create function expire_unpaid() returns void language sql security definer set search_path = public as $$
  update bookings set status='expired' where status='pending_payment' and expires_at < now();
  update payments set status='expired', updated_at=now() where status='pending' and created_at < now() - interval '10 minutes';
$$;
revoke execute on function expire_unpaid() from public, anon, authenticated;
-- Optional schedule (Database > Extensions > enable pg_cron), then:
-- select cron.schedule('expire-unpaid','*/5 * * * *','select expire_unpaid()');

-- ===== Storage: public images, admin-only writes =====
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('media','media', true, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;
create policy media_read on storage.objects for select using (bucket_id = 'media');
create policy media_insert on storage.objects for insert to authenticated with check (bucket_id = 'media' and is_admin());
create policy media_update on storage.objects for update to authenticated using (bucket_id = 'media' and is_admin());
create policy media_delete on storage.objects for delete to authenticated using (bucket_id = 'media' and is_admin());

-- ===== Seed (placeholders are UNPUBLISHED drafts; admin edits, prices and publishes them) =====
insert into site_settings (key, value) values ('site', jsonb_build_object(
  'wa','254706920328','open',false,'bundle',0,
  'founder', jsonb_build_object('name','Coach Martin Muturi','role','Founder · Swimming instructor & gym fitness coach',
    'bio','Coach Martin leads BlueCurrent with 3+ years’ experience teaching swimming and coaching fitness in the gym. Qualifications and a fuller bio will be added by the owner.',
    'photo','assets/founder.jpg')));
insert into programmes (slug, category, name, level, format, description, sort_order) values
('learn-to-swim','swim','Learn to Swim','Beginner','Group lessons','A first course for people new to the water: comfort, floating, breathing and basic strokes.',1),
('water-confidence','swim','Water Confidence','Beginner','Private lessons','One-to-one sessions for nervous swimmers who want to progress at their own pace.',2),
('stroke-technique','swim','Stroke Technique','Intermediate','Group lessons','Refine freestyle, backstroke and breaststroke with focused technique work.',3),
('endurance-swim','swim','Endurance Swim','Intermediate','Group sessions','Build stamina and pacing through structured lap sessions.',4),
('performance-squad','swim','Performance Squad','Advanced','Group sessions','Training for confident swimmers chasing efficiency and speed.',5),
('swim-conditioning','swim','Swim Conditioning','All levels','Fitness','Strength and mobility work that supports your swimming and general fitness.',6),
('personal-training','fit','Personal Training','All levels','Fitness package','One-to-one gym coaching built around your goals.',7),
('group-fitness','fit','Group Fitness','All levels','Fitness package','Energetic coached sessions with the community.',8),
('strength-conditioning','fit','Strength & Conditioning','All levels','Fitness package','Progressive strength and conditioning training.',9),
('mobility-training','fit','Mobility Training','All levels','Fitness package','Improve range of movement in and out of the water.',10),
('nutrition-meal-plan','nut','Nutrition & Meal Plan','All levels','Nutrition subscription','A coached meal plan and general nutrition education, billed as a monthly subscription.',11);


-- Run AFTER 001_init.sql. Adds events and gallery (admin-managed, public read of published rows only).
create table events (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 3 and 80),
  description text not null default '' check (char_length(description) <= 600),
  venue text not null default '',
  starts_at timestamptz not null,
  price_kes integer not null default 0 check (price_kes >= 0),
  published boolean not null default false,
  created_at timestamptz not null default now()
);
create table gallery_items (
  id uuid primary key default gen_random_uuid(),
  url text not null,
  caption text not null default '' check (char_length(caption) <= 160),
  alt_text text not null check (char_length(alt_text) between 3 and 200),
  category text not null default 'Swimming' check (category in ('Swimming','Fitness','Events')),
  published boolean not null default false,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);
alter table events enable row level security;
alter table gallery_items enable row level security;
create policy events_read on events for select using (published or is_admin());
create policy events_write on events for all using (is_admin()) with check (is_admin());
create policy gallery_read on gallery_items for select using (published or is_admin());
create policy gallery_write on gallery_items for all using (is_admin()) with check (is_admin());
create trigger audit_events after insert or update or delete on events for each row execute function log_change();
create trigger audit_gallery after insert or update or delete on gallery_items for each row execute function log_change();

-- Run AFTER 001 and 002 (already included in ALL_IN_ONE_reset_and_install.sql).
-- Makes sure table privileges exist (Row Level Security still decides who can do what) and the audit log can be written.
drop policy if exists audit_insert on audit_logs;
create policy audit_insert on audit_logs for insert to postgres with check (true);
grant select on programmes, coaches, site_settings, events, gallery_items to anon, authenticated;
grant insert, update, delete on programmes, coaches, site_settings, resource_posts, user_roles, events, gallery_items to authenticated;
grant select on resource_posts, profiles, user_roles, bookings, payments, audit_logs to authenticated;

-- Run AFTER 001-003. Lets a super admin give or remove admin access from inside the site (no SQL needed).
create function assign_role(p_email text, p_role app_role) returns void language plpgsql security definer set search_path = public, auth as $$
declare uid uuid;
begin
  if not has_role('super_admin') then raise exception 'Only a super admin can assign roles'; end if;
  if p_role not in ('admin','super_admin') then raise exception 'Only admin or super_admin can be assigned here'; end if;
  select id into uid from auth.users where lower(email) = lower(trim(p_email)) and email_confirmed_at is not null;
  if uid is null then raise exception 'No confirmed account with that email. Ask them to register and confirm their email first.'; end if;
  insert into user_roles (user_id, role) values (uid, p_role) on conflict do nothing;
end $$;

create function remove_role(p_email text, p_role app_role) returns void language plpgsql security definer set search_path = public, auth as $$
declare uid uuid;
begin
  if not has_role('super_admin') then raise exception 'Only a super admin can remove roles'; end if;
  if p_role = 'member' then raise exception 'The member role cannot be removed'; end if;
  select id into uid from auth.users where lower(email) = lower(trim(p_email));
  if uid is null then raise exception 'No account with that email'; end if;
  if uid = auth.uid() and p_role = 'super_admin' then raise exception 'You cannot remove your own super admin role'; end if;
  delete from user_roles where user_id = uid and role = p_role;
end $$;

create function list_staff() returns table (email text, role app_role) language plpgsql security definer set search_path = public, auth as $$
begin
  if not has_role('super_admin') then raise exception 'Not allowed'; end if;
  return query select u.email::text, r.role from user_roles r join auth.users u on u.id = r.user_id where r.role in ('admin','super_admin') order by u.email;
end $$;

revoke execute on function assign_role(text, app_role), remove_role(text, app_role), list_staff() from public, anon;
grant execute on function assign_role(text, app_role), remove_role(text, app_role), list_staff() to authenticated;

-- Re-link accounts that already exist in Authentication > Users
insert into profiles (id, full_name, phone)
select id,
  case when char_length(coalesce(raw_user_meta_data->>'full_name','')) between 5 and 60 then raw_user_meta_data->>'full_name' else 'New member' end,
  case when raw_user_meta_data->>'phone' ~ '^254[17][0-9]{8}$' then raw_user_meta_data->>'phone' else null end
from auth.users on conflict do nothing;
insert into user_roles (user_id, role) select id, 'member' from auth.users on conflict do nothing;

commit;
