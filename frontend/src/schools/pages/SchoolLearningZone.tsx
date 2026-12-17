import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Bell, BookOpen, Calendar, CheckCircle2, ClipboardCheck, Clock, Download,
  FileText, Plus, Target, Trash2, Upload,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useSchool } from '../context/SchoolContext';
import {
  checkLandmarkReminders, cohortsForView, formatDate, fullName, loadCohortStudents,
  must, openSchoolFile, supabase, uploadSchoolFile,
} from '../lib/api';
import type {
  Cohort, Landmark, LandmarkAssignment, LandmarkHorizon, LandmarkType, Student,
} from '../lib/types';
import { Badge, Empty, Field, Loading, Modal, PageHeader, useToast } from '../components/ui';

export const HORIZON_LABELS: Record<LandmarkHorizon, string> = {
  week: 'Weekly',
  month: 'Monthly',
  term: 'Term',
  quarter: 'Quarterly',
  semi_annual: 'Semi-Annual',
  year: 'Annual / Year',
};

export const LANDMARK_TYPE_LABELS: Record<LandmarkType, string> = {
  benchmark: 'Benchmark / Goal',
  deadline: 'Deadline',
  submission: 'Submission',
  test: 'Test',
  exam: 'Exam',
  practical: 'Practical / Match',
};

