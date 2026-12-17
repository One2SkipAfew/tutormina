import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle, Award, Bell, BookOpen, Calendar, CheckCircle2, ChevronRight,
  Clock, FolderOpen, MessageCircle, School as SchoolIcon, Settings, Sparkles,
  Target, Trophy, User, UserPlus, Users,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useSchool } from '../context/SchoolContext';
import {
  checkLandmarkReminders, cohortsForView, formatDate, must, supabase, viewDisplayLabel,
} from '../lib/api';
import type { Landmark, LandmarkAssignment, Resource } from '../lib/types';
import { Badge, Empty } from '../components/ui';

interface TileItem {
  to: string;
  label: string;
  icon: LucideIcon;
  hint?: string;
}

function Tiles({ tiles }: { tiles: TileItem[] }) {
  return (
    <div className="sch-tiles">
      {tiles.map(t => (
        <Link key={t.to + t.label} to={t.to} className="sch-tile">
          <t.icon size={28} />
          <span>{t.label}</span>
          {t.hint && <small>{t.hint}</small>}
        </Link>
      ))}
    </div>
  );
}

export default function Home() {
  const { user } = useAuth();
  const {
    school, member, view, cohorts, assignments, children, isClassRep,
    isTeacher,
  } = useSchool();

  const myCohorts = useMemo(
    () => (view === 'leader' ? cohorts : cohortsForView(view, assignments, cohorts, user?.id)),
    [view, cohorts, assignments, user?.id],
  );

  const [studentCount, setStudentCount] = useState(0);
  const [staffCount, setStaffCount] = useState(0);
  const [landmarks, setLandmarks] = useState<Landmark[]>([]);
  const [landmarkAsgs, setLandmarkAsgs] = useState<LandmarkAssignment[]>([]);
  const [resources, setResources] = useState<Resource[]>([]);
  const [reminders, setReminders] = useState<{ id: string; title: string; body: string | null }[]>([]);

  useEffect(() => {
    if (!school || !user) return;
    let active = true;

    const loadDashboard = async () => {
      if (view === 'teacher' || view === 'coach') {
        await checkLandmarkReminders(school.id);
      }

      const cohortIds = myCohorts.map(c => c.id);
      const [lmRes, resRes, notifRes] = await Promise.all([
        supabase.from('sch_landmarks').select('*').eq('school_id', school.id).order('due_date', { ascending: true }),
        supabase.from('sch_resources').select('*').eq('school_id', school.id).order('created_at', { ascending: false }).limit(20),
        supabase
          .from('notifications')
          .select('id, title, body')
          .eq('user_id', user.id)
          .eq('is_read', false)
          .order('created_at', { ascending: false })
          .limit(6),
      ]);

      if (!active) return;

      const allLandmarks = (lmRes.data ?? []) as Landmark[];
      const relevantLandmarks = view === 'teacher' || view === 'coach'
        ? allLandmarks.filter(l => l.teacher_id === user.id || cohortIds.includes(l.cohort_id))
        : allLandmarks;
      setLandmarks(relevantLandmarks);

      if (relevantLandmarks.length > 0) {
        const { data: asgs } = await supabase
          .from('sch_landmark_assignments')
          .select('*')
          .in('landmark_id', relevantLandmarks.map(l => l.id));
        if (active) setLandmarkAsgs((asgs ?? []) as LandmarkAssignment[]);
      } else {
        setLandmarkAsgs([]);
      }

      setResources((resRes.data ?? []) as Resource[]);
      setReminders(((notifRes.data ?? []) as { id: string; title: string; body: string | null }[]));

      if (view === 'leader') {
        const [{ count: sCount }, rolesRes] = await Promise.all([
          supabase.from('sch_students').select('id', { count: 'exact', head: true }).eq('school_id', school.id),
          supabase.from('sch_role_assignments').select('user_id, role').eq('school_id', school.id),
        ]);
        if (active) {
          setStudentCount(sCount ?? 0);
          const staffIds = new Set(
            ((must(rolesRes) ?? []) as { user_id: string; role: string }[])
              .filter(r => ['super_admin', 'admin', 'teacher', 'coach'].includes(r.role))
              .map(r => r.user_id),
          );
          setStaffCount(staffIds.size);
        }
      } else if (view === 'teacher' || view === 'coach') {
        if (cohortIds.length > 0) {
          const { data: cs } = await supabase
            .from('sch_cohort_students')
            .select('student_id')
            .in('cohort_id', cohortIds);
          if (active) setStudentCount(new Set((cs ?? []).map(r => r.student_id)).size);
        } else {
          setStudentCount(0);
        }
      }
    };

    loadDashboard();
    return () => { active = false; };
  }, [school, user, view, myCohorts]);

  if (!school) return null;

  const todayIso = new Date().toISOString().slice(0, 10);
  const in14DaysIso = new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10);

  const upcomingDeadlines = landmarks.filter(
    l => l.due_date && l.due_date >= todayIso && l.due_date <= in14DaysIso,
  );
  const weeklyGoals = landmarks.filter(l => l.horizon === 'week');
  const outstandingLandmarks = landmarks.filter(l => {
    if (!l.due_date || l.due_date >= todayIso) return false;
    const asgs = landmarkAsgs.filter(a => a.landmark_id === l.id);
    return asgs.length === 0 || asgs.some(a => a.status !== 'completed');
  });

  const firstName = (member?.first_name || member?.full_name || '').split(/\s+/)[0] || 'there';
  const titleLabel = viewDisplayLabel(view, member?.member_title);

  return (
    <div className="sch-page">
      <div className="sch-page-head">
        <div>
          <h1 style={{ margin: 0 }}>Welcome, {firstName}</h1>
          <p className="sch-muted" style={{ margin: '.25rem 0 0' }}>
            {school.name} · <strong>{titleLabel}</strong>
            {isClassRep ? ' · Class Representative' : ''}
          </p>
        </div>
      </div>

      {/* Active Notifications / Automated Reminders Banner */}
      {reminders.length > 0 && (
        <section className="sch-card" style={{ borderLeft: '4px solid var(--sch-accent)', marginBottom: '1rem' }}>
          <h2 className="sch-card-title" style={{ marginBottom: '.4rem' }}>
            <Bell size={20} /> Active Reminders &amp; Notifications ({reminders.length})
          </h2>
          <ul className="sch-list">
            {reminders.map(n => (
              <li key={n.id} className="sch-list-row">
                <span className="sch-list-main">
                  <strong>{n.title}</strong>
                  {n.body && <small>{n.body}</small>}
                </span>
                <Link to="/app/learning-zone" className="sch-btn sch-btn-ghost sch-btn-sm">View</Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* ==================== LEADER (SUPER ADMIN & ADMIN) ==================== */}
      {view === 'leader' && (
        <>
          <div className="sch-stats">
            <div className="sch-stat"><strong>{studentCount}</strong><span>Students</span></div>
            <div className="sch-stat"><strong>{staffCount}</strong><span>Staff &amp; Admins</span></div>
            <div className="sch-stat"><strong>{cohorts.filter(c => c.kind === 'class').length}</strong><span>Classes</span></div>
            <div className="sch-stat"><strong>{cohorts.filter(c => c.kind === 'team').length}</strong><span>Extra-Murals</span></div>
          </div>

          <h2 className="sch-section-title">Quick Access</h2>
          <Tiles tiles={[
            { to: '/app/people?add=1', label: 'User & Role Management', icon: UserPlus, hint: 'Admins, teachers, coaches' },
            { to: '/app/cohorts', label: 'Classes & Extra-Murals', icon: SchoolIcon, hint: 'Assign teachers & schedules' },
            { to: '/app/learning-zone', label: 'Learning Zone', icon: Target, hint: 'School syllabus landmarks' },
            { to: '/app/resources', label: 'Resources', icon: FolderOpen, hint: 'Shared class materials' },
            { to: '/app/inbox', label: 'Messages', icon: MessageCircle },
            { to: '/app/settings', label: 'School Settings', icon: Settings, hint: 'Identity & organogram' },
          ]} />
        </>
      )}

      {/* ==================== TEACHER & COACH ==================== */}
      {(view === 'teacher' || view === 'coach') && (
        <>
          {/* Tailored Schools Dashboard Tiles */}
          <div className="sch-stats">
            <div className="sch-stat">
              <strong>{studentCount}</strong>
              <span><Users size={15} /> Number of Students</span>
            </div>
            <div className="sch-stat">
              <strong>{upcomingDeadlines.length}</strong>
              <span><Clock size={15} /> Upcoming Deadlines</span>
            </div>
            <div className="sch-stat">
              <strong>{weeklyGoals.length}</strong>
              <span><Target size={15} /> Weekly Goals</span>
            </div>
            <div className="sch-stat">
              <strong>{outstandingLandmarks.length + reminders.length}</strong>
              <span><AlertCircle size={15} /> Outstanding Items</span>
            </div>
          </div>

          <h2 className="sch-section-title">Workspace</h2>
          <Tiles tiles={[
            { to: '/app/learning-zone', label: 'Learning Zone', icon: Target, hint: 'Syllabus, landmarks & results' },
            ...(isTeacher ? [{ to: '/app/teachers-room', label: view === 'coach' ? 'Coach’s Room' : 'Teacher’s Room', icon: Sparkles, hint: 'Stage docs, Excel, OCR & AI' }] : []),
            { to: '/app/resources', label: 'Resources', icon: FolderOpen, hint: 'Study materials & past papers' },
            { to: '/app/cohorts', label: view === 'coach' ? 'My Extra-Murals' : 'My Classes & Class List', icon: Users, hint: 'Enroll students & Class Reps' },
            { to: '/app/inbox', label: 'Messages', icon: MessageCircle, hint: 'Chat with Class Reps' },
            { to: '/app/profile', label: 'My Profile', icon: User },
          ]} />

          <div className="sch-home-columns" style={{ marginTop: '1.25rem' }}>
            <section className="sch-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '.5rem' }}>
                <h2 className="sch-card-title" style={{ margin: 0 }}>
                  {view === 'coach' ? 'My Extra-Murals' : 'My Classes'} ({myCohorts.length})
                </h2>
                <Link to="/app/cohorts" className="sch-btn sch-btn-ghost sch-btn-sm">View all</Link>
              </div>
              {myCohorts.length === 0 ? (
                <Empty
                  icon={view === 'coach' ? <Trophy size={32} /> : <BookOpen size={32} />}
                  title={`No ${view === 'coach' ? 'extra-murals' : 'classes'} assigned yet`}
                  text="Your school administrator will assign your classes here."
                />
              ) : (
                <ul className="sch-list">
                  {myCohorts.map(c => (
                    <li key={c.id}>
                      <Link to={`/app/cohorts/${c.id}`} className="sch-list-row">
                        <span className="sch-list-main">
                          <strong>{c.name}</strong>
                          <small>{[c.grade, c.subject || c.sport].filter(Boolean).join(' · ')}</small>
                        </span>
                        <span className="sch-muted" style={{ fontSize: '.85rem' }}>Class list &amp; Reps</span>
                        <ChevronRight size={18} />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="sch-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '.5rem' }}>
                <h2 className="sch-card-title" style={{ margin: 0 }}><Calendar size={20} /> Upcoming &amp; Weekly Syllabus</h2>
                <Link to="/app/learning-zone" className="sch-btn sch-btn-ghost sch-btn-sm">Manage</Link>
              </div>
              {landmarks.length === 0 ? (
                <p className="sch-muted">No syllabus landmarks scheduled yet. Set up weekly, term, or annual landmarks in the Learning Zone.</p>
              ) : (
                <ul className="sch-list">
                  {landmarks.slice(0, 6).map(lm => (
                    <li key={lm.id} className="sch-list-row">
                      <span className="sch-list-main">
                        <strong>{lm.title}</strong>
                        <small>{lm.subject} · {lm.due_date ? `Due ${formatDate(lm.due_date)}` : lm.horizon}</small>
                      </span>
                      <Badge>{lm.horizon}</Badge>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </>
      )}

      {/* ==================== STUDENT & PARENT (UNIFIED VIEW) ==================== */}
      {view === 'parent' && (
        <>
          <div className="sch-stats">
            <div className="sch-stat">
              <strong>{upcomingDeadlines.length}</strong>
              <span><Clock size={15} /> Coming Up</span>
            </div>
            <div className="sch-stat">
              <strong>{weeklyGoals.length}</strong>
              <span><Target size={15} /> Weekly Goals</span>
            </div>
            <div className="sch-stat">
              <strong>{landmarkAsgs.filter(a => a.released).length}</strong>
              <span><CheckCircle2 size={15} /> Released Results</span>
            </div>
            <div className="sch-stat">
              <strong>{resources.length}</strong>
              <span><FolderOpen size={15} /> Class Resources</span>
            </div>
          </div>

          {children.length > 0 && (
            <section className="sch-card" style={{ marginBottom: '1rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '.5rem' }}>
                <div>
                  <strong>
                    {member?.member_title === 'student' ? 'Enrolled Student:' : 'Linked Learner(s):'}{' '}
                    {children.map(c => `${c.first_name} ${c.last_name}${c.grade ? ` (${c.grade})` : ''}`).join(', ')}
                  </strong>
                </div>
                {isClassRep && <Badge tone="role"><Award size={14} /> Class Representative</Badge>}
              </div>
            </section>
          )}

          <Tiles tiles={[
            { to: '/app/learning-zone', label: 'Learning Zone', icon: Target, hint: 'Syllabus & my results' },
            { to: '/app/resources', label: 'Resources', icon: FolderOpen, hint: 'Class notes & past papers' },
            { to: '/app/inbox', label: 'Messages', icon: MessageCircle, hint: isClassRep ? 'Message teacher / coach' : 'Class Rep messaging' },
            { to: '/app/profile', label: 'My Profile', icon: User, hint: `Title: ${titleLabel}` },
          ]} />

          <div className="sch-home-columns" style={{ marginTop: '1.25rem' }}>
            <section className="sch-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '.5rem' }}>
                <h2 className="sch-card-title" style={{ margin: 0 }}><Target size={20} /> Upcoming Syllabus Landmarks</h2>
                <Link to="/app/learning-zone" className="sch-btn sch-btn-ghost sch-btn-sm">Open Learning Zone</Link>
              </div>
              {landmarks.length === 0 ? (
                <p className="sch-muted">No syllabus items posted for your class yet.</p>
              ) : (
                <ul className="sch-list">
                  {landmarks.slice(0, 5).map(lm => {
                    const rel = landmarkAsgs.find(a => a.landmark_id === lm.id && a.released);
                    return (
                      <li key={lm.id} className="sch-list-row">
                        <span className="sch-list-main">
                          <strong>{lm.title}</strong>
                          <small>{lm.subject}{lm.due_date ? ` · Due ${formatDate(lm.due_date)}` : ''}</small>
                        </span>
                        {rel ? <Badge tone="role">Result Ready</Badge> : <Badge>{lm.horizon}</Badge>}
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            <section className="sch-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '.5rem' }}>
                <h2 className="sch-card-title" style={{ margin: 0 }}><FolderOpen size={20} /> Latest Shared Resources</h2>
                <Link to="/app/resources" className="sch-btn sch-btn-ghost sch-btn-sm">View all</Link>
              </div>
              {resources.length === 0 ? (
                <p className="sch-muted">No study materials shared with your class yet.</p>
              ) : (
                <ul className="sch-list">
                  {resources.slice(0, 5).map(r => (
                    <li key={r.id} className="sch-list-row">
                      <span className="sch-list-main">
                        <strong>{r.title}</strong>
                        <small>{r.category.replace('_', ' ')}</small>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  );
}
