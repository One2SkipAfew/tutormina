import { supabase } from './supabaseClient';
import type { LearningEvent, SessionRecording, SharedFile, UserRole } from '../types/lms';
import { getMyBookingsAsCustomer } from './bookings';
import { getFiles, uploadFile } from './sharedDrive';

export interface NewLearningEvent {
  event_type: LearningEvent['event_type'];
  title: string;
  description?: string | null;
  event_date?: string | null;
  student_id?: string;
}

export interface LogEventResultInput {
  resultText?: string | null;
  resultNotes?: string | null;
  resultFileUrl?: string | null;
}

interface ProfileSummaryRow {
  id: string;
  first_name: string;
  last_name: string;
  role: UserRole;
}

async function enrichLearningEvents(rows: LearningEvent[]): Promise<LearningEvent[]> {
  if (rows.length === 0) return [];

  const profileIds = Array.from(
    new Set(
      rows
        .flatMap((row) => [row.student_id, row.created_by ?? null])
        .filter((id): id is string => Boolean(id))
    )
  );

  if (profileIds.length === 0) return rows;

  const { data: profiles } = await supabase
    .from('profiles')
    .select('id, first_name, last_name, role')
    .in('id', profileIds);

  const byId = new Map<string, ProfileSummaryRow>();
  for (const p of (profiles ?? []) as ProfileSummaryRow[]) {
    byId.set(p.id, p);
  }

  return rows.map((row) => {
    const student = byId.get(row.student_id);
    const creator = row.created_by ? byId.get(row.created_by) : undefined;
    const studentName = student ? `${student.first_name ?? ''} ${student.last_name ?? ''}`.trim() : undefined;
    const creatorName = creator ? `${creator.first_name ?? ''} ${creator.last_name ?? ''}`.trim() : undefined;

    return {
      ...row,
      student_name: studentName || undefined,
      creator_name: creatorName || undefined,
      creator_role: creator?.role,
    };
  });
}

export async function getMyLearningEvents(): Promise<LearningEvent[]> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Not authenticated');

  const { data, error } = await supabase
    .from('learning_events')
    .select('*')
    .eq('student_id', user.id)
    .order('event_date', { ascending: true, nullsFirst: false });

  if (error) throw error;
  return enrichLearningEvents((data ?? []) as LearningEvent[]);
}

/**
 * Fetches all syllabus / plan items relevant to a tutor or coach:
 * - Items belonging to any of their active students/clients (whether set by the provider or added by the learner)
 * - Items in the provider's own master/personal syllabus (student_id = provider.id)
 */
export async function getProviderLearningEvents(learnerIds: string[]): Promise<LearningEvent[]> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Not authenticated');

  const targetIds = Array.from(new Set([user.id, ...learnerIds]));

  const { data, error } = await supabase
    .from('learning_events')
    .select('*')
    .in('student_id', targetIds)
    .order('event_date', { ascending: true, nullsFirst: false });

  if (error) throw error;
  return enrichLearningEvents((data ?? []) as LearningEvent[]);
}

export async function addLearningEvent(input: NewLearningEvent): Promise<LearningEvent> {
  const [created] = await addLearningEventsForTargets(input, [input.student_id ?? '']);
  return created;
}

/**
 * Creates a syllabus / plan item for one learner or batch-assigns it across multiple learners
 * (e.g. "All Active Students" / "All Active Clients").
 */
export async function addLearningEventsForTargets(
  input: Omit<NewLearningEvent, 'student_id'>,
  targetStudentIds: string[]
): Promise<LearningEvent[]> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Not authenticated');

  const resolvedTargets = Array.from(
    new Set(targetStudentIds.map((id) => id || user.id))
  );

  const payloads = resolvedTargets.map((studentId) => ({
    student_id: studentId,
    created_by: user.id,
    event_type: input.event_type,
    title: input.title,
    description: input.description || null,
    event_date: input.event_date || null,
  }));

  let { data, error } = await supabase
    .from('learning_events')
    .insert(payloads)
    .select();

  // Graceful rollout fallback if created_by column has not yet been migrated on DB
  if (error && error.message?.includes('created_by')) {
    const legacyPayloads = resolvedTargets.map((studentId) => ({
      student_id: studentId,
      event_type: input.event_type,
      title: input.title,
      description: input.description || null,
      event_date: input.event_date || null,
    }));
    const retry = await supabase.from('learning_events').insert(legacyPayloads).select();
    data = retry.data;
    error = retry.error;
  }

  if (error) throw error;
  return enrichLearningEvents((data ?? []) as LearningEvent[]);
}

