-- ============================================================================
-- 00043: Sharing a folder shares its contents
-- ============================================================================
-- Previously a folder grant only exposed files whose visibility was 'public' or
-- 'students_only', so files that were Drafts ('private') or 'tutors_coaches_only'
-- inside a shared folder silently stayed hidden and the folder looked empty.
--
-- 1. RLS: files inside a folder that has been shared with a student (directly or via
--    an ancestor folder) are visible to that student unless they are still Drafts.
-- 2. Backfill: files in already-shared folder trees that were hidden only because of
--    'tutors_coaches_only' are published to 'students_only'. Drafts are left alone
--    here; the app publishes them at share time with an explicit notice.
-- ============================================================================

drop policy if exists "Students can view granted resources" on public.shared_files;
create policy "Students can view granted resources"
  on public.shared_files for select
  using (
    auth.uid() is not null
    and (
      (
        visibility in ('public', 'students_only')
        and public.student_has_file_access(auth.uid(), id, uploaded_by)
      )
      or (
        visibility <> 'private'
        and folder_id is not null
        and public.folder_or_ancestor_is_granted(auth.uid(), folder_id, uploaded_by)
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

-- Backfill: publish 'tutors_coaches_only' files that live inside folder trees already shared.
with recursive shared_roots as (
  select distinct folder_id as id
  from public.student_resource_access
  where folder_id is not null
),
tree as (
  select f.id from public.folders f join shared_roots r on r.id = f.id
  union
  select c.id from public.folders c join tree t on c.parent_folder_id = t.id
)
update public.shared_files sf
set visibility = 'students_only', updated_at = now()
where sf.visibility = 'tutors_coaches_only'
  and sf.folder_id in (select id from tree);

notify pgrst, 'reload schema';
