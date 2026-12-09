create or replace function public.get_my_bookings()
returns setof public.bookings
language sql
stable
security definer
set search_path = ''
as $$
  select b.*
  from public.bookings b
  where b.customer_id = (select auth.uid())
     or (
       b.customer_id is null
       and lower(b.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
     )
  order by b.slot_start desc;
$$;

revoke all on function public.get_my_bookings() from public, anon;
grant execute on function public.get_my_bookings() to authenticated;

alter table public.bookings
  add column if not exists lead_status text not null default 'new'
  check (lead_status in ('new', 'contacted', 'qualified', 'quoted', 'won', 'lost'));

drop policy if exists "Public settings are readable" on public.site_settings;
create policy "Public settings are readable" on public.site_settings
  for select to anon, authenticated using (
    key in (
      'studio_name', 'studio_location', 'studio_timezone', 'booking_notice',
      'contact_email', 'whatsapp_url', 'hero_title', 'hero_subtitle',
      'studio_description', 'about_text', 'instagram_url', 'heroHeadline',
      'heroCopy', 'approachHeading', 'approachCopy'
    ) or (select public.is_owner())
  );
