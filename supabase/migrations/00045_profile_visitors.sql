-- Profile Visits: let tutors/coaches see who (among registered users) viewed their profile, and
-- reach out to them.
--
-- Two things were missing:
--   1. A provider could read their profile_visits rows but not the *visitor's* profile (RLS only
--      exposes profiles of people they share a booking with), so every joined visitor came back
--      null and the page crashed.
--   2. Even with names visible, starting a conversation was rejected: the policy only allows it
--      when two people share a booking (or one is an admin).
--
-- Unregistered visitors have no identity to record, so only signed-in visitors appear.

-- 1. A narrow, provider-only view of visitors: no email, no other profile fields.
create or replace function public.get_profile_visitors(p_limit integer default 50)
returns table (
    visitor_id uuid,
    first_name text,
    last_name text,
    avatar_url text,
    role text,
    learner_type text,
    last_visited_at timestamptz,
    visit_count bigint
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
    if not exists (
        select 1 from public.profiles me
        where me.id = auth.uid() and me.role in ('tutor', 'coach')
    ) then
        raise exception 'Only tutors and coaches can view profile visitors'
            using errcode = '42501';
    end if;

    return query
    select
        p.id,
        p.first_name,
        p.last_name,
        p.avatar_url,
        p.role::text,
        -- Read via to_jsonb so this still works on a database where migration 00041 (which adds
        -- profiles.learner_type) hasn't been applied yet; a missing column then yields null.
        max(to_jsonb(p) ->> 'learner_type'),
        max(v.visited_at) as last_visited_at,
        count(*) as visit_count
    from public.profile_visits v
    join public.profiles p on p.id = v.visitor_id
    where v.provider_id = auth.uid()
      and p.status = 'approved'
    group by p.id, p.first_name, p.last_name, p.avatar_url, p.role
    order by max(v.visited_at) desc
    limit greatest(1, least(coalesce(p_limit, 50), 200));
end;
$$;

revoke all on function public.get_profile_visitors(integer) from public, anon;
grant execute on function public.get_profile_visitors(integer) to authenticated;

-- 2. A provider may start a conversation with someone who visited their profile.
--    (One direction only: it does not let visitors message providers they haven't booked.)
--    A SECURITY DEFINER helper, like have_booking_together, so the policy doesn't depend on the
--    caller holding table privileges on profile_visits.
create or replace function public.has_visited_profile(p_provider uuid, p_visitor uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
    select exists (
        select 1 from public.profile_visits
        where provider_id = p_provider and visitor_id = p_visitor
    );
$$;

revoke all on function public.has_visited_profile(uuid, uuid) from public, anon;
grant execute on function public.has_visited_profile(uuid, uuid) to authenticated;

drop policy if exists "Participants can start a conversation if eligible" on public.conversations;

create policy "Participants can start a conversation if eligible"
    on public.conversations for insert
    with check (
        (auth.uid() = participant_one_id or auth.uid() = participant_two_id)
        and (
            public.have_booking_together(participant_one_id, participant_two_id)
            or exists (select 1 from public.profiles where id = participant_one_id and role = 'admin')
            or exists (select 1 from public.profiles where id = participant_two_id and role = 'admin')
            or public.has_visited_profile(
                auth.uid(),
                case when participant_one_id = auth.uid() then participant_two_id else participant_one_id end
            )
        )
    );

-- 3. Table privileges. Row-level security still decides which rows (visitors insert their own visits,
--    providers read visits to their own profile); this only makes sure the base privilege exists on
--    databases where it was never granted ("permission denied for table profile_visits").
grant select, insert on public.profile_visits to authenticated;
