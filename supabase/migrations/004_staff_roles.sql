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
