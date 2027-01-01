import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle, Award, BookOpen, Bell, Calendar, CheckCircle2, ChevronRight,
  Clock, FolderOpen, GraduationCap, MessageCircle, Plus, School as SchoolIcon, Settings,
  Sparkles, Target, Trophy, User, UserPlus, Users,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useSchool } from '../context/SchoolContext';
import {
  checkLandmarkReminders, cohortsForView, formatDate, must, supabase, viewDisplayLabel,
} from '../lib/api';
import type { Cohort, Landmark, LandmarkAssignment, Resource } from '../lib/types';
import { Badge, Empty } from '../components/ui';

interface TileItem {
  to: string;
  label: string;
  icon: LucideIcon;
  hint?: string;
}

interface Reminder { id: string; title: string; body: string | null }

function greeting(): string {
  const h = new Date().getHours();
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}

/** Stat card with a coloured top rule, as used on the admin and learner dashboards. */
function DashStat({ label, value, sub, icon: Icon, tone = 'navy' }: {
  label: string; value: string | number; sub?: string; icon: LucideIcon; tone?: 'navy' | 'amber' | 'green';
}) {
  return (
    <div className={`sch-dash-stat tone-${tone}`}>
      <div className="sch-dash-stat-head">
        <span>{label}</span>
        <Icon size={18} />
      </div>
      <strong>{value}</strong>
      {sub && <small>{sub}</small>}
    </div>
  );
}

