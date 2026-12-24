-- DUXXLER STORE: staff accounts and permission-scoped access
-- Apply this migration before deploying manage-staff and staff.js.
create table if not exists public.staff_permissions (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role_key text not null check (role_key in ('support_agent','order_viewer','catalog_manager','delivery_viewer','finance_viewer')),
  permissions jsonb not null default '{}'::jsonb,
  is_active boolean not null default true,
  invited_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.staff_permissions enable row level security;
revoke all on public.staff_permissions from anon, authenticated;

create or replace function public.staff_has_permission(p_permission text)
returns boolean language sql stable security definer
set search_path = public, auth
as $$
  select public.is_admin() or exists (
    select 1
    from public.staff_permissions sp
    join public.profiles p on p.id = sp.user_id
    where sp.user_id = auth.uid()
      and sp.is_active = true
      and p.role = 'staff'
      and coalesce(p.is_blocked,false) = false
      and coalesce((sp.permissions ->> p_permission)::boolean,false)
  );
$$;
revoke all on function public.staff_has_permission(text) from public;
grant execute on function public.staff_has_permission(text) to authenticated;

create or replace function public.staff_my_access()
returns jsonb language sql stable security definer
set search_path = public, auth
as $$
  select coalesce((
    select jsonb_build_object('role_key',sp.role_key,'permissions',sp.permissions,'active',sp.is_active)
    from public.staff_permissions sp
    join public.profiles p on p.id = sp.user_id
    where sp.user_id = auth.uid() and sp.is_active = true
      and p.role = 'staff' and coalesce(p.is_blocked,false) = false
  ), '{}'::jsonb);
$$;
revoke all on function public.staff_my_access() from public;
grant execute on function public.staff_my_access() to authenticated;

create or replace function public.admin_staff_list()
returns jsonb language plpgsql security definer
set search_path = public, auth
as $$
declare result jsonb;
begin
  if not public.is_admin() then raise exception 'Owner access required'; end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'user_id',u.id,'email',u.email,'name',p.name,'role_key',sp.role_key,
    'permissions',sp.permissions,'is_active',sp.is_active,
    'created_at',sp.created_at,'last_sign_in_at',u.last_sign_in_at
  ) order by sp.created_at desc),'[]'::jsonb)
  into result
  from public.staff_permissions sp
  join auth.users u on u.id=sp.user_id
  left join public.profiles p on p.id=sp.user_id;
  return result;
end;
$$;
revoke all on function public.admin_staff_list() from public;
grant execute on function public.admin_staff_list() to authenticated;

create or replace function public.admin_staff_update(p_user_id uuid,p_role_key text,p_active boolean)
returns jsonb language plpgsql security definer
set search_path = public, auth
as $$
declare perms jsonb;
begin
  if not public.is_admin() then raise exception 'Owner access required'; end if;
  if p_user_id is null or p_user_id = auth.uid() then raise exception 'Invalid staff account'; end if;
  if not exists(select 1 from public.profiles where id=p_user_id and role='staff') then
    raise exception 'Staff profile not found';
  end if;
  perms := case p_role_key
    when 'support_agent' then '{"support.view":true,"support.manage":true,"orders.view":true,"customers.view":true}'::jsonb
    when 'order_viewer' then '{"orders.view":true,"customers.view":true}'::jsonb
    when 'catalog_manager' then '{"products.view":true,"products.manage":true,"coupons.manage":true}'::jsonb
    when 'delivery_viewer' then '{"orders.view":true,"subscriptions.view":true,"customers.view":true}'::jsonb
    when 'finance_viewer' then '{"orders.view":true,"finance.view":true}'::jsonb
    else raise exception 'Unsupported staff role'
  end;
  update public.staff_permissions set role_key=p_role_key,permissions=perms,is_active=coalesce(p_active,true),updated_at=now()
  where user_id=p_user_id;
  if not found then raise exception 'Staff access record not found'; end if;
  insert into public.audit_logs(actor_id,actor_email,action,entity,entity_id,details)
  values(auth.uid(),coalesce(auth.jwt()->>'email',''),'staff_access_updated','staff',p_user_id::text,
    jsonb_build_object('role_key',p_role_key,'is_active',coalesce(p_active,true)));
  return jsonb_build_object('ok',true,'role_key',p_role_key,'is_active',coalesce(p_active,true));
end;
$$;
revoke all on function public.admin_staff_update(uuid,text,boolean) from public;
grant execute on function public.admin_staff_update(uuid,text,boolean) to authenticated;

create or replace function public.admin_staff_remove(p_user_id uuid)
returns boolean language plpgsql security definer
set search_path = public, auth
as $$
begin
  if not public.is_admin() then raise exception 'Owner access required'; end if;
  if p_user_id is null or p_user_id = auth.uid() then raise exception 'Invalid staff account'; end if;
  delete from public.staff_permissions where user_id=p_user_id;
  update public.profiles set role='customer',updated_at=now() where id=p_user_id and role='staff';
  insert into public.audit_logs(actor_id,actor_email,action,entity,entity_id,details)
  values(auth.uid(),coalesce(auth.jwt()->>'email',''),'staff_access_revoked','staff',p_user_id::text,'{}'::jsonb);
  return true;
