import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Baby, CalendarClock, ClipboardCheck, FileText, MessageCircle, Printer } from 'lucide-react';
import { useSchool } from '../context/SchoolContext';
import { formatDate, fullName, must, supabase } from '../lib/api';
import { ASSESSMENT_KIND_LABELS, REPORT_PERIODS, achievementLevel, percent, periodByKey } from '../lib/grades';
import type { Assessment, Cohort, Course, ReportCard, Result } from '../lib/types';
import { Badge, Empty, Loading, PageHeader } from '../components/ui';

type LandmarkMark = {
  id: string;
  title: string;
  subject: string | null;
  due_date: string | null;
  result_score: number | null;
  max_score: number | null;
  result_text: string | null;
};

export default function Children() {
  const { children } = useSchool();
  return (
    <div className="sch-page">
      <PageHeader icon={<Baby size={28} />} title="My Children" subtitle="Tap a child to see their marks, report cards and upcoming tests." />
      {children.length === 0 ? <Empty title="No children linked yet" text="Please ask the school office to link your child to your account." /> : (
        <div className="sch-card-grid">
          {children.map(s => (
            <Link key={s.id} to={`/app/children/${s.id}`} className="sch-card sch-child-card">
              <div className="sch-child-head">
                <span className="sch-avatar sch-avatar-lg">{s.first_name[0]}</span>
                <div><strong>{fullName(s)}</strong><small>{s.grade}</small></div>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

export function ChildDetail() {
  const { id } = useParams();
  const [params, setParams] = useSearchParams();
  const { children, cohorts } = useSchool();
  const child = children.find(c => c.id === id);
  const tab = (params.get('tab') as 'results' | 'upcoming' | 'reports') || 'results';
  const [loading, setLoading] = useState(true);
  const [myCohorts, setMyCohorts] = useState<Cohort[]>([]);
  const [courses, setCourses] = useState<Course[]>([]);
  const [assessments, setAssessments] = useState<Assessment[]>([]);
  const [results, setResults] = useState<Result[]>([]);
  const [reports, setReports] = useState<ReportCard[]>([]);
  const [landmarkMarks, setLandmarkMarks] = useState<LandmarkMark[]>([]);

  useEffect(() => {
    if (!child) return;
    (async () => {
      const links = must(await supabase.from('sch_cohort_students').select('cohort_id').eq('student_id', child.id)) as { cohort_id: string }[];
      const ids = links.map(l => l.cohort_id);
      setMyCohorts(cohorts.filter(c => ids.includes(c.id)));
      const cs = ids.length ? must(await supabase.from('sch_courses').select('*').in('cohort_id', ids).order('subject')) as Course[] : [];
      const [a, r, rc] = await Promise.all([
        cs.length ? supabase.from('sch_assessments').select('*').in('course_id', cs.map(c => c.id)).order('due_date', { ascending: false }) : Promise.resolve({ data: [] }),
        supabase.from('sch_results').select('*').eq('student_id', child.id),
        supabase.from('sch_report_cards').select('*').eq('student_id', child.id).eq('published', true).order('published_at', { ascending: false }),
      ]);
      setCourses(cs);
      setAssessments((a.data ?? []) as Assessment[]);
      setResults((r.data ?? []) as Result[]);
      setReports((rc.data ?? []) as ReportCard[]);
      // Learning Zone (syllabus landmark) marks the teacher has released for this child
      const lm = await supabase
        .from('sch_landmark_assignments')
        .select('id, result_score, max_score, result_text, sch_landmarks(title, subject, due_date)')
        .eq('student_id', child.id)
        .eq('released', true);
      setLandmarkMarks(((lm.data ?? []) as unknown as {
        id: string; result_score: number | null; max_score: number | null; result_text: string | null;
        sch_landmarks: { title: string; subject: string | null; due_date: string | null } | null;
      }[]).map(row => ({
        id: row.id,
        title: row.sch_landmarks?.title ?? 'Syllabus landmark',
        subject: row.sch_landmarks?.subject ?? null,
        due_date: row.sch_landmarks?.due_date ?? null,
        result_score: row.result_score,
        max_score: row.max_score,
        result_text: row.result_text,
      })));
      setLoading(false);
    })();
  }, [child, cohorts]);

  if (!child) return <div className="sch-page"><Empty title="Child not found" action={<Link to="/app/children" className="sch-btn sch-btn-ghost">Back</Link>} /></div>;

  const today = new Date().toISOString().slice(0, 10);
  const marked = assessments.filter(a => a.released && results.some(r => r.assessment_id === a.id && r.score !== null));
  const upcoming = assessments.filter(a => a.due_date && a.due_date >= today).sort((a, b) => (a.due_date ?? '').localeCompare(b.due_date ?? ''));

  return (
    <div className="sch-page">
      <Link to="/app" className="sch-back"><ArrowLeft size={20} /> Home</Link>
      <div className="sch-child-hero">
        <span className="sch-avatar sch-avatar-xl">{child.first_name[0]}</span>
        <div>
          <h1>{fullName(child)}</h1>
          <p>{[child.grade, ...myCohorts.map(c => c.name)].filter(Boolean).join(' · ')}</p>
        </div>
      </div>

      <div className="sch-tabs sch-tabs-big">
        <button className={tab === 'results' ? 'active' : ''} onClick={() => setParams({ tab: 'results' })}><ClipboardCheck size={20} /> Results</button>
        <button className={tab === 'upcoming' ? 'active' : ''} onClick={() => setParams({ tab: 'upcoming' })}><CalendarClock size={20} /> Coming up</button>
        <button className={tab === 'reports' ? 'active' : ''} onClick={() => setParams({ tab: 'reports' })}><FileText size={20} /> Reports</button>
      </div>

      {loading ? <Loading /> : tab === 'results' ? (
        marked.length === 0 && landmarkMarks.length === 0 ? <Empty icon={<ClipboardCheck size={36} />} title="No marks yet" text="Marks appear here once the teacher releases them." /> : (
          <div className="sch-subject-list">
            {landmarkMarks.length > 0 && (
              <section className="sch-card">
                <h2 className="sch-card-title">Learning Zone</h2>
                <ul className="sch-list">
                  {landmarkMarks.map(m => (
                    <li key={m.id} className="sch-list-row">
                      <span className="sch-list-main">
                        <strong>{m.title}</strong>
                        <small>{[m.subject, m.due_date ? formatDate(m.due_date) : null].filter(Boolean).join(' · ')}</small>
                        {m.result_text && <small className="sch-quote">“{m.result_text}”</small>}
                      </span>
                      <span className="sch-score">
                        <strong>{m.result_score ?? '—'}/{m.max_score ?? '—'}</strong>
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {courses.map(c => {
              const own = marked.filter(a => a.course_id === c.id);
              if (!own.length) return null;
              return (
                <section key={c.id} className="sch-card">
                  <h2 className="sch-card-title">{c.subject}</h2>
                  <ul className="sch-list">
                    {own.map(a => {
                      const r = results.find(x => x.assessment_id === a.id)!;
                      const pct = percent(r.score, a.max_score);
                      const lvl = achievementLevel(pct);
                      return (
                        <li key={a.id} className="sch-list-row">
                          <span className="sch-list-main">
                            <strong>{a.title}</strong>
                            <small>{ASSESSMENT_KIND_LABELS[a.kind]}{a.due_date ? ` · ${formatDate(a.due_date)}` : ''}</small>
                            {r.comment && <small className="sch-quote">“{r.comment}”</small>}
                          </span>
                          <span className="sch-score">
                            <strong>{r.score}/{a.max_score}</strong>
                            {lvl && <Badge tone={lvl.tone}>{pct}%</Badge>}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                  <Link to={`/app/inbox?new=1&student=${child.id}&subject=${encodeURIComponent(c.subject)}`} className="sch-link-btn"><MessageCircle size={18} /> Ask the {c.subject} teacher</Link>
                </section>
              );
            })}
          </div>
        )
      ) : tab === 'upcoming' ? (
        upcoming.length === 0 ? <Empty icon={<CalendarClock size={36} />} title="Nothing coming up" /> : (
          <div className="sch-card"><ul className="sch-list">
            {upcoming.map(a => (
              <li key={a.id} className="sch-list-row">
                <CalendarClock size={22} className="sch-accent" />
                <span className="sch-list-main"><strong>{a.title}</strong><small>{courses.find(c => c.id === a.course_id)?.subject} · {ASSESSMENT_KIND_LABELS[a.kind]} · out of {a.max_score}</small>{a.description && <small>{a.description}</small>}</span>
                <Badge>{formatDate(a.due_date)}</Badge>
              </li>
            ))}
          </ul></div>
        )
      ) : (
        reports.length === 0 ? <Empty icon={<FileText size={36} />} title="No report cards yet" text="Report cards appear here when the school publishes them." /> : (
          <div className="sch-card-grid">
            {REPORT_PERIODS.filter(p => reports.some(r => r.period_key === p.key)).map(p => {
              const rc = reports.find(r => r.period_key === p.key)!;
              return (
                <Link key={p.key} to={`/app/report/${child.id}/${p.key}`} className="sch-card sch-cohort-card">
                  <FileText size={26} />
                  <strong>{periodByKey(p.key).label} {rc.year}</strong>
                  <small>Published {formatDate(rc.published_at)}</small>
                  <span className="sch-link-btn"><Printer size={18} /> View & print</span>
                </Link>
              );
            })}
          </div>
        )
      )}
    </div>
  );
}
