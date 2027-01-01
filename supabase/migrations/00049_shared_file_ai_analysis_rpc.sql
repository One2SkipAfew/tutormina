-- ============================================================================
-- 00049: Allow authorized viewers of a shared resource to cache AI summaries
--        and insights on public.shared_files
-- ============================================================================
-- Previously only the file's uploader could UPDATE public.shared_files, so when
-- a student, client, or peer tutor/coach clicked "Summarise with AI" or
-- "Extract Insights" in SharedDrive, saving the AI analysis threw an RLS error.
--
-- This SECURITY DEFINER helper verifies that the caller is permitted to view
-- the file (uploader, admin, direct 1:1 recipient, granted student/client via
-- file/folder/library access, or peer tutor/coach on 'tutors_coaches_only') and
-- updates ONLY the AI metadata columns (ai_summary, ai_insights, ai_key_topics,
-- ai_processed_at).
-- ============================================================================

begin;

create or replace function public.save_shared_file_ai_analysis(
  p_file_id uuid,
  p_summary text default null,
  p_insights text[] default null,
  p_key_topics text[] default null
)
returns public.shared_files
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_file public.shared_files;
  v_allowed boolean := false;
begin
  if v_uid is null then
    raise exception 'Not authenticated';
  end if;

  select * into v_file
  from public.shared_files
  where id = p_file_id;

  if not found then
    raise exception 'Resource not found';
  end if;

  -- Mirror SELECT visibility rules on public.shared_files
  if v_file.uploaded_by = v_uid
     or public.is_admin()
     or v_file.shared_with_id = v_uid
     or (
       v_file.visibility in ('public', 'students_only')
       and public.student_has_file_access(v_uid, v_file.id, v_file.uploaded_by)
     )
     or (
       v_file.visibility <> 'private'
       and v_file.folder_id is not null
       and public.folder_or_ancestor_is_granted(v_uid, v_file.folder_id, v_file.uploaded_by)
     )
     or (
       v_file.visibility = 'tutors_coaches_only'
       and exists (
         select 1 from public.profiles
         where id = v_uid and role in ('tutor', 'coach')
       )
     )
  then
    v_allowed := true;
  end if;

  if not v_allowed then
    raise exception 'Not authorized to access this resource';
  end if;

  update public.shared_files
  set
    ai_summary = coalesce(p_summary, ai_summary),
    ai_insights = coalesce(p_insights, ai_insights),
    ai_key_topics = coalesce(p_key_topics, ai_key_topics),
    ai_processed_at = timezone('utc'::text, now()),
    updated_at = timezone('utc'::text, now())
  where id = p_file_id
  returning * into v_file;

  return v_file;
end;
$$;

grant execute on function public.save_shared_file_ai_analysis(uuid, text, text[], text[]) to authenticated, service_role;

commit;

notify pgrst, 'reload schema';
