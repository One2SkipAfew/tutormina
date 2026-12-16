/* eslint-disable react-refresh/only-export-components */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import { loadCohorts, must, supabase } from '../lib/api';
import type { Cohort, RoleAssignment, School, Student, ViewMode } from '../lib/types';

interface SchoolContextValue {
  loading: boolean;
  schools: School[];
  school: School | null;
  member: { full_name: string; username: string | null; email: string | null } | null;
  assignments: RoleAssignment[];
  cohorts: Cohort[];
  children: Student[];
  views: ViewMode[];
  view: ViewMode;
  setView: (v: ViewMode) => void;
  switchSchool: (id: string) => void;
  refresh: () => Promise<void>;
  isSuperAdmin: boolean;
  isLeader: boolean;
}

const SchoolContext = createContext<SchoolContextValue | undefined>(undefined);

const VIEW_KEY = 'sch-view';
const SCHOOL_KEY = 'sch-school';

function readPref(key: string): string | null {
  try { return window.localStorage.getItem(key); } catch { return null; }
}
function writePref(key: string, value: string) {
  try { window.localStorage.setItem(key, value); } catch { /* private mode — preference just isn't remembered */ }
}

function viewsFor(assignments: RoleAssignment[]): ViewMode[] {
  const roles = new Set(assignments.map(a => a.role));
  const views: ViewMode[] = [];
  if (roles.has('super_admin') || roles.has('admin')) views.push('leader');
  if (roles.has('teacher')) views.push('teacher');
  if (roles.has('coach')) views.push('coach');
  if (roles.has('parent')) views.push('parent');
  return views;
}

export function SchoolProvider({ children: content }: { children: ReactNode }) {
  const { user } = useAuth();
  const [loading, setLoading] = useState(true);
  const [schools, setSchools] = useState<School[]>([]);
  const [schoolId, setSchoolId] = useState<string | null>(readPref(SCHOOL_KEY));
  const [member, setMember] = useState<SchoolContextValue['member']>(null);
  const [assignments, setAssignments] = useState<RoleAssignment[]>([]);
  const [cohorts, setCohorts] = useState<Cohort[]>([]);
  const [kids, setKids] = useState<Student[]>([]);
  const [view, setViewState] = useState<ViewMode>((readPref(VIEW_KEY) as ViewMode) || 'leader');
  const bootstrapped = useRef<string | null>(null);

  /**
   * First load after sign-in: accept any invites sent to this email, and finish a school
   * registration that had to wait for email confirmation.
   */
  const bootstrap = useCallback(async () => {
    if (!user || bootstrapped.current === user.id) return;
    bootstrapped.current = user.id;
    const meta = user.user_metadata ?? {};
    const name = meta.full_name || `${meta.first_name ?? ''} ${meta.last_name ?? ''}`.trim();
    await supabase.rpc('sch_claim_invites', { p_full_name: name || null });

    const pending = meta.pending_school as { name: string; phone?: string; address?: string } | undefined;
    if (pending?.name) {
      const { count } = await supabase.from('sch_members').select('id', { count: 'exact', head: true }).eq('user_id', user.id);
      if (!count) {
        const { data: id } = await supabase.rpc('sch_register_school', {
          p_name: pending.name, p_full_name: name, p_email: user.email, p_phone: pending.phone ?? null, p_address: pending.address ?? null,
        });
        if (id) writePref(SCHOOL_KEY, id as string);
      }
      await supabase.auth.updateUser({ data: { pending_school: null } });
    }
  }, [user]);

  const refresh = useCallback(async () => {
    if (!user) {
      setSchools([]); setAssignments([]); setCohorts([]); setKids([]); setMember(null); setLoading(false);
      return;
    }
    setLoading(true);
    try {
      await bootstrap();
      const rows = must(await supabase.from('sch_members').select('full_name, username, email, school_id, sch_schools(*)').eq('user_id', user.id)) as unknown as
        { full_name: string; username: string | null; email: string | null; school_id: string; sch_schools: School | null }[];
      const list = rows.map(r => r.sch_schools).filter((s): s is School => !!s);

      const preferred = readPref(SCHOOL_KEY);
      const active = list.find(s => s.id === (schoolId ?? preferred)) ?? list[0] ?? null;
      if (!active) { setSchools(list); setAssignments([]); setCohorts([]); setKids([]); setMember(null); return; }

      const [mine, cohortList, guardianRows] = await Promise.all([
        supabase.from('sch_role_assignments').select('*').eq('school_id', active.id).eq('user_id', user.id),
        loadCohorts(active.id),
        supabase.from('sch_guardians').select('sch_students(*)').eq('school_id', active.id).eq('user_id', user.id),
      ]);
      // Set the school and its roles in one go: pages gate on the role, so a school without
      // its roles loaded would briefly look like a parent and get redirected.
      const me = rows.find(r => r.school_id === active.id);
      setMember(me ? { full_name: me.full_name, username: me.username, email: me.email } : null);
      setAssignments(must(mine) as RoleAssignment[]);
      setCohorts(cohortList);
      setKids(((must(guardianRows) as unknown as { sch_students: Student | null }[]).map(g => g.sch_students).filter(Boolean)) as Student[]);
      setSchools(list);
      if (active.id !== schoolId) setSchoolId(active.id);
    } finally {
      setLoading(false);
    }
  }, [user, schoolId, bootstrap]);

  useEffect(() => { refresh(); }, [refresh]);

  const views = useMemo(() => viewsFor(assignments), [assignments]);
  const effectiveView: ViewMode = views.includes(view) ? view : (views[0] ?? 'parent');

  const setView = useCallback((v: ViewMode) => { setViewState(v); writePref(VIEW_KEY, v); }, []);
  const switchSchool = useCallback((id: string) => { setSchoolId(id); writePref(SCHOOL_KEY, id); }, []);

  const school = schools.find(s => s.id === schoolId) ?? schools[0] ?? null;
  const isSuperAdmin = assignments.some(a => a.role === 'super_admin');
  const isLeader = isSuperAdmin || assignments.some(a => a.role === 'admin' && !a.cohort_id && !a.grade && !a.sport);

  return (
    <SchoolContext.Provider value={{
      loading, schools, school, member, assignments, cohorts, children: kids, views,
      view: effectiveView, setView, switchSchool, refresh, isSuperAdmin, isLeader,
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