function QuickRow({ to, label, hint, icon: Icon, tone = 'navy' }: TileItem & { tone?: 'navy' | 'amber' | 'green' }) {
  return (
    <Link to={to} className={`sch-dash-quick tone-${tone}`}>
      <span className="sch-dash-quick-icon"><Icon size={20} /></span>
      <span className="sch-dash-quick-text">
        <strong>{label}</strong>
        {hint && <small>{hint}</small>}
      </span>
    </Link>
  );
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
    school, member, view, cohorts, assignments, children, isClassRep, isTeacher,
  } = useSchool();

  const myCohorts = useMemo(
    () => (view === 'leader' ? cohorts : cohortsForView(view, assignments, cohorts, user?.id)),
    [view, cohorts, assignments, user?.id],
  );

  const [studentCount, setStudentCount] = useState(0);
  const [staffCount, setStaffCount] = useState(0);
  const [roleCounts, setRoleCounts] = useState({ super: 0, admin: 0, staff: 0 });
  const [memberNames, setMemberNames] = useState<Record<string, string>>({});
  const [learnersByCohort, setLearnersByCohort] = useState<Record<string, number>>({});
  const [landmarks, setLandmarks] = useState<Landmark[]>([]);
  const [landmarkAsgs, setLandmarkAsgs] = useState<LandmarkAssignment[]>([]);
  const [resources, setResources] = useState<Resource[]>([]);
  const [reminders, setReminders] = useState<Reminder[]>([]);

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
      setReminders((notifRes.data ?? []) as Reminder[]);

      if (view === 'leader') {
        const [{ count: sCount }, rolesRes, membersRes, cohortStudentsRes] = await Promise.all([
          supabase.from('sch_students').select('id', { count: 'exact', head: true }).eq('school_id', school.id),
          supabase.from('sch_role_assignments').select('user_id, role').eq('school_id', school.id),
          supabase.from('sch_members').select('user_id, full_name').eq('school_id', school.id),
          cohorts.length > 0
            ? supabase.from('sch_cohort_students').select('cohort_id').in('cohort_id', cohorts.map(c => c.id))
            : Promise.resolve({ data: [] as { cohort_id: string }[] }),
        ]);
        if (active) {
          setStudentCount(sCount ?? 0);
          const roles = (must(rolesRes) ?? []) as { user_id: string; role: string }[];
          const staffRoles = roles.filter(r => ['super_admin', 'admin', 'teacher', 'coach'].includes(r.role));
          setStaffCount(new Set(staffRoles.map(r => r.user_id)).size);
          setRoleCounts({
            super: new Set(roles.filter(r => r.role === 'super_admin').map(r => r.user_id)).size,
            admin: new Set(roles.filter(r => r.role === 'admin').map(r => r.user_id)).size,
            staff: new Set(roles.filter(r => ['teacher', 'coach'].includes(r.role)).map(r => r.user_id)).size,
          });
          const names: Record<string, string> = {};
          for (const m of (must(membersRes) ?? []) as { user_id: string; full_name: string }[]) names[m.user_id] = m.full_name;
          setMemberNames(names);
          const counts: Record<string, number> = {};
          for (const row of (cohortStudentsRes.data ?? []) as { cohort_id: string }[]) {
            counts[row.cohort_id] = (counts[row.cohort_id] ?? 0) + 1;
          }
          setLearnersByCohort(counts);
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
  }, [school, user, view, myCohorts, cohorts]);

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
  const classCount = cohorts.filter(c => c.kind === 'class').length;
  const teamCount = cohorts.filter(c => c.kind === 'team').length;

  // Learner view: released results as percentages.
  const releasedResults = landmarkAsgs.filter(a => a.released && a.result_score != null && a.max_score);
  const termAverage = releasedResults.length
    ? Math.round(releasedResults.reduce((sum, a) => sum + ((a.result_score ?? 0) / (a.max_score ?? 1)) * 100, 0) / releasedResults.length)
    : null;
  const landmarkTitle = (id: string) => landmarks.find(l => l.id === id)?.title ?? 'Assessment';
  const pendingCoursework = landmarks.filter(l => {
    if (!l.due_date || l.due_date < todayIso) return false;
    return !landmarkAsgs.some(a => a.landmark_id === l.id && a.status === 'completed');
  });
  const completedCount = landmarkAsgs.filter(a => a.status === 'completed').length;

  return (
    <div className="sch-page">
      {/* Active Notifications / Automated Reminders Banner */}
      {reminders.length > 0 && view !== 'leader' && (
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
          <div className="sch-dash-head">
            <div>
              <p className="sch-dash-eyebrow">{school.name} · School administration hub</p>
              <h1>Welcome back, {firstName}</h1>
              <p className="sch-muted" style={{ margin: '.25rem 0 0' }}>{titleLabel}</p>
            </div>
            <div className="sch-dash-actions">
              <Link to="/app/people?add=1" className="sch-btn sch-btn-ghost"><UserPlus size={18} /> Invite Staff or Learners</Link>
              <Link to="/app/cohorts" className="sch-btn sch-btn-primary"><Plus size={18} /> Add Grade or Class</Link>
            </div>
          </div>

          <div className="sch-dash-stats">
            <DashStat label="Enrolled Students" value={studentCount} sub={`Across ${classCount} class${classCount === 1 ? '' : 'es'}`} icon={GraduationCap} tone="navy" />
            <DashStat label="Staff & Admins" value={staffCount} sub={`${roleCounts.super} Super Admin · ${roleCounts.admin} Admin · ${roleCounts.staff} teaching staff`} icon={Users} tone="amber" />
            <DashStat label="Active Classes" value={classCount} sub={classCount === 0 ? 'No grades set up yet' : 'Classes in this rollout'} icon={SchoolIcon} tone="navy" />
            <DashStat label="Extra-Murals" value={teamCount} sub={teamCount === 0 ? 'None yet' : 'Sport & activity teams'} icon={Trophy} tone="amber" />
          </div>

          <div className="sch-dash-grid">
            <div className="sch-dash-main">
              <section className="sch-card sch-dash-card">
                <div className="sch-dash-card-head">
                  <h2 className="sch-card-title" style={{ margin: 0 }}><Bell size={20} /> Active Reminders &amp; Approvals ({reminders.length})</h2>
                  {school.approval_status === 'approved' && <span className="sch-dash-pill">Verified School</span>}
                </div>
                {reminders.length === 0 && (
                  <p className="sch-muted" style={{ margin: 0 }}>You are all caught up. New approvals and reminders appear here.</p>
                )}
                <ul className="sch-dash-alerts">
                  {reminders.map(n => (
                    <li key={n.id}>
                      <CheckCircle2 size={18} />
                      <span><strong>{n.title}</strong>{n.body && <small>{n.body}</small>}</span>
                      <Link to="/app/learning-zone" className="sch-btn sch-btn-ghost sch-btn-sm">View</Link>
                    </li>
                  ))}
                  {classCount === 0 && (
                    <li>
                      <Plus size={18} />
                      <span><strong>Set up your first grade</strong><small>Create classes, then assign a teacher and add learners.</small></span>
                      <Link to="/app/cohorts" className="sch-btn sch-btn-ghost sch-btn-sm">Manage</Link>
                    </li>
                  )}
                </ul>
              </section>

              <section className="sch-card sch-dash-card">
                <div className="sch-dash-card-head">
                  <h2 className="sch-card-title" style={{ margin: 0 }}><BookOpen size={20} /> Active Classes &amp; Extra-Murals</h2>
                  <Link to="/app/cohorts" className="sch-dash-link">View all</Link>
                </div>
                {cohorts.length === 0 ? (
                  <Empty
                    icon={<BookOpen size={32} />}
                    title="No classes yet"
                    text="Add a grade or class to start assigning teachers and learners."
                  />
                ) : (
                  <div className="sch-dash-table-wrap">
                    <table className="sch-dash-table">
                      <thead>
                        <tr><th>Group</th><th>Lead Staff</th><th>Learners</th><th>Status</th></tr>
                      </thead>
                      <tbody>
                        {cohorts.slice(0, 8).map((c: Cohort) => (
                          <tr key={c.id}>
                            <td>
                              <Link to={`/app/cohorts/${c.id}`}><strong>{c.name}</strong></Link>
                              <small>{[c.grade, c.subject || c.sport].filter(Boolean).join(' · ') || (c.kind === 'team' ? 'Extra-mural' : 'Class')}</small>
                            </td>
                            <td>{c.teacher_id ? (memberNames[c.teacher_id] ?? 'Assigned') : <span className="sch-muted">Unassigned</span>}</td>
                            <td>{learnersByCohort[c.id] ?? 0}</td>
                            <td>
                              {c.teacher_id
                                ? <span className="sch-dash-status ok">Active</span>
                                : <span className="sch-dash-status warn">Needs teacher</span>}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </div>

            <aside className="sch-dash-side">
              <section className="sch-card sch-dash-card">
                <h2 className="sch-card-title" style={{ margin: '0 0 .75rem' }}>Quick Access</h2>
                <div className="sch-dash-quick-list">
                  <QuickRow to="/app/people?add=1" label="User & Role Management" hint="Admins, teachers, coaches & learners" icon={UserPlus} tone="navy" />
                  <QuickRow to="/app/learning-zone" label="Learning Zone" hint="School syllabus landmarks & terms" icon={Target} tone="amber" />
                  <QuickRow to="/app/resources" label="Resources Library" hint="Shared class materials & packs" icon={FolderOpen} tone="navy" />
                  <QuickRow to="/app/inbox" label="Messages" hint="Staff, parents & class reps" icon={MessageCircle} tone="green" />
                  <QuickRow to="/app/settings" label="School Settings" hint="Identity, organogram & brand" icon={Settings} tone="amber" />
                </div>
              </section>
            </aside>
          </div>
        </>
      )}

      {/* ==================== TEACHER & COACH ==================== */}
      {(view === 'teacher' || view === 'coach') && (
        <>
          <div className="sch-dash-head">
            <div>
              <h1>{greeting()}, {firstName}</h1>
              <p className="sch-muted" style={{ margin: '.25rem 0 0' }}>{school.name} · <strong>{titleLabel}</strong>{isClassRep ? ' · Class Representative' : ''}</p>
            </div>
          </div>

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

      {/* ==================== STUDENT & PARENT ==================== */}
      {view === 'parent' && (
        <>
          <div className="sch-dash-head">
            <div>
              <h1>{greeting()}, {firstName}</h1>
              <p className="sch-muted" style={{ margin: '.25rem 0 0' }}>
                {children.length > 0
                  ? <>{children.map(c => `${c.first_name} ${c.last_name}`).join(', ')}{children[0]?.grade ? ` · ${children[0].grade}` : ''} — </>
                  : null}
                your study materials, coursework and released results.
              </p>
              {children.length > 0 && (
                <p className="sch-muted" style={{ margin: '.25rem 0 0', fontSize: '.9rem' }}>
                  {member?.member_title === 'student' ? 'Student' : 'Linked learner'}{isClassRep ? ' · Class Representative' : ''}
                </p>
              )}
            </div>
            <div className="sch-dash-actions">
              <Link to="/app/resources" className="sch-btn sch-btn-primary"><FolderOpen size={18} /> Open Class Resources</Link>
            </div>
          </div>

          <div className="sch-dash-stats three">
            <DashStat
              label="Term Average"
              value={termAverage != null ? `${termAverage}%` : '—'}
              sub={`${releasedResults.length} released assessment${releasedResults.length === 1 ? '' : 's'}`}
              icon={Award}
              tone="navy"
            />
            <DashStat
              label="Coursework Due"
              value={pendingCoursework.length}
              sub={pendingCoursework[0]?.due_date ? `Next due ${formatDate(pendingCoursework[0].due_date)}` : 'Nothing due soon'}
              icon={Calendar}
              tone="amber"
            />
            <DashStat
              label="Syllabus Progress"
              value={`${completedCount} / ${landmarks.length || 0}`}
              sub="Landmarks completed"
              icon={BookOpen}
              tone="navy"
            />
          </div>

          <div className="sch-dash-grid learner">
            <section className="sch-card sch-dash-card">
              <div className="sch-dash-card-head">
                <h2 className="sch-card-title" style={{ margin: 0 }}><FolderOpen size={20} /> Latest Class Materials &amp; Coursework</h2>
                <Link to="/app/resources" className="sch-dash-link">View all</Link>
              </div>
              {resources.length === 0 && landmarks.length === 0 ? (
                <p className="sch-muted" style={{ margin: 0 }}>No materials or coursework have been shared with your class yet.</p>
              ) : (
                <ul className="sch-dash-materials">
                  {resources.slice(0, 4).map(r => (
                    <li key={r.id}>
                      <span className="sch-dash-quick-icon"><FolderOpen size={18} /></span>
                      <span className="sch-list-main">
                        <strong>{r.title}</strong>
                        <small>{r.category.replace('_', ' ')}</small>
                      </span>
                      <Link to="/app/resources" className="sch-btn sch-btn-ghost sch-btn-sm">Open</Link>
                    </li>
                  ))}
                  {landmarks.slice(0, 2).map(lm => (
                    <li key={lm.id}>
                      <span className="sch-dash-quick-icon amber"><Target size={18} /></span>
                      <span className="sch-list-main">
                        <strong>{lm.title}</strong>
                        <small>{lm.subject}{lm.due_date ? ` · Due ${formatDate(lm.due_date)}` : ''}</small>
                      </span>
                      <Link to="/app/learning-zone" className="sch-btn sch-btn-ghost sch-btn-sm">View</Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="sch-card sch-dash-card">
              <div className="sch-dash-card-head">
                <h2 className="sch-card-title" style={{ margin: 0 }}><CheckCircle2 size={20} /> Released Grades</h2>
                {termAverage != null && <span className="sch-dash-pill">Term 1</span>}
              </div>
              {releasedResults.length === 0 ? (
                <p className="sch-muted" style={{ margin: 0 }}>No results have been released yet. They appear here once your teacher publishes them.</p>
              ) : (
                <ul className="sch-dash-grades">
                  {releasedResults.slice(0, 5).map(a => {
                    const pct = Math.round(((a.result_score ?? 0) / (a.max_score ?? 1)) * 100);
                    return (
                      <li key={a.id}>
                        <span className="sch-list-main">
                          <strong>{landmarkTitle(a.landmark_id)}</strong>
                          <small>{a.result_score} / {a.max_score}</small>
                        </span>
                        <span className={`sch-dash-grade ${pct >= 80 ? 'great' : pct >= 60 ? 'ok' : 'warn'}`}>{pct}%</span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </div>

          <h2 className="sch-section-title" style={{ marginTop: '1.25rem' }}>Quick Access</h2>
          <Tiles tiles={[
            { to: '/app/learning-zone', label: 'Syllabus Landmarks', icon: Target, hint: 'Syllabus & my results' },
            { to: '/app/resources', label: 'Class Resources', icon: FolderOpen, hint: 'Class notes & past papers' },
            { to: '/app/inbox', label: 'Class Messages', icon: MessageCircle, hint: isClassRep ? 'Message teacher / coach' : 'Class Rep messaging' },
            { to: '/app/profile', label: 'My Profile', icon: User, hint: `Title: ${titleLabel}` },
          ]} />
        </>
      )}
    </div>
  );
}
