import { supabase } from '../../lib/supabaseClient';
import { AI_API_BASE, getAuthHeaders } from '../../lib/aiApi';
import { withSessionHold } from '../../lib/sessionKeepAlive';
import type { Cohort, Member, RoleAssignment, SchRole, Student, ViewMode } from './types';

export { supabase };

export const BUCKET = 'school-files';

export const ROLE_LABELS: Record<SchRole, string> = {
  super_admin: 'Super Admin',
  admin: 'Admin',
  teacher: 'Teacher',
  coach: 'Coach',
  parent: 'Parent',
};

export const VIEW_LABELS: Record<ViewMode, string> = {
  leader: 'School Admin',
  teacher: 'Teacher',
  coach: 'Coach',
  parent: 'Parent',
};

/** Throw a friendly Error for a Supabase error, otherwise return the data. */
export function must<T>(res: { data: T | null; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data as T;
}

export function fullName(s: Pick<Student, 'first_name' | 'last_name'>): string {
  return `${s.first_name} ${s.last_name}`.trim();
}

export function initials(name: string): string {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map(p => p[0]?.toUpperCase()).join('') || '?';
}

/** Human description of what an assignment covers, e.g. "Grade 4 · Mathematics". */
export function describeScope(a: RoleAssignment, cohorts: Cohort[]): string {
  const parts: string[] = [];
  if (a.cohort_id) parts.push(cohorts.find(c => c.id === a.cohort_id)?.name ?? 'A class or team');
  if (a.grade) parts.push(a.grade);
  if (a.sport) parts.push(`All ${a.sport} teams`);
  if (a.subject) parts.push(a.subject);
  if (!parts.length) {
    if (a.role === 'super_admin' || a.role === 'admin') return 'Whole school';
    if (a.role === 'parent') return 'Linked children';
    return 'Whole school';
  }
  return parts.join(' · ');
}

/** Mirrors sch_user_manages_cohort() in SQL so the UI shows the same cohorts the database allows. */
export function managesCohort(assignments: RoleAssignment[], c: Cohort): boolean {
  return assignments.some(a =>
    a.role === 'super_admin'
    || (a.role === 'admin' && !a.cohort_id && !a.grade && !a.sport)
    || (a.role !== 'parent' && a.cohort_id === c.id)
    || ((a.role === 'admin' || a.role === 'teacher') && !a.cohort_id && c.kind === 'class' && !!a.grade && a.grade === c.grade)
    || ((a.role === 'admin' || a.role === 'coach') && !a.cohort_id && c.kind === 'team' && !!a.sport && a.sport === c.sport),
  );
}

/** Cohorts relevant to the current view: teachers see classes, coaches see teams. */
export function cohortsForView(view: ViewMode, assignments: RoleAssignment[], cohorts: Cohort[]): Cohort[] {
  const managed = cohorts.filter(c => managesCohort(assignments, c));
  if (view === 'teacher') return managed.filter(c => c.kind === 'class');
  if (view === 'coach') return managed.filter(c => c.kind === 'team');
  return managed;
}

export function sortCohorts(list: Cohort[]): Cohort[] {
  return [...list].sort((a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name, undefined, { numeric: true }));
}

export async function loadCohorts(schoolId: string): Promise<Cohort[]> {
  return sortCohorts(must(await supabase.from('sch_cohorts').select('*').eq('school_id', schoolId)) as Cohort[]);
}

export async function loadMembers(schoolId: string): Promise<Member[]> {
  const rows = must(await supabase.from('sch_members').select('*').eq('school_id', schoolId)) as Member[];
  return rows.sort((a, b) => a.full_name.localeCompare(b.full_name));
}

export async function loadAssignments(schoolId: string): Promise<RoleAssignment[]> {
  return must(await supabase.from('sch_role_assignments').select('*').eq('school_id', schoolId)) as RoleAssignment[];
}

export async function loadCohortStudents(cohortId: string): Promise<Student[]> {
  const rows = must(
    await supabase.from('sch_cohort_students').select('sch_students(*)').eq('cohort_id', cohortId),
  ) as unknown as { sch_students: Student | null }[];
  return rows
    .map(r => r.sch_students)
    .filter((s): s is Student => !!s)
    .sort((a, b) => a.last_name.localeCompare(b.last_name) || a.first_name.localeCompare(b.first_name));
}

export async function uploadSchoolFile(schoolId: string, file: File): Promise<string> {
  const safe = file.name.replace(/[^\w.-]+/g, '_');
  const path = `${schoolId}/${crypto.randomUUID()}-${safe}`;
  const { error } = await supabase.storage.from(BUCKET).upload(path, file, { upsert: false });
  if (error) throw new Error(error.message);
  return path;
}

export async function openSchoolFile(path: string): Promise<void> {
  // Open the tab synchronously so mobile browsers don't treat it as a blocked pop-up.
  const tab = window.open('', '_blank');
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(path, 60 * 10);
  if (error || !data) {
    tab?.close();
    throw new Error(error?.message ?? 'Could not open the file.');
  }
  if (tab) tab.location.href = data.signedUrl;
  else window.location.href = data.signedUrl;
}

async function authedRequest<T>(method: 'POST' | 'PATCH' | 'DELETE', path: string, body: unknown, fallback: string): Promise<T> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error('Please sign in again.');
  const headers: Record<string, string> = { Authorization: `Bearer ${session.access_token}` };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${AI_API_BASE}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    let detail = fallback;
    try { detail = (await res.json())?.detail || fallback; } catch { /* keep fallback */ }
    throw new Error(detail);
  }
  return res.json();
}

function authedPost<T>(path: string, body: unknown, fallback: string): Promise<T> {
  return authedRequest<T>('POST', path, body, fallback);
}

