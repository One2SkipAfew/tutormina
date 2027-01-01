-- ============================================================================
-- 00048: Open Learning Zone to Coaches & Tutors, add Meeting/Session & Review
--        event types, and add result_notes when logging results
-- ============================================================================
-- 1. Expands public.learning_events.event_type to include 'meeting_session'
--    (Meeting/Session) and 'review' (Review).
-- 2. Adds result_notes (notes recorded when logging results) and created_by
--    (tracks whether the student/client or their tutor/coach created the item).
-- 3. Allows tutors and coaches to view, create, update (including logging
--    results/notes), and delete syllabus / plan items for their active
--    students and clients (non-cancelled bookings), as well as their own
--    personal/master plan items.
-- 4. Allows tutors, coaches, students, and clients to view direct 1:1 file
--    submissions and Learning Zone result attachments in storage.
-- ============================================================================

begin;

-- 1. Add new columns to public.learning_events (idempotent)
alter table public.learning_events
  add column if not exists result_notes text,
  add column if not exists created_by uuid references public.profiles(id) on delete set null default auth.uid();

-- Backfill existing items so created_by defaults to the owning student/client
update public.learning_events
set created_by = student_id
where created_by is null;

create index if not exists idx_learning_events_created_by
  on public.learning_events(created_by);

-- 2. Replace event_type check constraint to allow 'meeting_session' and 'review'
do $$
declare
  r record;
begin
  for r in
    select c.conname
    from pg_constraint c
    join pg_class t on t.oid = c.conrelid
    join pg_namespace n on n.oid = t.relnamespace
    where n.nspname = 'public'
      and t.relname = 'learning_events'
      and c.contype = 'c'
      and pg_get_constraintdef(c.oid) ilike '%event_type%'
  loop
    execute format('alter table public.learning_events drop constraint if exists %I', r.conname);
  end loop;
end $$;

alter table public.learning_events
  add constraint learning_events_event_type_check
  check (event_type in (
    'benchmark',
    'deadline',
    'submission',
    'test',
    'exam',
    'meeting_session',
    'review'
  ));

-- 3. Helper: true when p_provider is a tutor/coach who has a non-cancelled
--    booking with p_student.
create or replace function public.provider_can_manage_learner_events(
  p_provider uuid,
  p_student uuid
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles prof
    join public.bookings b on b.provider_id = prof.id
    where prof.id = p_provider
      and prof.role in ('tutor', 'coach')
      and b.customer_id = p_student
      and b.status <> 'cancelled'
  );
$$;

grant execute on function public.provider_can_manage_learner_events(uuid, uuid) to authenticated, service_role;

-- 4. RLS policies on public.learning_events
drop policy if exists "Students manage own learning events" on public.learning_events;
create policy "Students manage own learning events"
  on public.learning_events for all
  using (auth.uid() = student_id)
  with check (auth.uid() = student_id);

drop policy if exists "Providers manage learning events for booked learners" on public.learning_events;
create policy "Providers manage learning events for booked learners"
  on public.learning_events for all
  using (
    created_by = auth.uid()
    or public.provider_can_manage_learner_events(auth.uid(), student_id)
  )
  with check (
    auth.uid() = student_id
    or public.provider_can_manage_learner_events(auth.uid(), student_id)
  );

drop policy if exists "Admins can view all learning events" on public.learning_events;
create policy "Admins can view all learning events"
  on public.learning_events for select
  using (public.is_admin());

grant select, insert, update, delete on public.learning_events to authenticated;
grant select, insert, update, delete on public.learning_events to service_role;

-- 5. Storage access for direct 1:1 submitted work and Learning Zone result papers
drop policy if exists "Authorized users can view shared-drive files" on storage.objects;
create policy "Authorized users can view shared-drive files"
  on storage.objects for select
  using (
    bucket_id = 'shared-drive'
    and auth.uid() is not null
    and (
      (storage.foldername(name))[1] = auth.uid()::text
      or public.is_admin()
      or exists (
        select 1 from public.student_resource_access sra
        where sra.student_id = auth.uid()
          and sra.provider_id::text = (storage.foldername(name))[1]
      )
      or exists (
        select 1 from public.shared_files sf
        where sf.storage_path = name
          and sf.shared_with_id = auth.uid()
      )
      or (
        name like '%/student-document_%'
        and exists (
          select 1 from public.bookings b
          where b.status <> 'cancelled'
            and (
              (b.provider_id = auth.uid() and b.customer_id::text = (storage.foldername(name))[1])
              or (b.customer_id = auth.uid() and b.provider_id::text = (storage.foldername(name))[1])
            )
        )
      )
    )
  );

commit;

notify pgrst, 'reload schema';
