import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, BarChart3, FileAudio, Sparkles, TrendingUp, Award } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useSchool } from '../context/SchoolContext';
import { cohortsForView, fullName, generateInsights, loadCohortStudents, must, supabase } from '../lib/api';
import { achievementLevel, percent, weightedAverage } from '../lib/grades';
import type { Assessment, Course, Result, Student } from '../lib/types';
import NotesInsights from '../components/NotesInsights';
import { Badge, Empty, Field, Loading, PageHeader, useToast } from '../components/ui';

/** Level details for a CAPS level number, via a mark that falls inside it. */
const levelAt = (level: number) => achievementLevel(level === 7 ? 85 : level === 1 ? 10 : level * 10 + 15);

export default function Insights() {
  const { view } = useSchool();
  const isStaff = view !== 'parent';
  const [tab, setTab] = useState<'notes' | 'marks'>('notes');

  return (
    <div className="sch-page">
      <PageHeader icon={<Sparkles size={28} />} title="AI Insights"
        subtitle={isStaff ? 'Get the main points from a lesson recording or notes, or see how a class is doing.' : 'Get the main points from your notes, documents and recordings.'} />
      {isStaff && (
        <div className="sch-tabs">
          <button className={tab === 'notes' ? 'active' : ''} onClick={() => setTab('notes')}><FileAudio size={18} /> Recordings &amp; notes</button>
          <button className={tab === 'marks' ? 'active' : ''} onClick={() => setTab('marks')}><BarChart3 size={18} /> Class marks</button>
        </div>
      )}
      {isStaff && tab === 'marks' ? <MarksInsights /> : <NotesInsights showRecordings={isStaff} />}
    </div>
  );
}

