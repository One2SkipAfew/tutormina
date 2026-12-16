import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, FileText, Printer, Send } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useSchool } from '../context/SchoolContext';
import { cohortsForView, fullName, loadCohortStudents, must, supabase } from '../lib/api';
import { REPORT_PERIODS, achievementLevel, periodByKey } from '../lib/grades';
import type { Student } from '../lib/types';
import { Badge, Empty, Field, Loading, Modal, PageHeader, useToast } from '../components/ui';
import { ReportCardView, loadReportData } from '../components/ReportCard';
import type { ReportData } from '../components/ReportCard';

export default function Reports() {
  const { school, view, assignments, cohorts, isLeader } = useSchool();
  const { user } = useAuth();
  const toast = useToast();
  const classes = cohortsForView(view, assignments, cohorts).filter(c => c.kind === 'class');
  const [cohortId, setCohortId] = useState(classes[0]?.id ?? '');
  const [periodKey, setPeriodKey] = useState('T1');
  const [rows, setRows] = useState<ReportData[]>([]);
  const [subjects, setSubjects] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [editing, setEditing] = useState<ReportData | null>(null);
  const year = school?.academic_year ?? new Date().getFullYear();

  const load = useCallback(async () => {
    if (!school || !cohortId) return;
    setLoading(true);
    try {
      const students = await loadCohortStudents(cohortId);
      const data = await loadReportData(school.id, students.map(s => s.id), periodKey, year);
      setRows(students.map(s => data.build(s)));
      setSubjects([...new Set(data.courses.filter(c => c.cohort_id === cohortId).map(c => c.subject))]);
    } catch (err) { toast.error(err); } finally { setLoading(false); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [school, cohortId, periodKey, year]);

  useEffect(() => { load(); }, [load]);

  /** Publishing also releases the period's marks, so parents see the same numbers as the report. */
  const publish = async (targets: ReportData[]) => {
    if (!school || !targets.length) return;
    try {
      const period = periodByKey(periodKey);
      const courseIds = [...new Set(targets.flatMap(t => t.lines.map(l => l.course.id)))];
      if (courseIds.length) must(await supabase.from('sch_assessments').update({ released: true }).in('course_id', courseIds).in('term', [...period.terms]));
      must(await supabase.from('sch_report_cards').upsert(targets.map(t => ({
        school_id: school.id, student_id: t.student.id, year, period_key: periodKey,
        teacher_comment: t.card?.teacher_comment ?? null, principal_comment: t.card?.principal_comment ?? null,
        days_absent: t.card?.days_absent ?? null, subject_comments: t.card?.subject_comments ?? {},
        published: true, published_at: new Date().toISOString(), updated_by: user?.id, updated_at: new Date().toISOString(),
      })), { onConflict: 'student_id,year,period_key' }));
      toast.success(targets.length === 1 ? `${fullName(targets[0].student)}’s report is now visible to parents.` : `${targets.length} report cards published to parents.`);
      load();
    } catch (err) { toast.error(err); }
  };

  const published = rows.filter(r => r.card?.published).length;

  return (
    <div className="sch-page">
      <PageHeader icon={<FileText size={28} />} title="Report Cards"
        subtitle="Marks are added up automatically from your tests and assignments. Add comments, then publish to parents." />

      {classes.length === 0 ? <Empty title="No classes to report on" text="Report cards are built per class." /> : (
        <>
          <div className="sch-toolbar">
            <Field label="Class">
              <select value={cohortId} onChange={e => setCohortId(e.target.value)}>{classes.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
            </Field>
            <Field label="Report period">
              <select value={periodKey} onChange={e => setPeriodKey(e.target.value)}>{REPORT_PERIODS.map(p => <option key={p.key} value={p.key}>{p.label}</option>)}</select>
            </Field>
            <button className="sch-btn sch-btn-primary" disabled={!rows.length || published === rows.length} onClick={() => {
              if (confirm(`Publish all ${rows.length} report cards for ${periodByKey(periodKey).label}? Parents will be able to see them straight away.`)) publish(rows);
            }}><Send size={20} /> Publish all</button>
          </div>
          <p className="sch-muted">{published} of {rows.length} published</p>

          {loading ? <Loading /> : rows.length === 0 ? <Empty title="No learners in this class" /> : (
            <div className="sch-card sch-table-wrap">
              <table className="sch-table">
                <thead>
                  <tr><th>Learner</th>{subjects.map(s => <th key={s} className="sch-hide-sm">{s}</th>)}<th>Overall</th><th>Status</th><th /></tr>
                </thead>
                <tbody>
                  {rows.map(r => {
                    const lvl = achievementLevel(r.overall);
                    return (
                      <tr key={r.student.id}>
                        <td><strong>{fullName(r.student)}</strong></td>
                        {subjects.map(s => {
                          const line = r.lines.find(l => l.course.subject === s);
                          return <td key={s} className="sch-hide-sm">{line?.pct == null ? '—' : `${line.pct}%`}</td>;
                        })}
                        <td>{lvl ? <Badge tone={lvl.tone}>{r.overall}%</Badge> : '—'}</td>
                        <td>{r.card?.published ? <Badge tone="good">Published</Badge> : <Badge>Draft</Badge>}</td>
                        <td><button className="sch-btn sch-btn-ghost sch-btn-sm" onClick={() => setEditing(r)}>Open</button></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      {editing && school && (
        <ReportEditor data={editing} periodKey={periodKey} year={year} canPrincipal={isLeader}
          onClose={() => setEditing(null)} onPublish={async d => { await publish([d]); setEditing(null); }}
          onSaved={() => { setEditing(null); load(); }} />
      )}
    </div>
  );
}

function ReportEditor({ data, periodKey, year, canPrincipal, onClose, onSaved, onPublish }: {
  data: ReportData; periodKey: string; year: number; canPrincipal: boolean;
  onClose: () => void; onSaved: () => void; onPublish: (d: ReportData) => Promise<void>;
}) {
  const { school } = useSchool();
  const { user } = useAuth();
  const toast = useToast();
  const [teacher, setTeacher] = useState(data.card?.teacher_comment ?? '');
  const [principal, setPrincipal] = useState(data.card?.principal_comment ?? '');
  const [absent, setAbsent] = useState(data.card?.days_absent?.toString() ?? '');
  const [subjectComments, setSubjectComments] = useState<Record<string, string>>(data.card?.subject_comments ?? {});

  const draft = (): ReportData => ({
    ...data,
    card: {
      id: data.card?.id ?? '', school_id: school!.id, student_id: data.student.id, year, period_key: periodKey,
      teacher_comment: teacher || null, principal_comment: principal || null, days_absent: absent === '' ? null : Number(absent),
      subject_comments: subjectComments, published: data.card?.published ?? false, published_at: data.card?.published_at ?? null,
    },
  });

  /** Save comments. When publishing straight after, stay quiet so only one confirmation shows. */
  const save = async (thenPublish = false) => {
    if (!school) return;
    try {
      must(await supabase.from('sch_report_cards').upsert({
        school_id: school.id, student_id: data.student.id, year, period_key: periodKey,
        teacher_comment: teacher || null, principal_comment: principal || null, days_absent: absent === '' ? null : Number(absent),
        subject_comments: subjectComments, updated_by: user?.id, updated_at: new Date().toISOString(),
      }, { onConflict: 'student_id,year,period_key' }));
      if (thenPublish) return onPublish(draft());
      toast.success('Report saved as a draft.');
      onSaved();
    } catch (err) { toast.error(err); }
  };

  return (
    <Modal title={`${fullName(data.student)} — ${periodByKey(periodKey).label}`} onClose={onClose} wide
      footer={<>
        <Link className="sch-btn sch-btn-ghost" to={`/app/report/${data.student.id}/${periodKey}`}><Printer size={20} /> Print</Link>
        <button className="sch-btn sch-btn-ghost" onClick={() => save()}>Save draft</button>
        <button className="sch-btn sch-btn-primary" onClick={() => save(true)}><CheckCircle2 size={20} /> {data.card?.published ? 'Update & keep published' : 'Publish to parents'}</button>
      </>}>
      <h3 className="sch-subhead">Subjects</h3>
      {data.lines.map(l => (
        <div key={l.course.id} className="sch-report-edit-line">
          <div><strong>{l.course.subject}</strong> <span className="sch-muted">{l.pct === null ? 'No marks yet' : `${l.pct}% · ${l.assessed} assessment${l.assessed === 1 ? '' : 's'}`}</span></div>
          <input placeholder="Short comment (optional)" value={subjectComments[l.course.subject] ?? ''}
            onChange={e => setSubjectComments(c => ({ ...c, [l.course.subject]: e.target.value }))} />
        </div>
      ))}
      <Field label="Class teacher’s comment"><textarea rows={3} value={teacher} onChange={e => setTeacher(e.target.value)} /></Field>
      {canPrincipal && <Field label="Principal’s comment"><textarea rows={2} value={principal} onChange={e => setPrincipal(e.target.value)} /></Field>}
      <Field label="Days absent"><input type="number" min={0} value={absent} onChange={e => setAbsent(e.target.value)} /></Field>
    </Modal>
  );
}

/** Printable report card — used by staff and parents. "Save as PDF" comes from the browser's print dialog. */
export function ReportPrint() {
  const { studentId, periodKey } = useParams();
  const { school } = useSchool();
  const [data, setData] = useState<ReportData | null>(null);
  const [missing, setMissing] = useState(false);
  const year = school?.academic_year ?? new Date().getFullYear();

  useEffect(() => {
    if (!school || !studentId || !periodKey) return;
    loadReportData(school.id, [studentId], periodKey, year).then(d => {
      const s = d.students.find((x: Student) => x.id === studentId);
      if (!s) setMissing(true); else setData(d.build(s));
    }).catch(() => setMissing(true));
  }, [school, studentId, periodKey, year]);

  if (missing) return <div className="sch-page"><Empty title="Report not available" /></div>;
  if (!data || !school || !periodKey) return <div className="sch-page"><Loading /></div>;
  return (
    <div className="sch-page">
      <div className="sch-row-between sch-no-print">
        <button className="sch-back" onClick={() => history.back()}><ArrowLeft size={20} /> Back</button>
        <button className="sch-btn sch-btn-primary" onClick={() => window.print()}><Printer size={20} /> Print or save PDF</button>
      </div>
      <ReportCardView school={school} data={data} periodKey={periodKey} year={year} />
    </div>
  );
}
