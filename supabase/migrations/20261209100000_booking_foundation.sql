create extension if not exists btree_gist with schema extensions;

create type public.profile_role as enum ('customer', 'owner');
create type public.booking_status as enum ('pending_calendar', 'confirmed', 'cancelled', 'failed');
create type public.payment_order_status as enum ('creating', 'created', 'authorized', 'paid', 'failed');

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  display_name text,
  role public.profile_role not null default 'customer',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.services (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (length(slug) between 1 and 120),
  name text not null check (length(name) between 1 and 120),
  description text not null default '',
  price_min integer check (price_min is null or price_min >= 0),
  price_max integer check (price_max is null or price_max >= 0),
  currency text not null default 'INR' check (currency = 'INR'),
  is_published boolean not null default false,
  sort_order integer not null default 0,
  check (price_min is null or price_max is null or price_max >= price_min),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(title) between 1 and 160),
  category text not null default '',
  summary text not null default '',
  image_url text,
  is_published boolean not null default false,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.site_settings (
  key text primary key check (length(key) between 1 and 120),
  value jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table public.bookings (
  id uuid primary key default gen_random_uuid(),
  idempotency_key uuid not null unique,
  customer_id uuid references auth.users (id) on delete set null,
  name text not null check (length(name) between 1 and 160),
  email text not null check (length(email) <= 320),
  phone text not null default '' check (length(phone) <= 40),
  company text not null default '' check (length(company) <= 200),
  client_type text not null default '' check (length(client_type) <= 100),
  services text[] not null default '{}',
  budget_mode text not null default '' check (length(budget_mode) <= 40),
  price_mode text not null default '' check (length(price_mode) <= 40),
  preset_label text not null default '' check (length(preset_label) <= 160),
  preset_min numeric check (preset_min is null or preset_min >= 0),
  preset_max numeric check (preset_max is null or preset_max >= 0),
  budget_amount numeric check (budget_amount is null or budget_amount >= 0),
  budget_flexible boolean not null default false,
  timeline text not null default '' check (length(timeline) <= 240),
  brief text not null default '' check (length(brief) <= 4000),
  slot_start timestamptz not null,
  slot_end timestamptz not null,
  timezone text not null default 'UTC' check (length(timezone) <= 100),
  status public.booking_status not null default 'pending_calendar',
  calendar_event_id text unique,
  calendar_event_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (slot_end > slot_start),
  check (preset_min is null or preset_max is null or preset_max >= preset_min)
);

alter table public.bookings
  add constraint bookings_no_duplicate_active_slots
  exclude using gist (
    tstzrange(slot_start, slot_end, '[)') with &&
  ) where (status in ('pending_calendar', 'confirmed'));

create table public.payment_orders (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings (id) on delete cascade,
  idempotency_key uuid not null unique,
  amount_paise bigint not null check (amount_paise between 100 and 100000000),
  currency text not null default 'INR' check (currency = 'INR'),
  razorpay_order_id text unique,
  razorpay_payment_id text unique,
  status public.payment_order_status not null default 'creating',
  created_at timestamptz not null default now()
);

create unique index payment_orders_one_open_per_booking
  on public.payment_orders (booking_id)
  where status in ('creating', 'created', 'authorized', 'paid');

create index bookings_customer_created_idx on public.bookings (customer_id, created_at desc);
create index bookings_customer_email_created_idx on public.bookings (lower(email), created_at desc);
create index bookings_slot_idx on public.bookings (slot_start, slot_end) where status in ('pending_calendar', 'confirmed');
create index payment_orders_booking_created_idx on public.payment_orders (booking_id, created_at desc);
create index services_public_order_idx on public.services (sort_order) where is_published;
create index projects_public_order_idx on public.projects (sort_order) where is_published;

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger profiles_touch_updated_at before update on public.profiles
for each row execute function public.touch_updated_at();
create trigger services_touch_updated_at before update on public.services
for each row execute function public.touch_updated_at();
create trigger projects_touch_updated_at before update on public.projects
for each row execute function public.touch_updated_at();
create trigger bookings_touch_updated_at before update on public.bookings
for each row execute function public.touch_updated_at();
create trigger site_settings_touch_updated_at before update on public.site_settings
for each row execute function public.touch_updated_at();

create or replace function public.prevent_profile_role_escalation()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.role is distinct from old.role
     and coalesce(auth.role(), '') not in ('service_role', 'supabase_admin')
     and current_user not in ('postgres', 'supabase_admin', 'service_role') then
    raise exception 'Profile role can only be changed administratively';
  end if;
  return new;
end;
$$;

create trigger profiles_role_guard before update of role on public.profiles
for each row execute function public.prevent_profile_role_escalation();

create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email, display_name)
  values (
    new.id,
    coalesce(lower(new.email), ''),
    nullif(new.raw_user_meta_data ->> 'display_name', '')
  )
  on conflict (id) do update set email = excluded.email;
  return new;
