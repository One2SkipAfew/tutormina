import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  BookOpen, ClipboardCheck, FileText, FolderOpen, Megaphone, MessageCircle, School as SchoolIcon,
  Sparkles, Trophy, UserPlus, Users, Video, CalendarClock, Database, ChevronRight,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useSchool } from '../context/SchoolContext';
import { cohortsForView, formatDate, fullName, must, supabase, timeAgo } from '../lib/api';
import type { Assessment, Course, LiveClass, Resource } from '../lib/types';
import { Badge, Empty, Loading, useToast } from '../components/ui';

interface Tile { to: string; label: string; icon: LucideIcon; hint?: string }

function Tiles({ tiles }: { tiles: Tile[] }) {
  return (
    <div className="sch-tiles">
      {tiles.map(t => (
        <Link key={t.label} to={t.to} className="sch-tile">
          <t.icon size={30} />
          <span>{t.label}</span>
          {t.hint && <small>{t.hint}</small>}
        </Link>
      ))}
    </div>
  );
}

function useUnreadCount() {
  const { user } = useAuth();
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!user) return;
    supabase.from('sch_conversation_members').select('last_read_at, sch_conversations(last_message_at)').eq('user_id', user.id)
      .then(({ data }) => {
        const rows = (data ?? []) as unknown as { last_read_at: string | null; sch_conversations: { last_message_at: string } | null }[];
        setCount(rows.filter(r => r.sch_conversations && (!r.last_read_at || r.last_read_at < r.sch_conversations.last_message_at)).length);
      });
  }, [user]);
  return count;
}

