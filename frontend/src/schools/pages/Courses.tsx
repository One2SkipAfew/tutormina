import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, BookOpen, CalendarRange, CheckCircle2, ClipboardCheck, Eye, EyeOff, Plus, Save, Trash2 } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useSchool } from '../context/SchoolContext';
import { cohortsForView, formatDate, fullName, loadCohortStudents, must, supabase } from '../lib/api';
import { ASSESSMENT_KIND_LABELS, PERIOD_LABELS, achievementLevel, percent } from '../lib/grades';
import type { Assessment, AssessmentKind, Course, CoursePlan, Period, Result, Student } from '../lib/types';
import { Badge, Empty, Field, Loading, Modal, PageHeader, useToast } from '../components/ui';

export default function Courses() {
  const { school, view, assignments, cohorts } = useSchool();
  const { user } = useAuth();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const [courses, setCourses] = useState<Course[]>([]);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const managed = cohortsForView(view, assignments, cohorts);
  const cohortFilter = params.get('cohort') ?? '';

  const managedKey = managed.map(c => c.id).join(',');

  const load = useCallback(async () => {
    if (!school) return;
    const ids = managedKey ? managedKey.split(',') : [];
    if (!ids.length) { setCourses([]); setLoading(false); return; }
    const data = must(await supabase.from('sch_courses').select('*').in('cohort_id', ids).order('subject')) as Course[];
    setCourses(data);
    setLoading(false);
  }, [school, managedKey]);

  useEffect(() => { load(); }, [load]);

  const groups = managed
    .filter(c => !cohortFilter || c.id === cohortFilter)
    .map(c => ({ cohort: c, courses: courses.filter(x => x.cohort_id === c.id) }));

  const [form, setForm] = useState({ cohort_id: cohortFilter, subject: '', description: '' });
  const save = async () => {
    if (!school || !form.cohort_id || !form.subject.trim()) return toast.error('Choose the class or team and enter a subject.');
    try {
      const row = must(await supabase.from('sch_courses').insert({
        school_id: school.id, cohort_id: form.cohort_id, subject: form.subject.trim(), description: form.description.trim() || null,
        teacher_id: user?.id, year: school.academic_year,
      }).select().single()) as Course;
      toast.success(`${row.subject} created. Now add your plans and assessments.`);
      setAdding(false);
      setForm({ cohort_id: cohortFilter, subject: '', description: '' });
      load();
    } catch (err) { toast.error(err); }
  };

  const isCoach = view === 'coach';
  return (
    <div className="sch-page">
      <PageHeader icon={<BookOpen size={28} />} title={isCoach ? 'Training & Results' : view === 'teacher' ? 'Lessons & Marks' : 'Courses & Marks'}
        subtitle={isCoach ? 'Plan training blocks and record fitness tests and match results.' : 'Choose a subject to plan the work and capture marks.'}
        actions={managed.length > 0 && <button className="sch-btn sch-btn-primary" onClick={() => setAdding(true)}><Plus size={20} /> New {isCoach ? 'programme' : 'subject'}</button>} />

      {managed.length > 1 && (
        <div className="sch-filter">
          <select value={cohortFilter} onChange={e => setParams(e.target.value ? { cohort: e.target.value } : {})} aria-label="Filter by class or team">
            <option value="">All my classes and teams</option>
            {managed.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
      )}

      {loading ? <Loading /> : managed.length === 0 ? (
        <Empty icon={<BookOpen size={36} />} title="You have no classes or teams yet" text="Your school admin assigns them in People & Roles." />
      ) : groups.map(g => (
        <section key={g.cohort.id}>
          <h2 className="sch-section-title">{g.cohort.name}</h2>
          {g.courses.length === 0 ? <p className="sch-muted">No subjects yet. Tap “New {isCoach ? 'programme' : 'subject'}”.</p> : (
            <div className="sch-card-grid">
              {g.courses.map(c => (
                <Link key={c.id} to={`/app/courses/${c.id}`} className="sch-card sch-cohort-card">
                  <BookOpen size={24} />
                  <strong>{c.subject}</strong>
                  <small>{c.description || `${g.cohort.name} · ${c.year}`}</small>
                </Link>
              ))}
            </div>
          )}
        </section>
      ))}

      {adding && (
        <Modal title={isCoach ? 'New training programme' : 'New subject'} onClose={() => setAdding(false)}
          footer={<><button className="sch-btn sch-btn-ghost" onClick={() => setAdding(false)}>Cancel</button><button className="sch-btn sch-btn-primary" onClick={save}>Create</button></>}>
          <Field label={isCoach ? 'Team' : 'Class'}>
            <select value={form.cohort_id} onChange={e => setForm(f => ({ ...f, cohort_id: e.target.value }))}>
              <option value="">— Choose —</option>
              {managed.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </Field>
          <Field label={isCoach ? 'Programme name' : 'Subject'}><input value={form.subject} onChange={e => setForm(f => ({ ...f, subject: e.target.value }))} placeholder={isCoach ? 'e.g. Pre-season fitness' : 'e.g. Mathematics'} /></Field>
          <Field label="Short description (optional)"><input value={form.description} onChange={e => setForm(f => ({ ...f, description: e.target.value }))} /></Field>
        </Modal>
      )}
    </div>
  );
}

const PERIOD_ORDER: Period[] = ['annual', 'biannual', 'term', 'month', 'week'];

export function CourseDetail() {
  const { id } = useParams();
  const { cohorts } = useSchool();
  const toast = useToast();
  const [course, setCourse] = useState<Course | null>(null);
  const [plans, setPlans] = useState<CoursePlan[]>([]);
  const [assessments, setAssessments] = useState<Assessment[]>([]);
  const [resultCounts, setResultCounts] = useState<Record<string, number>>({});
  const [classSize, setClassSize] = useState(0);
  const [tab, setTab] = useState<'marks' | 'plans'>('marks');
  const [planForm, setPlanForm] = useState<Partial<CoursePlan> | null>(null);
  const [assessForm, setAssessForm] = useState<Partial<Assessment> | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!id) return;
    const c = must(await supabase.from('sch_courses').select('*').eq('id', id).single()) as Course;
    const [p, a, size] = await Promise.all([
      supabase.from('sch_course_plans').select('*').eq('course_id', id).order('start_date', { nullsFirst: true }).order('created_at'),
      supabase.from('sch_assessments').select('*, sch_results(count)').eq('course_id', id).order('term').order('due_date'),
      supabase.from('sch_cohort_students').select('student_id', { count: 'exact', head: true }).eq('cohort_id', c.cohort_id),
    ]);
    setCourse(c);
    setPlans((p.data ?? []) as CoursePlan[]);
    const rows = (a.data ?? []) as (Assessment & { sch_results: { count: number }[] })[];
    setAssessments(rows);
    setResultCounts(Object.fromEntries(rows.map(r => [r.id, r.sch_results?.[0]?.count ?? 0])));
    setClassSize(size.count ?? 0);
    setLoading(false);
  }, [id]);

  useEffect(() => { load(); }, [load]);

  if (loading || !course) return <div className="sch-page"><Loading /></div>;
  const cohort = cohorts.find(c => c.id === course.cohort_id);

  const savePlan = async () => {
    if (!planForm?.label?.trim()) return toast.error('Give the plan a name, e.g. “Week 3” or “Term 2”.');
    try {
      const row = {
        course_id: course.id, period: planForm.period ?? 'week', label: planForm.label.trim(), term: planForm.term || null,
        start_date: planForm.start_date || null, end_date: planForm.end_date || null, topics: planForm.topics || null, objectives: planForm.objectives || null,
      };
      if (planForm.id) must(await supabase.from('sch_course_plans').update(row).eq('id', planForm.id));
      else must(await supabase.from('sch_course_plans').insert(row));
      toast.success('Plan saved.');
      setPlanForm(null);
      load();
    } catch (err) { toast.error(err); }
  };

  const saveAssessment = async () => {
    if (!assessForm?.title?.trim()) return toast.error('Give the assessment a name.');
    try {
      const row = {
        course_id: course.id, title: assessForm.title.trim(), kind: assessForm.kind ?? 'test', period: assessForm.period ?? 'term',
        term: Number(assessForm.term) || 1, due_date: assessForm.due_date || null, max_score: Number(assessForm.max_score) || 100,
        weight: Number(assessForm.weight) || 1, description: assessForm.description || null,
      };
      if (assessForm.id) must(await supabase.from('sch_assessments').update(row).eq('id', assessForm.id));
      else must(await supabase.from('sch_assessments').insert(row));
      toast.success('Assessment saved.');
      setAssessForm(null);
      load();
    } catch (err) { toast.error(err); }
  };

  const toggleRelease = async (a: Assessment) => {
    try {
      must(await supabase.from('sch_assessments').update({ released: !a.released }).eq('id', a.id));
      toast.success(a.released ? 'Marks hidden from parents.' : 'Marks are now visible to parents.');
      load();
    } catch (err) { toast.error(err); }
  };

  const remove = async (table: 'sch_assessments' | 'sch_course_plans', rowId: string, what: string) => {
    if (!confirm(`Delete this ${what}?`)) return;
    try { must(await supabase.from(table).delete().eq('id', rowId)); toast.success(`${what[0].toUpperCase()}${what.slice(1)} deleted.`); load(); }
    catch (err) { toast.error(err); }
  };

  const terms = [...new Set(assessments.map(a => a.term))].sort();

  return (
    <div className="sch-page">
      <Link to="/app/courses" className="sch-back"><ArrowLeft size={20} /> All subjects</Link>
      <PageHeader icon={<BookOpen size={28} />} title={course.subject} subtitle={`${cohort?.name ?? ''} · ${course.year}`} />

      <div className="sch-tabs sch-tabs-big">
        <button className={tab === 'marks' ? 'active' : ''} onClick={() => setTab('marks')}><ClipboardCheck size={20} /> Tests & marks</button>
        <button className={tab === 'plans' ? 'active' : ''} onClick={() => setTab('plans')}><CalendarRange size={20} /> Course plan</button>
      </div>

      {tab === 'marks' ? (
        <>
          <div className="sch-row-end"><button className="sch-btn sch-btn-primary" onClick={() => setAssessForm({ kind: 'test', period: 'term', term: 1, max_score: 100, weight: 1 })}><Plus size={20} /> Add test, assessment or assignment</button></div>
          {assessments.length === 0 ? <Empty icon={<ClipboardCheck size={36} />} title="No assessments yet" text="Add a test, assignment or assessment, then capture marks for the whole class on one screen." /> : terms.map(t => (
            <section key={t} className="sch-card">
              <h2 className="sch-card-title">Term {t}</h2>
              <ul className="sch-list">
                {assessments.filter(a => a.term === t).map(a => {
                  const done = resultCounts[a.id] ?? 0;
                  return (
                    <li key={a.id} className="sch-list-row sch-assess-row">
                      <span className="sch-list-main">
                        <strong>{a.title}</strong>
                        <small>{ASSESSMENT_KIND_LABELS[a.kind]} · {PERIOD_LABELS[a.period]} · out of {a.max_score}{a.due_date ? ` · ${formatDate(a.due_date)}` : ''}</small>
                        <span className="sch-progress" aria-label={`${done} of ${classSize} marked`}><span style={{ width: `${classSize ? Math.min(100, (done / classSize) * 100) : 0}%` }} /></span>
                        <small>{done} of {classSize} marked</small>
                      </span>
                      <span className="sch-row-actions">
                        <Link to={`/app/courses/${course.id}/mark/${a.id}`} className="sch-btn sch-btn-primary sch-btn-sm"><ClipboardCheck size={18} /> Marks</Link>
                        <button className="sch-btn sch-btn-ghost sch-btn-sm" onClick={() => toggleRelease(a)} title={a.released ? 'Parents can see these marks' : 'Hidden from parents'}>
                          {a.released ? <><Eye size={18} /> Released</> : <><EyeOff size={18} /> Hidden</>}
                        </button>
                        <button className="sch-icon-btn" aria-label="Edit" onClick={() => setAssessForm(a)}>✎</button>
                        <button className="sch-icon-btn" aria-label="Delete" onClick={() => remove('sch_assessments', a.id, 'assessment')}><Trash2 size={18} /></button>
                      </span>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </>
      ) : (
        <>
          <div className="sch-row-end"><button className="sch-btn sch-btn-primary" onClick={() => setPlanForm({ period: 'week', term: 1 })}><Plus size={20} /> Add to plan</button></div>
          {plans.length === 0 ? <Empty icon={<CalendarRange size={36} />} title="No plan yet" text="Set out what you’ll cover this week, month, term, half-year and year." /> : PERIOD_ORDER.map(p => {
            const list = plans.filter(x => x.period === p);
            if (!list.length) return null;
            return (
              <section key={p} className="sch-card">
                <h2 className="sch-card-title">{PERIOD_LABELS[p]} plans</h2>
                <ul className="sch-list">
                  {list.map(pl => (
                    <li key={pl.id} className="sch-list-row">
                      <span className="sch-list-main">
                        <strong>{pl.label}{pl.term ? ` · Term ${pl.term}` : ''}</strong>
                        {pl.topics && <small><b>Topics:</b> {pl.topics}</small>}
                        {pl.objectives && <small><b>Goals:</b> {pl.objectives}</small>}
                        {(pl.start_date || pl.end_date) && <small>{formatDate(pl.start_date)} – {formatDate(pl.end_date)}</small>}
                      </span>
                      <button className="sch-icon-btn" aria-label="Edit" onClick={() => setPlanForm(pl)}>✎</button>
                      <button className="sch-icon-btn" aria-label="Delete" onClick={() => remove('sch_course_plans', pl.id, 'plan')}><Trash2 size={18} /></button>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </>
      )}

      {planForm && (
        <Modal title={planForm.id ? 'Edit plan' : 'Add to the course plan'} onClose={() => setPlanForm(null)}
          footer={<><button className="sch-btn sch-btn-ghost" onClick={() => setPlanForm(null)}>Cancel</button><button className="sch-btn sch-btn-primary" onClick={savePlan}>Save</button></>}>
          <Field label="This plan covers a…">
            <div className="sch-segment sch-segment-wrap">
              {(['week', 'month', 'term', 'biannual', 'annual'] as Period[]).map(p => (
                <button type="button" key={p} className={planForm.period === p ? 'active' : ''} onClick={() => setPlanForm(f => ({ ...f, period: p }))}>{PERIOD_LABELS[p]}</button>
              ))}
            </div>
          </Field>
          <div className="sch-grid-2">
            <Field label="Name" hint="e.g. Week 3, March, Term 2"><input value={planForm.label ?? ''} onChange={e => setPlanForm(f => ({ ...f, label: e.target.value }))} /></Field>
            <Field label="Term"><select value={planForm.term ?? ''} onChange={e => setPlanForm(f => ({ ...f, term: Number(e.target.value) || null }))}><option value="">—</option>{[1, 2, 3, 4].map(t => <option key={t} value={t}>Term {t}</option>)}</select></Field>
            <Field label="From"><input type="date" value={planForm.start_date ?? ''} onChange={e => setPlanForm(f => ({ ...f, start_date: e.target.value }))} /></Field>
            <Field label="To"><input type="date" value={planForm.end_date ?? ''} onChange={e => setPlanForm(f => ({ ...f, end_date: e.target.value }))} /></Field>
          </div>
          <Field label="Topics to cover"><textarea rows={3} value={planForm.topics ?? ''} onChange={e => setPlanForm(f => ({ ...f, topics: e.target.value }))} /></Field>
          <Field label="Goals / outcomes"><textarea rows={2} value={planForm.objectives ?? ''} onChange={e => setPlanForm(f => ({ ...f, objectives: e.target.value }))} /></Field>
        </Modal>
      )}

      {assessForm && (
        <Modal title={assessForm.id ? 'Edit assessment' : 'New assessment'} onClose={() => setAssessForm(null)}
          footer={<><button className="sch-btn sch-btn-ghost" onClick={() => setAssessForm(null)}>Cancel</button><button className="sch-btn sch-btn-primary" onClick={saveAssessment}>Save</button></>}>
          <Field label="Name"><input value={assessForm.title ?? ''} onChange={e => setAssessForm(f => ({ ...f, title: e.target.value }))} placeholder="e.g. Fractions test" /></Field>
          <Field label="Type">
            <div className="sch-segment sch-segment-wrap">
              {(Object.keys(ASSESSMENT_KIND_LABELS) as AssessmentKind[]).map(k => (
                <button type="button" key={k} className={assessForm.kind === k ? 'active' : ''} onClick={() => setAssessForm(f => ({ ...f, kind: k }))}>{ASSESSMENT_KIND_LABELS[k]}</button>
              ))}
            </div>
          </Field>
          <div className="sch-grid-2">
            <Field label="Term" hint="Used to build report cards."><select value={assessForm.term ?? 1} onChange={e => setAssessForm(f => ({ ...f, term: Number(e.target.value) }))}>{[1, 2, 3, 4].map(t => <option key={t} value={t}>Term {t}</option>)}</select></Field>
            <Field label="How often"><select value={assessForm.period ?? 'term'} onChange={e => setAssessForm(f => ({ ...f, period: e.target.value as Period }))}>{(Object.keys(PERIOD_LABELS) as Period[]).map(p => <option key={p} value={p}>{PERIOD_LABELS[p]}</option>)}</select></Field>
            <Field label="Date"><input type="date" value={assessForm.due_date ?? ''} onChange={e => setAssessForm(f => ({ ...f, due_date: e.target.value }))} /></Field>
            <Field label="Total marks"><input type="number" min={1} value={assessForm.max_score ?? 100} onChange={e => setAssessForm(f => ({ ...f, max_score: Number(e.target.value) }))} /></Field>
            <Field label="Weight" hint="How much it counts. 1 = normal, 2 = double."><input type="number" min={0} step={0.5} value={assessForm.weight ?? 1} onChange={e => setAssessForm(f => ({ ...f, weight: Number(e.target.value) }))} /></Field>
          </div>
          <Field label="Notes for parents (optional)"><textarea rows={2} value={assessForm.description ?? ''} onChange={e => setAssessForm(f => ({ ...f, description: e.target.value }))} /></Field>
        </Modal>
      )}
    </div>
  );
}

/** One screen per assessment: every learner, one box each. Designed to be quick on a phone too. */
export function Markbook() {
  const { id, aid } = useParams();
  const { user } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [assessment, setAssessment] = useState<Assessment | null>(null);
  const [course, setCourse] = useState<Course | null>(null);
  const [students, setStudents] = useState<Student[]>([]);
  const [marks, setMarks] = useState<Record<string, { score: string; comment: string }>>({});
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    (async () => {
      if (!id || !aid) return;
      const c = must(await supabase.from('sch_courses').select('*').eq('id', id).single()) as Course;
      const a = must(await supabase.from('sch_assessments').select('*').eq('id', aid).single()) as Assessment;
      const [s, r] = await Promise.all([loadCohortStudents(c.cohort_id), supabase.from('sch_results').select('*').eq('assessment_id', aid)]);
      setCourse(c); setAssessment(a); setStudents(s);
      const existing = (r.data ?? []) as Result[];
      setMarks(Object.fromEntries(s.map(st => {
        const found = existing.find(x => x.student_id === st.id);
        return [st.id, { score: found?.score?.toString() ?? '', comment: found?.comment ?? '' }];
      })));
    })().catch(err => toast.error(err));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, aid]);

  const stats = useMemo(() => {
    if (!assessment) return null;
    const vals = Object.values(marks).map(m => parseFloat(m.score)).filter(n => !Number.isNaN(n));
    if (!vals.length) return null;
    const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
    return { count: vals.length, avg: percent(avg, assessment.max_score) };
  }, [marks, assessment]);

  if (!assessment || !course) return <div className="sch-page"><Loading /></div>;

  const save = async (release: boolean) => {
    const bad = Object.values(marks).find(m => m.score !== '' && (Number.isNaN(parseFloat(m.score)) || parseFloat(m.score) < 0 || parseFloat(m.score) > assessment.max_score));
    if (bad) return toast.error(`Each mark must be a number between 0 and ${assessment.max_score}.`);
    setSaving(true);
    try {
      const rows = Object.entries(marks).filter(([, m]) => m.score !== '' || m.comment.trim()).map(([student_id, m]) => ({
        assessment_id: assessment.id, student_id, score: m.score === '' ? null : parseFloat(m.score), comment: m.comment.trim() || null,
        entered_by: user?.id, updated_at: new Date().toISOString(),
      }));
      if (rows.length) must(await supabase.from('sch_results').upsert(rows, { onConflict: 'assessment_id,student_id' }));
      if (release && !assessment.released) {
        must(await supabase.from('sch_assessments').update({ released: true }).eq('id', assessment.id));
        setAssessment({ ...assessment, released: true });
      }
      setDirty(false);
      toast.success(release ? 'Marks saved and released to parents.' : `Marks saved for ${rows.length} learner${rows.length === 1 ? '' : 's'}.`);
    } catch (err) { toast.error(err); } finally { setSaving(false); }
  };

  return (
    <div className="sch-page sch-markbook">
      <button className="sch-back" onClick={() => { if (!dirty || confirm('You have unsaved marks. Leave anyway?')) navigate(`/app/courses/${course.id}`); }}><ArrowLeft size={20} /> {course.subject}</button>
      <PageHeader icon={<ClipboardCheck size={28} />} title={assessment.title}
        subtitle={`${ASSESSMENT_KIND_LABELS[assessment.kind]} · Term ${assessment.term} · out of ${assessment.max_score}`}
        actions={<Badge tone={assessment.released ? 'good' : 'neutral'}>{assessment.released ? 'Visible to parents' : 'Hidden from parents'}</Badge>} />

      {stats && <p className="sch-muted">{stats.count} of {students.length} marked · class average {stats.avg}%</p>}

      {students.length === 0 ? <Empty title="No learners in this class yet" /> : (
        <ol className="sch-mark-list">
          {students.map((s, i) => {
            const m = marks[s.id] ?? { score: '', comment: '' };
            const pct = m.score === '' ? null : percent(parseFloat(m.score), assessment.max_score);
            const level = achievementLevel(pct);
            return (
              <li key={s.id} className="sch-mark-row">
                <span className="sch-num">{i + 1}</span>
                <span className="sch-mark-name">{fullName(s)}</span>
                <span className="sch-mark-input">
                  <input inputMode="decimal" aria-label={`Mark for ${fullName(s)}`} value={m.score} placeholder="–"
                    onChange={e => { setDirty(true); setMarks(x => ({ ...x, [s.id]: { ...m, score: e.target.value } })); }} />
                  <span>/ {assessment.max_score}</span>
                </span>
                <span className="sch-mark-pct">{pct !== null && !Number.isNaN(pct) && level ? <Badge tone={level.tone}>{pct}%</Badge> : null}</span>
                <input className="sch-mark-comment" aria-label={`Comment for ${fullName(s)}`} placeholder="Comment (optional)" value={m.comment}
                  onChange={e => { setDirty(true); setMarks(x => ({ ...x, [s.id]: { ...m, comment: e.target.value } })); }} />
              </li>
            );
          })}
        </ol>
      )}

      <div className="sch-sticky-actions">
        <button className="sch-btn sch-btn-ghost sch-btn-lg" onClick={() => save(false)} disabled={saving}><Save size={20} /> Save</button>
        {!assessment.released && <button className="sch-btn sch-btn-primary sch-btn-lg" onClick={() => save(true)} disabled={saving}><CheckCircle2 size={20} /> Save & show parents</button>}
      </div>
    </div>
  );
}