/** How a class or team is doing, from its captured marks. */
function MarksInsights() {
  const { user } = useAuth();
  const { view, assignments, cohorts } = useSchool();
  const toast = useToast();
  const options = view === 'leader' ? cohorts : cohortsForView(view, assignments, cohorts, user?.id);
  const [cohortId, setCohortId] = useState(options[0]?.id ?? '');
  const [courseId, setCourseId] = useState('');
  const [students, setStudents] = useState<Student[]>([]);
  const [courses, setCourses] = useState<Course[]>([]);
  const [assessments, setAssessments] = useState<Assessment[]>([]);
  const [results, setResults] = useState<Result[]>([]);
  const [loading, setLoading] = useState(false);
  const [ai, setAi] = useState<{ summary: string; insights: string[]; key_topics: string[] } | null>(null);
  const [thinking, setThinking] = useState(false);

  useEffect(() => {
    if (!cohortId) return;
    setLoading(true); setAi(null); setCourseId('');
    (async () => {
      const [s, c] = await Promise.all([loadCohortStudents(cohortId), supabase.from('sch_courses').select('*').eq('cohort_id', cohortId)]);
      const cs = must(c) as Course[];
      const as = cs.length ? must(await supabase.from('sch_assessments').select('*').in('course_id', cs.map(x => x.id)).order('term').order('due_date')) as Assessment[] : [];
      const rs = as.length ? must(await supabase.from('sch_results').select('*').in('assessment_id', as.map(a => a.id))) as Result[] : [];
      setStudents(s); setCourses(cs); setAssessments(as); setResults(rs);
      setLoading(false);
    })().catch(err => { toast.error(err); setLoading(false); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cohortId]);

  const scoped = useMemo(() => assessments.filter(a => !courseId || a.course_id === courseId), [assessments, courseId]);

  const analysis = useMemo(() => {
    const perStudent = students.map(s => ({ s, avg: weightedAverage(scoped, results, s.id) })).filter(x => x.avg !== null) as { s: Student; avg: number }[];
    const perAssessment = scoped.map(a => {
      const vals = results.filter(r => r.assessment_id === a.id && r.score !== null).map(r => percent(r.score, a.max_score) as number);
      return { a, avg: vals.length ? Math.round(vals.reduce((x, y) => x + y, 0) / vals.length) : null, n: vals.length };
    }).filter(x => x.n > 0);
    const perSubject = courses.filter(c => !courseId || c.id === courseId).map(c => {
      const own = assessments.filter(a => a.course_id === c.id);
      const avgs = students.map(s => weightedAverage(own, results, s.id)).filter((v): v is number => v !== null);
      return { c, avg: avgs.length ? Math.round(avgs.reduce((x, y) => x + y, 0) / avgs.length) : null };
    });
    const levels = [7, 6, 5, 4, 3, 2, 1].map(l => ({ l, n: perStudent.filter(x => achievementLevel(x.avg)?.level === l).length }));
    const classAvg = perStudent.length ? Math.round(perStudent.reduce((x, y) => x + y.avg, 0) / perStudent.length) : null;
    return {
      perStudent, perAssessment, perSubject, levels, classAvg,
      atRisk: perStudent.filter(x => x.avg < 40).sort((a, b) => a.avg - b.avg),
      top: [...perStudent].sort((a, b) => b.avg - a.avg).slice(0, 3),
    };
  }, [students, scoped, results, courses, assessments, courseId]);

  /** Learners are anonymised before anything leaves the browser. */
  const runAi = async () => {
    setThinking(true);
    try {
      const cohort = cohorts.find(c => c.id === cohortId);
      const alias = new Map(analysis.perStudent.map((x, i) => [x.s.id, `Learner ${i + 1}`]));
      const lines = [
        `Group: ${cohort?.name}. Subject: ${courses.find(c => c.id === courseId)?.subject ?? 'all subjects'}. Class average ${analysis.classAvg}%.`,
        'Subject averages: ' + analysis.perSubject.map(x => `${x.c.subject} ${x.avg ?? '-'}%`).join('; '),
        'Assessment averages (in order): ' + analysis.perAssessment.map(x => `${x.a.title} [Term ${x.a.term}, ${x.a.kind}] ${x.avg}%`).join('; '),
        'Learner averages: ' + analysis.perStudent.map(x => `${alias.get(x.s.id)} ${x.avg}%`).join('; '),
        'Teacher comments: ' + results.filter(r => r.comment && scoped.some(a => a.id === r.assessment_id)).slice(0, 40).map(r => r.comment).join(' | '),
        'You are advising a South African school teacher. Identify trends across terms, which topics/assessments the class struggled with, which learners need support, and give practical classroom actions and what to tell parents.',
      ];
      setAi(await generateInsights(lines.join('\n')));
    } catch (err) { toast.error(err); } finally { setThinking(false); }
  };

  const maxLevel = Math.max(1, ...analysis.levels.map(l => l.n));

  return (
    <>
      {options.length === 0 ? <Empty title="No classes or teams to analyse yet" /> : (
        <>
          <div className="sch-toolbar">
            <Field label="Class or team"><select value={cohortId} onChange={e => setCohortId(e.target.value)}>{options.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
            <Field label="Subject"><select value={courseId} onChange={e => { setCourseId(e.target.value); setAi(null); }}><option value="">All subjects</option>{courses.map(c => <option key={c.id} value={c.id}>{c.subject}</option>)}</select></Field>
          </div>

          {loading ? <Loading /> : analysis.perStudent.length === 0 ? <Empty title="No marks captured yet" text="Insights appear once marks have been entered." /> : (
            <>
              <div className="sch-stats">
                <div className="sch-stat"><strong>{analysis.classAvg}%</strong><span>Average</span></div>
                <div className="sch-stat"><strong>{analysis.perStudent.length}</strong><span>Learners with marks</span></div>
                <div className="sch-stat"><strong>{analysis.atRisk.length}</strong><span>Below 40%</span></div>
                <div className="sch-stat"><strong>{analysis.perAssessment.length}</strong><span>Assessments</span></div>
              </div>

              <div className="sch-home-columns">
                <section className="sch-card">
                  <h2 className="sch-card-title"><TrendingUp size={22} /> Average per assessment</h2>
                  <div className="sch-bars">
                    {analysis.perAssessment.map(x => (
                      <div key={x.a.id} className="sch-bar-row">
                        <span className="sch-bar-label" title={x.a.title}>{x.a.title}</span>
                        <span className="sch-bar"><span className={`sch-bar-fill tone-${achievementLevel(x.avg)?.tone}`} style={{ width: `${x.avg}%` }} /></span>
                        <span className="sch-bar-value">{x.avg}%</span>
                      </div>
                    ))}
                  </div>
                </section>
                <section className="sch-card">
                  <h2 className="sch-card-title"><Award size={22} /> Achievement levels</h2>
                  <div className="sch-bars">
                    {analysis.levels.map(l => (
                      <div key={l.l} className="sch-bar-row">
                        <span className="sch-bar-label">Level {l.l} · {levelAt(l.l)?.label}</span>
                        <span className="sch-bar"><span className={`sch-bar-fill tone-${levelAt(l.l)?.tone}`} style={{ width: `${(l.n / maxLevel) * 100}%` }} /></span>
                        <span className="sch-bar-value">{l.n}</span>
                      </div>
                    ))}
                  </div>
                </section>
                <section className="sch-card">
                  <h2 className="sch-card-title"><AlertTriangle size={22} /> Needs support</h2>
                  {analysis.atRisk.length === 0 ? <p className="sch-muted">Nobody is below 40%. 🎉</p> : (
                    <ul className="sch-list">{analysis.atRisk.map(x => <li key={x.s.id} className="sch-list-row"><span className="sch-list-main">{fullName(x.s)}</span><Badge tone="low">{x.avg}%</Badge></li>)}</ul>
                  )}
                </section>
                <section className="sch-card">
                  <h2 className="sch-card-title"><Award size={22} /> Top performers</h2>
                  <ul className="sch-list">{analysis.top.map(x => <li key={x.s.id} className="sch-list-row"><span className="sch-list-main">{fullName(x.s)}</span><Badge tone="great">{x.avg}%</Badge></li>)}</ul>
                </section>
              </div>

              <section className="sch-card sch-ai-card">
                <h2 className="sch-card-title"><Sparkles size={22} /> AI suggestions</h2>
                {!ai ? (
                  <>
                    <p className="sch-muted">The AI looks at the marks and comments above (names are removed first) and suggests what to focus on.</p>
                    <button className="sch-btn sch-btn-primary sch-btn-lg" onClick={runAi} disabled={thinking}><Sparkles size={20} /> {thinking ? 'Thinking…' : 'Get AI insights'}</button>
                  </>
                ) : (
                  <>
                    <p>{ai.summary}</p>
                    <ul className="sch-ai-list">{ai.insights.map((i, n) => <li key={n}>{i}</li>)}</ul>
                    {ai.key_topics.length > 0 && <div className="sch-chips">{ai.key_topics.map(t => <Badge key={t}>{t}</Badge>)}</div>}
                    <button className="sch-btn sch-btn-ghost" onClick={runAi} disabled={thinking}>{thinking ? 'Thinking…' : 'Refresh'}</button>
                  </>
                )}
              </section>
            </>
          )}
        </>
      )}
    </>
  );
}
