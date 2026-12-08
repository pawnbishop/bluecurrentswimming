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
