/* eslint-disable react-refresh/only-export-components */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import { checkLandmarkReminders, loadCohorts, must, supabase } from '../lib/api';
import type { Cohort, Member, RoleAssignment, School, Student, ViewMode } from '../lib/types';

interface SchoolContextValue {
  loading: boolean;
  schools: School[];
  school: School | null;
  member: Member | null;
  assignments: RoleAssignment[];
  cohorts: Cohort[];
  children: Student[];
  views: ViewMode[];
  view: ViewMode;
  setView: (v: ViewMode) => void;
  switchSchool: (id: string) => void;
  refresh: () => Promise<void>;
  isSuperAdmin: boolean;
  isAdmin: boolean;
  isLeader: boolean;
  isStaff: boolean;
  /** Teaches at least one class or extra-mural (teacher/coach). Admins are oversight, not teachers. */
  isTeacher: boolean;
  isClassRep: boolean;
  mustResetPassword: boolean;
  clearMustResetPassword: () => void;
}

const SchoolContext = createContext<SchoolContextValue | undefined>(undefined);

const VIEW_KEY = 'sch-view';
const SCHOOL_KEY = 'sch-school';

function readPref(key: string): string | null {
  try { return window.localStorage.getItem(key); } catch { return null; }
}
function writePref(key: string, value: string) {
  try { window.localStorage.setItem(key, value); } catch { /* private mode */ }
}

function viewsFor(assignments: RoleAssignment[]): ViewMode[] {
  const roles = new Set(assignments.map(a => a.role));
  const views: ViewMode[] = [];
  if (roles.has('super_admin') || roles.has('admin')) views.push('leader');
  if (roles.has('teacher')) views.push('teacher');
  if (roles.has('coach')) views.push('coach');
  if (roles.has('parent') || roles.has('student')) views.push('parent');
  return views;
}