end;
$$;
revoke all on function public.admin_staff_remove(uuid) from public;
grant execute on function public.admin_staff_remove(uuid) to authenticated;

-- Remove legacy blanket staff policies before applying permission-scoped rules.
drop policy if exists abandoned_staff_all on public.abandoned_checkouts;
create policy abandoned_staff_all on public.abandoned_checkouts for all to authenticated
using (public.staff_has_permission('marketing.view')) with check (public.staff_has_permission('marketing.view'));

drop policy if exists audit_staff_read on public.audit_logs;
create policy audit_staff_read on public.audit_logs for select to authenticated using (public.staff_has_permission('audit.view'));

drop policy if exists banners_public_read on public.cms_banners;
create policy banners_public_read on public.cms_banners for select to anon,authenticated
using (active = true or public.is_admin() or public.staff_has_permission('products.view'));
drop policy if exists banners_staff_write on public.cms_banners;
create policy banners_staff_write on public.cms_banners for all to authenticated
using (public.staff_has_permission('products.manage')) with check (public.staff_has_permission('products.manage'));

drop policy if exists coupons_staff_write on public.coupons;
create policy coupons_staff_write on public.coupons for all to authenticated
using (public.staff_has_permission('products.manage')) with check (public.staff_has_permission('products.manage'));

drop policy if exists orders_select_own_or_staff on public.orders;
create policy orders_select_own_or_staff on public.orders for select to authenticated
using (auth.uid() = user_id or public.staff_has_permission('orders.view'));
drop policy if exists orders_staff_update on public.orders;
create policy orders_staff_update on public.orders for update to authenticated
using (public.staff_has_permission('orders.manage')) with check (public.staff_has_permission('orders.manage'));

drop policy if exists products_admin_write on public.products;
create policy products_admin_write on public.products for all to authenticated
using (public.staff_has_permission('products.manage')) with check (public.staff_has_permission('products.manage'));
drop policy if exists products_public_read on public.products;
create policy products_public_read on public.products for select to anon,authenticated
using (active = true or public.is_admin() or public.staff_has_permission('products.view'));

drop policy if exists profiles_select_own_or_staff on public.profiles;
create policy profiles_select_own_or_staff on public.profiles for select to authenticated
using (auth.uid() = id or public.staff_has_permission('customers.view'));

drop policy if exists reviews_public_read on public.reviews;
create policy reviews_public_read on public.reviews for select to anon,authenticated
using (approved = true or auth.uid() = user_id or public.staff_has_permission('products.manage'));
drop policy if exists reviews_staff_write on public.reviews;
create policy reviews_staff_write on public.reviews for all to authenticated
using (public.staff_has_permission('products.manage')) with check (public.staff_has_permission('products.manage'));

drop policy if exists subscriptions_select_own_or_staff on public.subscriptions;
create policy subscriptions_select_own_or_staff on public.subscriptions for select to authenticated
using (auth.uid() = user_id or public.staff_has_permission('subscriptions.view'));
drop policy if exists subscriptions_staff_write on public.subscriptions;
create policy subscriptions_staff_write on public.subscriptions for all to authenticated
using (public.staff_has_permission('subscriptions.manage')) with check (public.staff_has_permission('subscriptions.manage'));

drop policy if exists tickets_select_own_or_staff on public.support_tickets;
create policy tickets_select_own_or_staff on public.support_tickets for select to authenticated
using (auth.uid() = user_id or public.staff_has_permission('support.view'));
drop policy if exists tickets_staff_update on public.support_tickets;
create policy tickets_staff_update on public.support_tickets for update to authenticated
using (auth.uid() = user_id or public.staff_has_permission('support.manage'))
with check (auth.uid() = user_id or public.staff_has_permission('support.manage'));

drop policy if exists replies_insert_own_or_staff on public.ticket_replies;
create policy replies_insert_own_or_staff on public.ticket_replies for insert to authenticated
with check (
  public.staff_has_permission('support.manage')
  or exists(select 1 from public.support_tickets t where t.id=ticket_replies.ticket_id and t.user_id=auth.uid())
);
drop policy if exists replies_select_own_or_staff on public.ticket_replies;
create policy replies_select_own_or_staff on public.ticket_replies for select to authenticated
using (
  public.staff_has_permission('support.view')
  or exists(select 1 from public.support_tickets t where t.id=ticket_replies.ticket_id and t.user_id=auth.uid())
);

-- Finance viewers may see expenses, but never create, edit, or delete them.
drop policy if exists staff_finance_read on public.business_expenses;
create policy staff_finance_read on public.business_expenses for select to authenticated
using (public.staff_has_permission('finance.view'));