export default function SchoolLearningZone() {
  const { user } = useAuth();
  const { school, view, cohorts, assignments, children, isStaff, isTeacher, isLeader } = useSchool();
  const toast = useToast();
  const [params] = useSearchParams();

  const myCohorts = useMemo(
    () => (isLeader ? cohorts : cohortsForView(view, assignments, cohorts, user?.id)),
    [isLeader, view, assignments, cohorts, user?.id],
  );

  const [selectedCohortId, setSelectedCohortId] = useState<string>(params.get('cohort') ?? myCohorts[0]?.id ?? '');
  const [horizonFilter, setHorizonFilter] = useState<'all' | LandmarkHorizon>('all');
  const [landmarks, setLandmarks] = useState<Landmark[]>([]);
  const [assignmentRows, setAssignmentRows] = useState<LandmarkAssignment[]>([]);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [gradingLandmark, setGradingLandmark] = useState<Landmark | null>(null);

  useEffect(() => {
    if (!selectedCohortId && myCohorts.length > 0 && isStaff) {
      setSelectedCohortId(myCohorts[0].id);
    }
  }, [myCohorts, selectedCohortId, isStaff]);

  const load = useCallback(async () => {
    if (!school || !user) return;
    setLoading(true);
    try {
      let q = supabase.from('sch_landmarks').select('*').eq('school_id', school.id).order('due_date', { ascending: true });
      if (isStaff && selectedCohortId) {
        q = q.eq('cohort_id', selectedCohortId);
      }
      const lmData = (must(await q) ?? []) as Landmark[];
      setLandmarks(lmData);

      if (lmData.length > 0) {
        const ids = lmData.map(l => l.id);
        const asgData = (must(await supabase.from('sch_landmark_assignments').select('*').in('landmark_id', ids)) ?? []) as LandmarkAssignment[];
        setAssignmentRows(asgData);
      } else {
        setAssignmentRows([]);
      }
    } catch (err) {
      toast.error(err);
    } finally {
      setLoading(false);
    }
  }, [school, user, isStaff, selectedCohortId, toast]);

  useEffect(() => { load(); }, [load]);

  const filtered = useMemo(
    () => landmarks.filter(l => horizonFilter === 'all' || l.horizon === horizonFilter),
    [landmarks, horizonFilter],
  );

  const myStudentIds = useMemo(() => new Set(children.map(c => c.id)), [children]);

  const removeLandmark = async (lm: Landmark) => {
    if (!confirm(`Delete syllabus landmark “${lm.title}”?`)) return;
    try {
      must(await supabase.from('sch_landmarks').delete().eq('id', lm.id));
      toast.success('Landmark deleted.');
      load();
    } catch (err) { toast.error(err); }
  };

  return (
    <div className="sch-page">
      <PageHeader
        icon={<Target size={28} />}
        title="Learning Zone"
        subtitle={
          isTeacher
            ? 'Plan your syllabus landmarks (weekly, monthly, term, quarterly, semi-annual, and annual), opt in to reminders, and record student results.'
            : isStaff
              ? 'View syllabus landmarks, reminders and results for your classes. Only the class teacher or coach can change them.'
            : 'View your syllabus landmarks, upcoming dates, and released results from your teacher or coach.'
        }
        actions={isTeacher && myCohorts.length > 0 && (
          <button className="sch-btn sch-btn-primary" onClick={() => setAdding(true)}>
            <Plus size={20} /> Add syllabus landmark
          </button>
        )}
      />

      <div className="sch-toolbar">
        {isStaff && myCohorts.length > 0 && (
          <select
            value={selectedCohortId}
            onChange={e => setSelectedCohortId(e.target.value)}
            style={{ maxWidth: '260px', fontWeight: 600 }}
          >
            <option value="">All my classes / extra-murals</option>
            {myCohorts.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        )}
        <div className="sch-tabs" role="tablist">
          <button className={horizonFilter === 'all' ? 'active' : ''} onClick={() => setHorizonFilter('all')}>All</button>
          {(Object.keys(HORIZON_LABELS) as LandmarkHorizon[]).map(h => (
            <button key={h} className={horizonFilter === h ? 'active' : ''} onClick={() => setHorizonFilter(h)}>
              {HORIZON_LABELS[h]}
            </button>
          ))}
        </div>
      </div>

      {loading ? <Loading /> : filtered.length === 0 ? (
        <Empty
          icon={<BookOpen size={36} />}
          title="No syllabus landmarks yet"
          text={isTeacher ? 'Click “Add syllabus landmark” to schedule weekly, monthly, term, quarterly, semi-annual, or annual goals and assessments.' : isStaff ? 'No syllabus landmarks have been set for this class yet.' : 'Your teacher hasn’t posted any syllabus landmarks for your class yet.'}
        />
      ) : (
        <div className="sch-resource-list">
          {filtered.map(lm => {
            const cohortName = cohorts.find(c => c.id === lm.cohort_id)?.name ?? 'Class';
            const lmAsgs = assignmentRows.filter(a => a.landmark_id === lm.id);
            const myResult = !isStaff
              ? lmAsgs.find(a => myStudentIds.has(a.student_id) && a.released)
              : null;
            const completedCount = lmAsgs.filter(a => a.status === 'completed').length;

            return (
              <article key={lm.id} className="sch-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '1rem', flexWrap: 'wrap' }}>
                  <div style={{ flex: 1, minWidth: '240px' }}>
                    <div className="sch-chips" style={{ marginBottom: '.35rem' }}>
                      <Badge tone="role">{HORIZON_LABELS[lm.horizon]}</Badge>
                      <Badge>{LANDMARK_TYPE_LABELS[lm.landmark_type]}</Badge>
                      <Badge>{cohortName} · {lm.subject}</Badge>
                      {isStaff && lm.reminder_opt_in && (
                        <Badge><Bell size={12} /> Reminder on ({lm.reminder_days_before}d before)</Badge>
                      )}
                    </div>
                    <h3 style={{ margin: '0 0 .25rem', fontSize: '1.12rem' }}>{lm.title}</h3>
                    <div className="sch-muted" style={{ fontSize: '.88rem', display: 'flex', gap: '1rem', flexWrap: 'wrap' }}>
                      {lm.start_date && <span><Calendar size={14} /> Starts: {formatDate(lm.start_date)}</span>}
                      {lm.due_date && <span><Clock size={14} /> Due: {formatDate(lm.due_date)}</span>}
                      {isStaff && <span>Assigned: {lm.assign_all ? 'Whole class' : `${lmAsgs.length} selected student(s)`} · Graded: {completedCount}</span>}
                    </div>
                    {lm.notes && <p style={{ margin: '.55rem 0 0', whiteSpace: 'pre-wrap' }}>{lm.notes}</p>}
                  </div>

                  <div style={{ display: 'flex', gap: '.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
                    {lm.attachment_path && (
                      <button className="sch-btn sch-btn-ghost sch-btn-sm" onClick={() => openSchoolFile(lm.attachment_path!)}>
                        <Download size={16} /> {lm.attachment_name || 'Attachment'}
                      </button>
                    )}
                    {isTeacher && (
                      <>
                        <button className="sch-btn sch-btn-primary sch-btn-sm" onClick={() => setGradingLandmark(lm)}>
                          <ClipboardCheck size={16} /> Results &amp; docs
                        </button>
                        <button className="sch-icon-btn sch-danger" aria-label="Delete landmark" onClick={() => removeLandmark(lm)}>
                          <Trash2 size={18} />
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {/* Student / Parent Released Result Card */}
                {!isStaff && (
                  myResult ? (
                    <div className="sch-inset" style={{ marginTop: '.85rem', borderLeft: '4px solid var(--sch-great)' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '.5rem' }}>
                        <strong style={{ color: 'var(--sch-great)', display: 'flex', alignItems: 'center', gap: '.4rem' }}>
                          <CheckCircle2 size={18} /> Result Released
                          {myResult.result_score !== null && myResult.max_score ? `: ${myResult.result_score} / ${myResult.max_score}` : ''}
                        </strong>
                        {myResult.result_file_path && (
                          <button className="sch-btn sch-btn-ghost sch-btn-sm" onClick={() => openSchoolFile(myResult.result_file_path!)}>
                            <FileText size={15} /> {myResult.result_file_name || 'View supporting document'}
                          </button>
                        )}
                      </div>
                      {myResult.result_text && <p style={{ margin: '.4rem 0 0' }}>{myResult.result_text}</p>}
                    </div>
                  ) : (
                    <p className="sch-muted" style={{ margin: '.65rem 0 0', fontSize: '.86rem' }}>
                      Status: Upcoming / awaiting released result
                    </p>
                  )
                )}
              </article>
            );
          })}
        </div>
      )}

      {adding && school && user && (
        <AddLandmarkModal
          schoolId={school.id}
          teacherId={user.id}
          cohorts={myCohorts}
          defaultCohortId={selectedCohortId || myCohorts[0]?.id || ''}
          onClose={() => setAdding(false)}
          onSaved={async () => {
            setAdding(false);
            await checkLandmarkReminders(school.id);
            await load();
          }}
        />
      )}

      {gradingLandmark && school && (
        <LandmarkResultsModal
          schoolId={school.id}
          landmark={gradingLandmark}
          existingAssignments={assignmentRows.filter(a => a.landmark_id === gradingLandmark.id)}
          onClose={() => setGradingLandmark(null)}
          onSaved={async () => {
            setGradingLandmark(null);
            await load();
          }}
        />
      )}
    </div>
  );
}

function AddLandmarkModal({
  schoolId,
  teacherId,
  cohorts,
  defaultCohortId,
  onClose,
  onSaved,
}: {
  schoolId: string;
  teacherId: string;
  cohorts: Cohort[];
  defaultCohortId: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const [cohortId, setCohortId] = useState(defaultCohortId);
  const selectedCohort = cohorts.find(c => c.id === cohortId);
  const [subject, setSubject] = useState(selectedCohort?.subject || selectedCohort?.sport || '');
  const [horizon, setHorizon] = useState<LandmarkHorizon>('week');
  const [landmarkType, setLandmarkType] = useState<LandmarkType>('benchmark');
  const [title, setTitle] = useState('');
  const [startDate, setStartDate] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [notes, setNotes] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [assignAll, setAssignAll] = useState(true);
  const [students, setStudents] = useState<Student[]>([]);
  const [pickedStudents, setPickedStudents] = useState<Set<string>>(new Set());
  const [reminderOptIn, setReminderOptIn] = useState(true);
  const [reminderDaysBefore, setReminderDaysBefore] = useState(1);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!cohortId) return;
    const c = cohorts.find(x => x.id === cohortId);
    if (c && !subject) setSubject(c.subject || c.sport || c.name);
    loadCohortStudents(cohortId).then(list => {
      setStudents(list);
      setPickedStudents(new Set(list.map(s => s.id)));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cohortId]);

  const save = async () => {
    if (!cohortId) return toast.error('Choose a class or extra-mural.');
    if (!subject.trim()) return toast.error('Specify the subject or activity.');
    if (!title.trim()) return toast.error('Enter a title for this landmark.');
    if (!assignAll && pickedStudents.size === 0) return toast.error('Select at least one student.');

    setBusy(true);
    try {
      let attachPath: string | null = null;
      if (file) {
        attachPath = await uploadSchoolFile(schoolId, file);
      }

      const inserted = must(await supabase.from('sch_landmarks').insert({
        school_id: schoolId,
        cohort_id: cohortId,
        teacher_id: teacherId,
        subject: subject.trim(),
        horizon,
        landmark_type: landmarkType,
        title: title.trim(),
        start_date: startDate || null,
        due_date: dueDate || null,
        notes: notes.trim() || null,
        attachment_path: attachPath,
        attachment_name: file?.name ?? null,
        reminder_opt_in: reminderOptIn,
        reminder_days_before: reminderDaysBefore,
        assign_all: assignAll,
      }).select('id')) as { id: string }[];

      const lmId = inserted[0]?.id;
      const targetStudentIds = assignAll ? students.map(s => s.id) : [...pickedStudents];
      if (lmId && targetStudentIds.length > 0) {
        must(await supabase.from('sch_landmark_assignments').insert(
          targetStudentIds.map(student_id => ({
            landmark_id: lmId,
            student_id,
            status: 'upcoming',
          })),
        ));
      }

      toast.success('Syllabus landmark created.');
      onSaved();
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Add Syllabus Landmark"
      onClose={onClose}
      wide
      footer={(
        <>
          <button className="sch-btn sch-btn-ghost" onClick={onClose}>Cancel</button>
          <button className="sch-btn sch-btn-primary" onClick={save} disabled={busy}>
            {busy ? 'Saving…' : 'Save landmark'}
          </button>
        </>
      )}
    >
      <div className="sch-grid-2">
        <Field label="Class / Extra-Mural">
          <select value={cohortId} onChange={e => setCohortId(e.target.value)}>
            {cohorts.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Field>
        <Field label="Subject / Activity">
          <input value={subject} onChange={e => setSubject(e.target.value)} placeholder="e.g. Mathematics, Geography, Netball" />
        </Field>
      </div>

      <div className="sch-grid-2">
        <Field label="Syllabus Horizon">
          <select value={horizon} onChange={e => setHorizon(e.target.value as LandmarkHorizon)}>
            {(Object.entries(HORIZON_LABELS) as [LandmarkHorizon, string][]).map(([k, v]) => (
              <option key={k} value={k}>{v}</option>
            ))}
          </select>
        </Field>
        <Field label="Landmark Type">
          <select value={landmarkType} onChange={e => setLandmarkType(e.target.value as LandmarkType)}>
            {(Object.entries(LANDMARK_TYPE_LABELS) as [LandmarkType, string][]).map(([k, v]) => (
              <option key={k} value={k}>{v}</option>
            ))}
          </select>
        </Field>
      </div>

      <Field label="Landmark Title">
        <input value={title} onChange={e => setTitle(e.target.value)} placeholder="e.g. Week 3 Fractions Mastery Check or Term 2 Geography Project" />
      </Field>

      <div className="sch-grid-2">
        <Field label="Start Date (optional)">
          <input type="date" value={startDate} onChange={e => setStartDate(e.target.value)} />
        </Field>
        <Field label="Target / Due Date">
          <input type="date" value={dueDate} onChange={e => setDueDate(e.target.value)} />
        </Field>
      </div>

      <Field label="Syllabus Notes / Instructions">
        <textarea rows={3} value={notes} onChange={e => setNotes(e.target.value)} placeholder="Topics covered, instructions, or grading criteria…" />
      </Field>

      <Field label="Supporting Document (optional)">
        <input type="file" onChange={e => setFile(e.target.files?.[0] ?? null)} />
      </Field>

      <div className="sch-inset">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '.5rem' }}>
          <strong><Bell size={16} /> Automated Reminder</strong>
          <label className="sch-check-inline">
            <input type="checkbox" checked={reminderOptIn} onChange={e => setReminderOptIn(e.target.checked)} />
            <span>Remind me via platform notification</span>
          </label>
        </div>
        {reminderOptIn && (
          <div style={{ marginTop: '.5rem', maxWidth: '240px' }}>
            <Field label="When to notify me">
              <select value={reminderDaysBefore} onChange={e => setReminderDaysBefore(Number(e.target.value))}>
                <option value={0}>On the due date</option>
                <option value={1}>1 day before</option>
                <option value={2}>2 days before</option>
                <option value={3}>3 days before</option>
                <option value={7}>1 week before</option>
              </select>
            </Field>
          </div>
        )}
      </div>

      <div className="sch-inset">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '.5rem' }}>
          <strong>Assign Students ({students.length} in class)</strong>
          <label className="sch-check-inline">
            <input type="checkbox" checked={assignAll} onChange={e => setAssignAll(e.target.checked)} />
            <span>Assign to entire class</span>
          </label>
        </div>
        {!assignAll && (
          <div className="sch-pick-list">
            {students.map(s => (
              <label key={s.id} className={`sch-pick ${pickedStudents.has(s.id) ? 'active' : ''}`}>
                <input
                  type="checkbox"
                  checked={pickedStudents.has(s.id)}
                  onChange={() => setPickedStudents(prev => {
                    const next = new Set(prev);
                    if (next.has(s.id)) next.delete(s.id); else next.add(s.id);
                    return next;
                  })}
                />
                {fullName(s)}
              </label>
            ))}
          </div>
        )}
      </div>
    </Modal>
  );
}

function LandmarkResultsModal({
  schoolId,
  landmark,
  existingAssignments,
  onClose,
  onSaved,
}: {
  schoolId: string;
  landmark: Landmark;
  existingAssignments: LandmarkAssignment[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const [students, setStudents] = useState<Student[]>([]);
  const [maxScore, setMaxScore] = useState<number>(existingAssignments[0]?.max_score ?? 100);
  const [drafts, setDrafts] = useState<Record<string, {
    score: string;
    text: string;
    file_path: string | null;
    file_name: string | null;
    released: boolean;
  }>>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    loadCohortStudents(landmark.cohort_id).then(list => {
      const assignedIds = new Set(existingAssignments.map(a => a.student_id));
      const relevant = landmark.assign_all ? list : list.filter(s => assignedIds.has(s.id));
      setStudents(relevant);
      const map: typeof drafts = {};
      for (const s of relevant) {
        const ex = existingAssignments.find(a => a.student_id === s.id);
        map[s.id] = {
          score: ex?.result_score !== null && ex?.result_score !== undefined ? String(ex.result_score) : '',
          text: ex?.result_text ?? '',
          file_path: ex?.result_file_path ?? null,
          file_name: ex?.result_file_name ?? null,
          released: ex?.released ?? true,
        };
      }
      setDrafts(map);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [landmark.id]);

  const handleAttachDoc = async (studentId: string, file: File | null) => {
    if (!file) return;
    try {
      const path = await uploadSchoolFile(schoolId, file);
      setDrafts(prev => ({
        ...prev,
        [studentId]: { ...prev[studentId], file_path: path, file_name: file.name },
      }));
      toast.success(`Attached ${file.name}.`);
    } catch (err) {
      toast.error(err);
    }
  };

  const saveAll = async (releaseAll: boolean) => {
    setBusy(true);
    try {
      const rows = students.map(s => {
        const d = drafts[s.id] ?? { score: '', text: '', file_path: null, file_name: null, released: false };
        const hasResult = d.score.trim() !== '' || d.text.trim() !== '' || !!d.file_path;
        return {
          landmark_id: landmark.id,
          student_id: s.id,
          status: hasResult ? 'completed' : 'upcoming',
          result_score: d.score.trim() !== '' ? Number(d.score) : null,
          max_score: maxScore || 100,
          result_text: d.text.trim() || null,
          result_file_path: d.file_path,
          result_file_name: d.file_name,
          released: releaseAll ? hasResult : d.released,
          updated_at: new Date().toISOString(),
        };
      });
      if (rows.length > 0) {
        must(await supabase.from('sch_landmark_assignments').upsert(rows, { onConflict: 'landmark_id,student_id' }));
      }
      toast.success(releaseAll ? 'Results saved and released to students & parents.' : 'Results draft saved.');
      onSaved();
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title={`Results & Supporting Docs — ${landmark.title}`}
      onClose={onClose}
      wide
      footer={(
        <>
          <button className="sch-btn sch-btn-ghost" onClick={onClose}>Cancel</button>
          <button className="sch-btn sch-btn-ghost" onClick={() => saveAll(false)} disabled={busy}>Save draft</button>
          <button className="sch-btn sch-btn-primary" onClick={() => saveAll(true)} disabled={busy}>
            {busy ? 'Saving…' : 'Save & release results'}
          </button>
        </>
      )}
    >
      <div style={{ maxWidth: '200px', marginBottom: '.75rem' }}>
        <Field label="Max Score">
          <input type="number" min={1} value={maxScore} onChange={e => setMaxScore(Number(e.target.value) || 100)} />
        </Field>
      </div>

      {students.length === 0 ? (
        <p className="sch-muted">No students enrolled in this class yet.</p>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '.65rem' }}>
          {students.map(s => {
            const d = drafts[s.id] ?? { score: '', text: '', file_path: null, file_name: null, released: true };
            return (
              <div key={s.id} className="sch-inset" style={{ marginTop: 0 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '.5rem', flexWrap: 'wrap', marginBottom: '.45rem' }}>
                  <strong>{fullName(s)}</strong>
                  <div style={{ display: 'flex', gap: '.5rem', alignItems: 'center' }}>
                    <input
                      type="number"
                      placeholder={`Score / ${maxScore}`}
                      value={d.score}
                      onChange={e => setDrafts(prev => ({ ...prev, [s.id]: { ...d, score: e.target.value } }))}
                      style={{ width: '120px' }}
                    />
                    <label className="sch-btn sch-btn-ghost sch-btn-sm" style={{ cursor: 'pointer' }}>
                      <Upload size={14} /> {d.file_name ? d.file_name.slice(0, 18) : 'Attach doc'}
                      <input type="file" hidden onChange={e => handleAttachDoc(s.id, e.target.files?.[0] ?? null)} />
                    </label>
                  </div>
                </div>
                <input
                  placeholder="Feedback / outcome comment…"
                  value={d.text}
                  onChange={e => setDrafts(prev => ({ ...prev, [s.id]: { ...d, text: e.target.value } }))}
                />
              </div>
            );
          })}
        </div>
      )}
    </Modal>
  );
}