/** Sign in with either an email address or an admin-created username. */
export async function loginWithIdentifier(identifier: string, password: string): Promise<void> {
  const cleaned = identifier.trim();
  if (!cleaned || !password) throw new Error('Enter your username (or email) and password.');

  if (cleaned.includes('@')) {
    const { error } = await supabase.auth.signInWithPassword({ email: cleaned.toLowerCase(), password });
    if (error) {
      throw new Error(
        error.message === 'Invalid login credentials'
          ? 'That username/email and password don’t match. Please try again.'
          : error.message,
      );
    }
    return;
  }

  const res = await fetch(`${AI_API_BASE}/schools/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: cleaned, password }),
  });
  if (!res.ok) {
    let detail = 'That username/email and password don’t match. Please try again.';
    try { detail = (await res.json())?.detail || detail; } catch { /* keep default */ }
    throw new Error(detail);
  }
  const tokens = (await res.json()) as { access_token: string; refresh_token: string };
  const { error } = await supabase.auth.setSession({
    access_token: tokens.access_token,
    refresh_token: tokens.refresh_token,
  });
  if (error) throw new Error(error.message);
}

export interface CreateAccountPayload {
  school_id: string;
  full_name: string;
  username: string;
  password: string;
  email?: string | null;
  phone?: string | null;
  role: SchRole;
  cohort_id?: string | null;
  grade?: string | null;
  sport?: string | null;
  subject?: string | null;
  student_id?: string | null;
  relationship?: string | null;
}

export interface CreatedAccountResponse {
  user_id: string;
  member_id: string | null;
  full_name: string;
  username: string;
  email: string | null;
  phone: string | null;
  role: SchRole;
}

export function createSchoolAccount(payload: CreateAccountPayload) {
  return authedPost<CreatedAccountResponse>(
    '/schools/accounts',
    payload,
    'Could not create the user account. Please check the details and try again.',
  );
}

export function resetSchoolAccountPassword(schoolId: string, userId: string, password: string) {
  return authedPost<{ ok: boolean; user_id: string; full_name: string; username: string | null; email: string | null; phone: string | null }>(
    '/schools/accounts/reset-password',
    { school_id: schoolId, user_id: userId, password },
    'Could not reset the password. Please try again.',
  );
}

export function updateSchoolAccount(
  userId: string,
  payload: { school_id: string; full_name?: string; username?: string; email?: string; phone?: string },
) {
  return authedRequest<Member>(
    'PATCH',
    `/schools/accounts/${encodeURIComponent(userId)}`,
    payload,
    'Could not update the account details. Please try again.',
  );
}

export function removeSchoolAccount(schoolId: string, userId: string) {
  return authedRequest<{ ok: boolean; auth_deleted: boolean }>(
    'DELETE',
    `/schools/accounts/${encodeURIComponent(userId)}?school_id=${encodeURIComponent(schoolId)}`,
    undefined,
    'Could not remove this person from the school.',
  );
}

export function sendCredentialsEmail(payload: {
  school_id: string;
  to: string;
  full_name: string;
  role_label: string;
  username: string;
  password: string;
  login_url: string;
  is_reset?: boolean;
}) {
  return authedPost<{ ok: boolean }>(
    '/schools/accounts/send-credentials-email',
    payload,
    'Could not send the credentials email.',
  );
}

/** Suggest a clean login username from a person's full name, e.g. "Mrs N. Dlamini" -> "n.dlamini". */
export function suggestUsername(fullNameInput: string): string {
  const titles = new Set(['mr', 'mrs', 'ms', 'miss', 'dr', 'prof', 'sir', 'coach']);
  const tokens = fullNameInput
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  const meaningful = tokens.filter((t, idx) => !(idx === 0 && tokens.length > 1 && titles.has(t)));
  const joined = (meaningful.length ? meaningful : tokens).join('.');
  const clean = joined.replace(/^\.+|\.+$/g, '').slice(0, 28);
  return clean;
}

/** Generate an easy-to-type password without confusing characters (0/O, 1/l/I). */
export function generatePassword(): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghjkmnpqrstuvwxyz';
  const digits = '23456789';
  const all = upper + lower + digits;
  const pick = (charset: string) => {
    const arr = new Uint32Array(1);
    crypto.getRandomValues(arr);
    return charset[arr[0] % charset.length];
  };
  const chars = [
    pick(upper), pick(lower), pick(lower), pick(digits),
    pick(upper), pick(lower), pick(digits), pick(all),
  ];
  return `${chars.slice(0, 4).join('')}-${chars.slice(4).join('')}`;
}

export function joinLiveClass(liveClassId: string) {
  return authedPost<{ room_url: string; token: string; is_host: boolean }>(
    '/schools/live-classes/join',
    { live_class_id: liveClassId },
    'We could not open the class video. Please try again in a moment.',
  );
}

export async function generateInsights(text: string) {
  return withSessionHold('schools:generate-insights', async () => {
    const res = await fetch(`${AI_API_BASE}/generate-insights`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(await getAuthHeaders()) },
      body: JSON.stringify({ text }),
    });
    if (!res.ok) throw new Error('The AI service is busy. Please try again in a minute.');
    return res.json() as Promise<{ summary: string; insights: string[]; key_topics: string[] }>;
  });
}

export function formatDate(value: string | null | undefined, withTime = false): string {
  if (!value) return '';
  const d = new Date(value.length === 10 ? `${value}T00:00:00` : value);
  return d.toLocaleString(undefined, withTime
    ? { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }
    : { day: 'numeric', month: 'short', year: 'numeric' });
}

export function timeAgo(value: string): string {
  const mins = Math.round((Date.now() - new Date(value).getTime()) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs} h ago`;
  return formatDate(value);
}
