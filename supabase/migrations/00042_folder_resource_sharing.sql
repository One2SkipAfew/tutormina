-- ============================================================================
-- 00042: Folder-level resource sharing for Tutors & Coaches
-- ============================================================================
-- Extends student_resource_access with folder_id so Tutors and Coaches can
-- share entire folders (including subfolders and any future files added to
-- those folders) with Students and Clients, alongside individual files or
-- whole-library grants.
-- ============================================================================

alter table public.student_resource_access
  add column if not exists folder_id uuid references public.folders(id) on delete cascade;

create index if not exists idx_student_resource_access_folder
  on public.student_resource_access(student_id, folder_id);

-- 1. True if grant_all is enabled for (student, owner) OR start_folder_id (or any
--    of its ancestor folders) has been shared with the student.
create or replace function public.folder_or_ancestor_is_granted(
  student_uid uuid,
  start_folder_id uuid,
  owner_uid uuid
)
returns boolean
language sql
security definer
set search_path = public
as $$
  with recursive ancestors as (
    select f.id, f.parent_folder_id, 0 as depth
    from public.folders f
    where f.id = start_folder_id
    union all
    select p.id, p.parent_folder_id, a.depth + 1
    from public.folders p
    join ancestors a on p.id = a.parent_folder_id
    where a.depth < 25
  )
  select exists (
    select 1
    from public.student_resource_access sra
    where sra.student_id = student_uid
      and sra.provider_id = owner_uid
      and (
        sra.grant_all = true
        or sra.folder_id in (select id from ancestors)
      )
  );
$$;

-- 2. True if target_folder_id (or an ancestor) is shared, OR if a nested
--    descendant subfolder is shared (allowing navigation down to that subfolder).
create or replace function public.folder_is_visible_to_student(
  student_uid uuid,
  target_folder_id uuid,
  owner_uid uuid
)
returns boolean
language sql
security definer
set search_path = public
as $$
  with recursive descendants as (
    select f.id, 0 as depth
    from public.folders f
    where f.id = target_folder_id
    union all
    select c.id, d.depth + 1
    from public.folders c
    join descendants d on c.parent_folder_id = d.id
    where d.depth < 25
  )
  select public.folder_or_ancestor_is_granted(student_uid, target_folder_id, owner_uid)
      or exists (
        select 1
        from public.student_resource_access sra
        where sra.student_id = student_uid
          and sra.provider_id = owner_uid
          and sra.folder_id in (select id from descendants)
      );
$$;

-- 3. Keep 2-arg helper for backwards compatibility; use folder_is_visible_to_student on folders RLS.
create or replace function public.student_has_file_access(
  student_uid uuid,
  file_uid uuid,
  uploader_uid uuid
)
returns boolean
language sql
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.student_resource_access sra
    where sra.student_id = student_uid
      and sra.provider_id = uploader_uid
      and (sra.grant_all = true or sra.file_id = file_uid)
  );
$$;

-- 4. Update public.shared_files policy to include files inside shared folders
drop policy if exists "Students can view granted resources" on public.shared_files;
create policy "Students can view granted resources"
  on public.shared_files for select
  using (
    auth.uid() is not null
    and (
      (
        visibility in ('public', 'students_only')
        and (
          public.student_has_file_access(auth.uid(), id, uploaded_by)
          or (
            folder_id is not null
            and public.folder_or_ancestor_is_granted(auth.uid(), folder_id, uploaded_by)
          )
        )
      )
      or (
        visibility = 'tutors_coaches_only'
        and exists (
          select 1 from public.profiles
          where id = auth.uid() and role in ('tutor', 'coach')
        )
      )
    )
  );

-- 5. Update public.folders policy so students/clients only see folders shared with them
drop policy if exists "Users can view accessible folders" on public.folders;
create policy "Users can view accessible folders"
  on public.folders for select
  using (
    auth.uid() is not null
    and (
      auth.uid() = folders.owner_id
      or public.is_admin()
      or public.folder_is_visible_to_student(auth.uid(), folders.id, folders.owner_id)
    )
  );

-- 6. Update notification trigger to announce shared folders as well as files/libraries
create or replace function public.handle_resource_access_granted()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_provider_name text;
  v_file_title text;
  v_folder_name text;
  v_notif_type text;
  v_notif_title text;
  v_body text;
  v_related_id uuid;
begin
  select trim(first_name || ' ' || last_name) into v_provider_name
  from public.profiles where id = new.provider_id;

  if new.grant_all then
    v_notif_type := 'file_added';
    v_notif_title := 'Resource library shared with you';
    v_body := coalesce(nullif(v_provider_name, ''), 'Your professional') || ' shared their resource library with you.';
    v_related_id := null;
  elsif new.folder_id is not null then
    select name into v_folder_name from public.folders where id = new.folder_id;
    v_notif_type := 'folder_created';
    v_notif_title := 'New folder shared with you';
    v_body := coalesce(nullif(v_provider_name, ''), 'Your professional') || ' shared the "'
              || coalesce(v_folder_name, 'Resources') || '" folder with you.';
    v_related_id := new.folder_id;
  else
    select title into v_file_title from public.shared_files where id = new.file_id;
    v_notif_type := 'file_added';
    v_notif_title := 'New resource shared with you';
    v_body := coalesce(nullif(v_provider_name, ''), 'Your professional') || ' shared "'
              || coalesce(v_file_title, 'a resource') || '" with you.';
    v_related_id := new.file_id;
  end if;

  insert into public.notifications (user_id, type, title, body, link, related_id)
  values (
    new.student_id,
    v_notif_type,
    v_notif_title,
    v_body,
    '/dashboard/shared-drive',
    v_related_id
  );

  return new;
end;
$$;

notify pgrst, 'reload schema';