function NoticeList({ notices }: { notices: Resource[] }) {
  if (!notices.length) return <p className="sch-muted">No notices yet.</p>;
  return (
    <ul className="sch-list">
      {notices.map(n => (
        <li key={n.id}>
          <Link to="/app/resources" className="sch-list-row">
            <Megaphone size={22} className="sch-accent" />
            <span className="sch-list-main"><strong>{n.title}</strong>{n.body && <small>{n.body.slice(0, 110)}{n.body.length > 110 ? '…' : ''}</small>}</span>
            <small className="sch-muted">{timeAgo(n.created_at)}</small>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export default function Home() {
  const { school, member, view, assignments, cohorts, children, isSuperAdmin, refresh } = useSchool();
  const toast = useToast();
  const unread = useUnreadCount();
  const [notices, setNotices] = useState<Resource[]>([]);
  const [upcoming, setUpcoming] = useState<(Assessment & { course: Course })[]>([]);
  const [live, setLive] = useState<LiveClass[]>([]);
  const [stats, setStats] = useState<{ learners: number; staff: number } | null>(null);
  const [loading, setLoading] = useState(true);
  const [seeding, setSeeding] = useState(false);

  const myCohorts = view === 'parent' ? [] : cohortsForView(view, assignments, cohorts);

  useEffect(() => {
    if (!school) return;
    let cancelled = false;
    (async () => {
      setLoading(true);
      const today = new Date().toISOString().slice(0, 10);
      const [n, a, l] = await Promise.all([
        supabase.from('sch_resources').select('*').eq('school_id', school.id).order('created_at', { ascending: false }).limit(5),
        supabase.from('sch_assessments').select('*, course:sch_courses!inner(*)').eq('course.school_id', school.id)
          .gte('due_date', today).order('due_date').limit(8),
        supabase.from('sch_live_classes').select('*').eq('school_id', school.id).neq('status', 'ended')
          .gte('starts_at', new Date(Date.now() - 3 * 3600_000).toISOString()).order('starts_at').limit(4),
      ]);
      if (cancelled) return;
      setNotices((n.data ?? []) as Resource[]);
      setUpcoming((a.data ?? []) as (Assessment & { course: Course })[]);
      setLive((l.data ?? []) as LiveClass[]);
      if (view === 'leader') {
        const [s, m] = await Promise.all([
          supabase.from('sch_students').select('id', { count: 'exact', head: true }).eq('school_id', school.id),
          supabase.from('sch_role_assignments').select('user_id').eq('school_id', school.id).neq('role', 'parent'),
        ]);
        if (!cancelled) setStats({ learners: s.count ?? 0, staff: new Set((m.data ?? []).map(r => r.user_id)).size });
      }
      setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [school, view]);

  const seedDemo = async () => {
    if (!school) return;
    setSeeding(true);
    try {
      must(await supabase.rpc('sch_seed_demo', { p_school: school.id }));
      await refresh();
      toast.success('Demo classes, teams, learners and marks have been added.');
    } catch (err) {
      toast.error(err);
    } finally {
      setSeeding(false);
    }
  };

  const firstName = (member?.full_name ?? '').split(' ')[0];
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const messagesHint = unread ? `${unread} new` : undefined;

  return (
    <div className="sch-page">
      <div className="sch-greeting">
        <h1>{greeting}{firstName ? `, ${firstName}` : ''}</h1>
        <p>{school?.name}{school?.motto ? ` · ${school.motto}` : ''}</p>
      </div>

      {view === 'leader' && (
        <>
          {isSuperAdmin && cohorts.length === 0 && (
            <div className="sch-callout">
              <Database size={28} />
              <div>
                <strong>Getting ready for a demo?</strong>
                <p>Load sample classes, sports teams, 24 learners, course plans and marks. You’ll also be linked as a parent so you can show the Parent view.</p>
              </div>
              <button className="sch-btn sch-btn-primary" onClick={seedDemo} disabled={seeding}>{seeding ? 'Loading…' : 'Load demo data'}</button>
            </div>
          )}
          {stats && (
            <div className="sch-stats">
              <div className="sch-stat"><strong>{stats.learners}</strong><span>Learners</span></div>
              <div className="sch-stat"><strong>{stats.staff}</strong><span>Staff</span></div>
              <div className="sch-stat"><strong>{cohorts.filter(c => c.kind === 'class').length}</strong><span>Classes</span></div>
              <div className="sch-stat"><strong>{cohorts.filter(c => c.kind === 'team').length}</strong><span>Teams</span></div>
            </div>
          )}
          <h2 className="sch-section-title">Quick access</h2>
          <Tiles tiles={[
            { to: '/app/people?add=1', label: 'Create account', icon: UserPlus, hint: 'Staff or parent login' },
            { to: '/app/cohorts', label: 'Classes & teams', icon: SchoolIcon },
            { to: '/app/resources?notice=1', label: 'Post a notice', icon: Megaphone },
            { to: '/app/reports', label: 'Report cards', icon: FileText },
            { to: '/app/inbox', label: 'Messages', icon: MessageCircle, hint: messagesHint },
            { to: '/app/insights', label: 'AI Insights', icon: Sparkles },
          ]} />
        </>
      )}

      {(view === 'teacher' || view === 'coach') && (
        <>
          <h2 className="sch-section-title">Quick access</h2>
          <Tiles tiles={[
            { to: '/app/courses', label: view === 'teacher' ? 'Capture marks' : 'Record results', icon: ClipboardCheck },
            { to: '/app/resources?add=1', label: 'Share a file', icon: FolderOpen },
            { to: '/app/inbox', label: 'Messages', icon: MessageCircle, hint: messagesHint },
            { to: '/app/live?add=1', label: 'Start a live class', icon: Video },
            ...(view === 'teacher' ? [{ to: '/app/reports', label: 'Report cards', icon: FileText }] : []),
            { to: '/app/insights', label: 'AI Insights', icon: Sparkles },
          ]} />
          <h2 className="sch-section-title">{view === 'teacher' ? 'My classes' : 'My teams'}</h2>
          {myCohorts.length === 0 ? (
            <Empty icon={view === 'teacher' ? <Users size={36} /> : <Trophy size={36} />}
              title={`No ${view === 'teacher' ? 'classes' : 'teams'} assigned yet`}
              text="Ask your school admin to assign you in People & Accounts." />
          ) : (
            <div className="sch-card-grid">
              {myCohorts.map(c => (
                <Link key={c.id} to={`/app/cohorts/${c.id}`} className="sch-card sch-cohort-card">
                  {c.kind === 'class' ? <BookOpen size={26} /> : <Trophy size={26} />}
                  <strong>{c.name}</strong>
                  <small>{c.kind === 'class' ? c.grade : `${c.sport} · ${c.age_group} · ${c.gender}`}</small>
                  <ChevronRight size={20} className="sch-card-chevron" />
                </Link>
              ))}
            </div>
          )}
        </>
      )}

      {view === 'parent' && (
        <>
          <h2 className="sch-section-title">My children</h2>
          {children.length === 0 ? (
            <Empty icon={<Users size={36} />} title="No children linked yet" text="The school office will link your child to your account. Pull down to refresh later." />
          ) : (
            <div className="sch-card-grid">
              {children.map(s => (
                <div key={s.id} className="sch-card sch-child-card">
                  <div className="sch-child-head">
                    <span className="sch-avatar sch-avatar-lg">{s.first_name[0]}</span>
                    <div><strong>{fullName(s)}</strong><small>{s.grade}</small></div>
                  </div>
                  <div className="sch-child-actions">
                    <Link to={`/app/children/${s.id}`} className="sch-btn sch-btn-primary"><ClipboardCheck size={20} /> Results</Link>
                    <Link to={`/app/children/${s.id}?tab=reports`} className="sch-btn sch-btn-ghost"><FileText size={20} /> Report cards</Link>
                    <Link to={`/app/inbox?new=1&student=${s.id}`} className="sch-btn sch-btn-ghost"><MessageCircle size={20} /> Message teacher</Link>
                  </div>
                </div>
              ))}
            </div>
          )}
          <Tiles tiles={[
            { to: '/app/inbox', label: 'Messages', icon: MessageCircle, hint: messagesHint },
            { to: '/app/resources', label: 'Notices & homework', icon: Megaphone },
            { to: '/app/live', label: 'Online classes', icon: Video },
          ]} />
        </>
      )}

      {loading ? <Loading /> : (
        <div className="sch-home-columns">
          <section className="sch-card">
            <h2 className="sch-card-title"><Megaphone size={22} /> Latest notices</h2>
            <NoticeList notices={notices} />
          </section>
          <section className="sch-card">
            <h2 className="sch-card-title"><CalendarClock size={22} /> Coming up</h2>
            {live.length === 0 && upcoming.length === 0 && <p className="sch-muted">Nothing scheduled.</p>}
            <ul className="sch-list">
              {live.map(l => (
                <li key={l.id}>
                  <Link to={`/app/live/${l.id}`} className="sch-list-row">
                    <Video size={22} className="sch-accent" />
                    <span className="sch-list-main"><strong>{l.title}</strong><small>{formatDate(l.starts_at, true)}</small></span>
                    {l.status === 'live' ? <Badge tone="low">Live now</Badge> : <Badge>Live class</Badge>}
                  </Link>
                </li>
              ))}
              {upcoming.map(a => (
                <li key={a.id} className="sch-list-row">
                  <ClipboardCheck size={22} className="sch-accent" />
                  <span className="sch-list-main"><strong>{a.title}</strong><small>{a.course.subject} · {cohorts.find(c => c.id === a.course.cohort_id)?.name}</small></span>
                  <small>{formatDate(a.due_date)}</small>
                </li>
              ))}
            </ul>
          </section>
        </div>
      )}
    </div>
  );
}