export async function logEventResult(
  id: string,
  resultTextOrInput: string | LogEventResultInput,
  legacyResultFileUrl?: string | null
): Promise<void> {
  const normalized: LogEventResultInput =
    typeof resultTextOrInput === 'string'
      ? { resultText: resultTextOrInput, resultNotes: null, resultFileUrl: legacyResultFileUrl }
      : resultTextOrInput;

  const trimmedScore = normalized.resultText?.trim() || null;
  const trimmedNotes = normalized.resultNotes?.trim() || null;
  const fileUrl = normalized.resultFileUrl || null;

  let { error } = await supabase
    .from('learning_events')
    .update({
      status: 'completed',
      result_text: trimmedScore,
      result_notes: trimmedNotes,
      result_file_url: fileUrl,
    })
    .eq('id', id);

  // Graceful rollout fallback if result_notes column is not yet applied
  if (error && error.message?.includes('result_notes')) {
    const combinedText = [trimmedScore, trimmedNotes ? `Notes: ${trimmedNotes}` : null]
      .filter(Boolean)
      .join(' — ') || null;
    const retry = await supabase
      .from('learning_events')
      .update({
        status: 'completed',
        result_text: combinedText,
        result_file_url: fileUrl,
      })
      .eq('id', id);
    error = retry.error;
  }

  if (error) throw error;
}

export async function deleteLearningEvent(id: string): Promise<void> {
  const { error } = await supabase.from('learning_events').delete().eq('id', id);
  if (error) throw error;
}

export interface MyTutor {
  id: string;
  name: string;
  avatar_url: string | null;
}

// Distinct tutors/coaches the student has an actual booking with - who a submission can be sent to.
export async function getMyTutors(): Promise<MyTutor[]> {
  const bookings = await getMyBookingsAsCustomer();
  const byId = new Map<string, MyTutor>();
  for (const b of bookings) {
    if (!byId.has(b.provider_id)) {
      byId.set(b.provider_id, { id: b.provider_id, name: b.provider_name, avatar_url: b.provider_avatar_url });
    }
  }
  return Array.from(byId.values());
}

export async function submitFileToProvider(file: File, providerId: string, title: string): Promise<void> {
  await uploadFile(file, {
    title,
    file_type: 'document',
    visibility: 'private',
    sharedWithId: providerId,
  });
}

// Files submitted directly to the logged-in tutor/coach by their students/clients.
export async function getReceivedSubmissions(): Promise<SharedFile[]> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Not authenticated');
  return getFiles({ sharedWithId: user.id, limit: 25 });
}

// Recently processed session recordings (uploaded or Chommie-captured) to surface as
// session notes in the Learning Zone.
export async function getMyRecentRecordings(limit = 5): Promise<SessionRecording[]> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Not authenticated');

  const { data, error } = await supabase
    .from('session_recordings')
    .select('*')
    .eq('owner_id', user.id)
    .eq('status', 'ready')
    .order('completed_at', { ascending: false })
    .limit(limit);

  if (error) throw error;
  return (data ?? []) as SessionRecording[];
}

function getWeekStart(date: Date): Date {
  const d = new Date(date);
  d.setDate(d.getDate() - d.getDay());
  d.setHours(0, 0, 0, 0);
  return d;
}

// Consecutive weeks (including the current week) with at least one completed session.
export async function getLearningStreak(): Promise<number> {
  const bookings = await getMyBookingsAsCustomer();
  const completedWeeks = new Set(
    bookings.filter((b) => b.status === 'completed').map((b) => getWeekStart(new Date(b.session_date)).getTime())
  );

  let streak = 0;
  const cursor = getWeekStart(new Date());
  while (completedWeeks.has(cursor.getTime())) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 7);
  }
  return streak;
}