end;
$$;

create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_auth_user();

create or replace function public.is_owner()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.role = 'owner'
  );
$$;

create or replace function public.reserve_booking(
  p_idempotency_key uuid,
  p_customer_id uuid,
  p_name text,
  p_email text,
  p_phone text,
  p_company text,
  p_client_type text,
  p_services text[],
  p_budget_mode text,
  p_price_mode text,
  p_preset_label text,
  p_preset_min numeric,
  p_preset_max numeric,
  p_budget_amount numeric,
  p_budget_flexible boolean,
  p_timeline text,
  p_brief text,
  p_slot_start timestamptz,
  p_slot_end timestamptz,
  p_timezone text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  existing_booking public.bookings%rowtype;
  created_booking public.bookings%rowtype;
begin
  select * into existing_booking
  from public.bookings where idempotency_key = p_idempotency_key;

  if found then
    if existing_booking.email <> lower(p_email)
       or existing_booking.slot_start <> p_slot_start
       or existing_booking.slot_end <> p_slot_end then
      raise exception using errcode = '22023', message = 'Idempotency key was already used for a different booking';
    end if;
    if existing_booking.customer_id is not null
       and p_customer_id is not null
       and existing_booking.customer_id <> p_customer_id then
      raise exception using errcode = '22023', message = 'This booking belongs to a different customer account';
    end if;
    if existing_booking.customer_id is null and p_customer_id is not null then
      update public.bookings
      set customer_id = p_customer_id
      where id = existing_booking.id
      returning * into existing_booking;
    end if;
    if existing_booking.status = 'failed' then
      if p_slot_start <= now() or p_slot_end <= p_slot_start then
        raise exception using errcode = '22023', message = 'Booking time must be in the future';
      end if;
      update public.bookings
      set status = 'pending_calendar'
      where id = existing_booking.id
      returning * into existing_booking;
    end if;
    return jsonb_build_object('booking', to_jsonb(existing_booking), 'reused', true);
  end if;

  if p_slot_start <= now() or p_slot_end <= p_slot_start then
    raise exception using errcode = '22023', message = 'Booking time must be in the future';
  end if;

  if p_slot_end > p_slot_start + interval '8 hours' then
    raise exception using errcode = '22023', message = 'Booking slot is too long';
  end if;

  insert into public.bookings (
    idempotency_key, customer_id, name, email, phone, company, client_type, services,
    budget_mode, price_mode, preset_label, preset_min, preset_max, budget_amount,
    budget_flexible, timeline, brief, slot_start, slot_end, timezone, status
  ) values (
    p_idempotency_key, p_customer_id, left(trim(p_name), 160),
    lower(trim(p_email)), left(trim(coalesce(p_phone, '')), 40),
    left(trim(coalesce(p_company, '')), 200), left(trim(coalesce(p_client_type, '')), 100),
    coalesce(p_services, '{}'), left(coalesce(p_budget_mode, ''), 40),
    left(coalesce(p_price_mode, ''), 40), left(coalesce(p_preset_label, ''), 160),
    p_preset_min, p_preset_max, p_budget_amount, coalesce(p_budget_flexible, false),
    left(coalesce(p_timeline, ''), 240), left(coalesce(p_brief, ''), 4000),
    p_slot_start, p_slot_end, left(coalesce(p_timezone, 'UTC'), 100), 'pending_calendar'
  )
  on conflict (idempotency_key) do nothing
  returning * into created_booking;

  if created_booking.id is null then
    select * into existing_booking from public.bookings where idempotency_key = p_idempotency_key;
    if existing_booking.email <> lower(p_email)
       or existing_booking.slot_start <> p_slot_start
       or existing_booking.slot_end <> p_slot_end then
      raise exception using errcode = '22023', message = 'Idempotency key was already used for a different booking';
    end if;
    return jsonb_build_object('booking', to_jsonb(existing_booking), 'reused', true);
  end if;

  return jsonb_build_object('booking', to_jsonb(created_booking), 'reused', false);
end;
$$;

create or replace function public.prepare_quote_order(
  p_booking_id uuid,
  p_amount_paise bigint,
  p_idempotency_key uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  existing_order public.payment_orders%rowtype;
  active_order public.payment_orders%rowtype;
  target_booking public.bookings%rowtype;
  created_order public.payment_orders%rowtype;
begin
  select * into existing_order from public.payment_orders where idempotency_key = p_idempotency_key;
  if found then
    if existing_order.booking_id <> p_booking_id or existing_order.amount_paise <> p_amount_paise then
      raise exception using errcode = '22023', message = 'Idempotency key was already used for a different order';
    end if;
    return to_jsonb(existing_order);
  end if;

  select * into target_booking from public.bookings where id = p_booking_id for update;
  if not found or target_booking.status <> 'confirmed' then
    raise exception using errcode = '22023', message = 'Only confirmed bookings can be quoted';
  end if;

  select * into active_order from public.payment_orders
  where booking_id = p_booking_id and status in ('creating', 'created', 'authorized', 'paid')
  limit 1 for update;
  if found then
    if active_order.amount_paise <> p_amount_paise then
      raise exception using errcode = '23505', message = 'An active payment order already exists for a different quote';
    end if;
    return to_jsonb(active_order);
  end if;

  insert into public.payment_orders (booking_id, idempotency_key, amount_paise)
  values (p_booking_id, p_idempotency_key, p_amount_paise)
  returning * into created_order;
  return to_jsonb(created_order);
end;
$$;

create or replace function public.set_payment_order_result(
  p_order_row_id uuid,
  p_status public.payment_order_status,
  p_razorpay_order_id text default null,
  p_razorpay_payment_id text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.payment_orders
  set status = p_status,
      razorpay_order_id = coalesce(p_razorpay_order_id, razorpay_order_id),
      razorpay_payment_id = coalesce(p_razorpay_payment_id, razorpay_payment_id)
  where id = p_order_row_id and (status <> 'paid' or p_status = 'paid');
  if not found then
    raise exception 'Payment order not found';
  end if;
end;
$$;

create or replace function public.finalize_booking_calendar(
  p_booking_id uuid,
  p_calendar_event_id text,
  p_calendar_event_url text,
  p_status public.booking_status
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_status not in ('confirmed', 'failed') then
    raise exception 'Invalid final booking status';
  end if;
  update public.bookings
  set status = p_status,
      calendar_event_id = case when p_status = 'confirmed' then p_calendar_event_id else null end,
      calendar_event_url = case when p_status = 'confirmed' then p_calendar_event_url else null end
  where id = p_booking_id and status = 'pending_calendar';
  if not found then
    raise exception 'Booking is not pending calendar confirmation';
  end if;
end;
$$;

create or replace function public.finalize_payment(
  p_payment_order_id uuid,
  p_status public.payment_order_status,
  p_razorpay_payment_id text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_status not in ('authorized', 'paid') then
    raise exception 'Invalid verified payment status';
  end if;
  update public.payment_orders
  set status = case when status = 'paid' then 'paid' else p_status end,
      razorpay_payment_id = coalesce(p_razorpay_payment_id, razorpay_payment_id)
  where id = p_payment_order_id and status in ('created', 'authorized', 'paid', 'failed');
  if not found then
    raise exception 'Payment order cannot be finalized';
  end if;
end;
$$;

alter table public.profiles enable row level security;
alter table public.services enable row level security;
alter table public.projects enable row level security;
alter table public.site_settings enable row level security;
alter table public.bookings enable row level security;
alter table public.payment_orders enable row level security;

create policy "Profiles are visible to their owner" on public.profiles
  for select to authenticated using (id = (select auth.uid()) or (select public.is_owner()));
create policy "Users update their own profile" on public.profiles
  for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));

create policy "Published services are public" on public.services
  for select to anon, authenticated using (is_published or (select public.is_owner()));
create policy "Owners manage services" on public.services
  for all to authenticated using ((select public.is_owner())) with check ((select public.is_owner()));

create policy "Published projects are public" on public.projects
  for select to anon, authenticated using (is_published or (select public.is_owner()));
create policy "Owners manage projects" on public.projects
  for all to authenticated using ((select public.is_owner())) with check ((select public.is_owner()));

create policy "Public settings are readable" on public.site_settings
  for select to anon, authenticated using (
    key in (
      'studio_name', 'studio_location', 'studio_timezone', 'booking_notice',
      'contact_email', 'whatsapp_url', 'hero_title', 'hero_subtitle',
      'studio_description', 'about_text', 'instagram_url'
    ) or (select public.is_owner())
  );
create policy "Owners manage settings" on public.site_settings
  for all to authenticated using ((select public.is_owner())) with check ((select public.is_owner()));

create policy "Customers and owners read bookings" on public.bookings
  for select to authenticated using (
    customer_id = (select auth.uid())
    or (customer_id is null and lower(email) = lower(coalesce(auth.jwt() ->> 'email', '')))
    or (select public.is_owner())
  );
create policy "Owners manage bookings" on public.bookings
  for update to authenticated using ((select public.is_owner())) with check ((select public.is_owner()));

create policy "Customers and owners read payment orders" on public.payment_orders
  for select to authenticated using (
    (select public.is_owner())
    or exists (
      select 1 from public.bookings b
      where b.id = booking_id
        and (b.customer_id = (select auth.uid())
          or (b.customer_id is null and lower(b.email) = lower(coalesce(auth.jwt() ->> 'email', ''))))
    )
  );

revoke all on function public.reserve_booking(uuid, uuid, text, text, text, text, text, text[], text, text, text, numeric, numeric, numeric, boolean, text, text, timestamptz, timestamptz, text) from public, anon, authenticated;
revoke all on function public.prepare_quote_order(uuid, bigint, uuid) from public, anon, authenticated;
revoke all on function public.set_payment_order_result(uuid, public.payment_order_status, text, text) from public, anon, authenticated;
revoke all on function public.finalize_booking_calendar(uuid, text, text, public.booking_status) from public, anon, authenticated;
revoke all on function public.finalize_payment(uuid, public.payment_order_status, text) from public, anon, authenticated;
grant execute on function public.reserve_booking(uuid, uuid, text, text, text, text, text, text[], text, text, text, numeric, numeric, numeric, boolean, text, text, timestamptz, timestamptz, text) to service_role;
grant execute on function public.prepare_quote_order(uuid, bigint, uuid) to service_role;
grant execute on function public.set_payment_order_result(uuid, public.payment_order_status, text, text) to service_role;
grant execute on function public.finalize_booking_calendar(uuid, text, text, public.booking_status) to service_role;
grant execute on function public.finalize_payment(uuid, public.payment_order_status, text) to service_role;

grant select on public.services, public.projects, public.site_settings to anon, authenticated;
grant select on public.profiles to authenticated;
grant update (display_name) on public.profiles to authenticated;
grant select, update on public.bookings to authenticated;
grant select on public.payment_orders to authenticated;
grant all on public.services, public.projects, public.site_settings to authenticated;