export function SchoolProvider({ children: content }: { children: ReactNode }) {
  const { user } = useAuth();
  const [loading, setLoading] = useState(true);
  const [schools, setSchools] = useState<School[]>([]);
  const [schoolId, setSchoolId] = useState<string | null>(readPref(SCHOOL_KEY));
  const [member, setMember] = useState<Member | null>(null);
  const [assignments, setAssignments] = useState<RoleAssignment[]>([]);
  const [cohorts, setCohorts] = useState<Cohort[]>([]);
  const [kids, setKids] = useState<Student[]>([]);
  const [mustResetPassword, setMustResetPassword] = useState(false);
  const [repByEnrollment, setRepByEnrollment] = useState(false);
  const [view, setViewState] = useState<ViewMode>((readPref(VIEW_KEY) as ViewMode) || 'leader');
  const bootstrapped = useRef<string | null>(null);

  const bootstrap = useCallback(async () => {
    if (!user || bootstrapped.current === user.id) return;
    bootstrapped.current = user.id;
    const meta = user.user_metadata ?? {};
    const name = meta.full_name || `${meta.first_name ?? ''} ${meta.last_name ?? ''}`.trim();
    await supabase.rpc('sch_claim_invites', { p_full_name: name || null });
  }, [user]);

  const refresh = useCallback(async () => {
    if (!user) {
      setSchools([]); setAssignments([]); setCohorts([]); setKids([]); setMember(null);
      setMustResetPassword(false); setRepByEnrollment(false); setLoading(false);
      return;
    }
    setLoading(true);
    try {
      await bootstrap();
      const [acctRes, memberRowsRes] = await Promise.all([
        supabase.from('sch_accounts').select('must_reset_password').eq('user_id', user.id).maybeSingle(),
        supabase.from('sch_members').select('*, sch_schools(*)').eq('user_id', user.id),
      ]);
      setMustResetPassword(!!acctRes.data?.must_reset_password);

      const rows = (must(memberRowsRes) ?? []) as unknown as (Member & { sch_schools: School | null })[];
      const list = rows.map(r => r.sch_schools).filter((s): s is School => !!s);

      const preferred = readPref(SCHOOL_KEY);
      const active = list.find(s => s.id === (schoolId ?? preferred)) ?? list[0] ?? null;
      if (!active) {
        setSchools(list); setAssignments([]); setCohorts([]); setKids([]); setMember(null);
        return;
      }

      const [mine, cohortList, guardianRows, directStudentsRes] = await Promise.all([
        supabase.from('sch_role_assignments').select('*').eq('school_id', active.id).eq('user_id', user.id),
        loadCohorts(active.id),
        supabase.from('sch_guardians').select('sch_students(*)').eq('school_id', active.id).eq('user_id', user.id),
        supabase
          .from('sch_students')
          .select('*')
          .eq('school_id', active.id)
          .or(`user_id.eq.${user.id},parent_user_id.eq.${user.id}`),
      ]);

      const meRow = rows.find(r => r.school_id === active.id) ?? null;
      setMember(meRow);
      const myRoles = must(mine) as RoleAssignment[];
      setAssignments(myRoles);
      setCohorts(cohortList);

      const guardianKids = ((must(guardianRows) as unknown as { sch_students: Student | null }[])
        .map(g => g.sch_students)
        .filter((s): s is Student => !!s));
      const directKids = (directStudentsRes.data ?? []) as Student[];
      const seenKids = new Map<string, Student>();
      for (const k of [...directKids, ...guardianKids]) seenKids.set(k.id, k);
      const linkedStudents = Array.from(seenKids.values());
      setKids(linkedStudents);

      if (linkedStudents.length > 0) {
        const studentIds = linkedStudents.map(s => s.id);
        const { data: csRows } = await supabase
          .from('sch_cohort_students')
          .select('student_id, is_student_rep, is_parent_rep')
          .in('student_id', studentIds);
        const isRep = (csRows ?? []).some(cs => {
          const st = seenKids.get(cs.student_id);
          if (!st) return false;
          return (cs.is_student_rep && st.user_id === user.id)
            || (cs.is_parent_rep && (st.parent_user_id === user.id || guardianKids.some(g => g.id === st.id)));
        });
        setRepByEnrollment(isRep);
      } else {
        setRepByEnrollment(false);
      }

      setSchools(list);
      if (active.id !== schoolId) setSchoolId(active.id);

      // Fire any due opt-in reminders into platform notifications for teachers/coaches
      if (myRoles.some(r => r.role === 'teacher' || r.role === 'coach')) {
        checkLandmarkReminders(active.id);
      }
    } finally {
      setLoading(false);
    }
  }, [user, schoolId, bootstrap]);

  useEffect(() => { refresh(); }, [refresh]);

  const views = useMemo(() => viewsFor(assignments), [assignments]);
  const effectiveView: ViewMode = views.includes(view) ? view : (views[0] ?? 'parent');

  const setView = useCallback((v: ViewMode) => { setViewState(v); writePref(VIEW_KEY, v); }, []);
  const switchSchool = useCallback((id: string) => { setSchoolId(id); writePref(SCHOOL_KEY, id); }, []);
  const clearMustResetPassword = useCallback(() => setMustResetPassword(false), []);

  const school = schools.find(s => s.id === schoolId) ?? schools[0] ?? null;
  const isSuperAdmin = assignments.some(a => a.role === 'super_admin');
  const isAdmin = assignments.some(a => a.role === 'admin');
  const isLeader = isSuperAdmin || isAdmin;
  const isStaff = isLeader || assignments.some(a => a.role === 'teacher' || a.role === 'coach');
  const isTeacher = assignments.some(a => a.role === 'teacher' || a.role === 'coach');
  const isClassRep = assignments.some(a => a.role === 'class_rep') || repByEnrollment;

  return (
    <SchoolContext.Provider value={{
      loading, schools, school, member, assignments, cohorts, children: kids, views,
      view: effectiveView, setView, switchSchool, refresh,
      isSuperAdmin, isAdmin, isLeader, isStaff, isTeacher, isClassRep,
      mustResetPassword, clearMustResetPassword,
    }}>
      {content}
    </SchoolContext.Provider>
  );
}

export function useSchool() {
  const ctx = useContext(SchoolContext);
  if (!ctx) throw new Error('useSchool must be used within a SchoolProvider');
  return ctx;
}
