import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft, Award, BookOpen, Calendar, ChevronRight, Edit3, FolderOpen,
  Plus, School as SchoolIcon, Target, Trash2, Trophy, Upload, UserPlus, Users,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useSchool } from '../context/SchoolContext';
import {
  ROLE_LABELS, addLibraryStudentToClass, cohortsForView, createSchoolAccount, enrollStudentWithAccount,
  fullName, generatePassword, initials, loadAssignments, loadCohortStudents,
  loadMembers, managesCohort, teachesCohort, must, supabase, toggleStudentClassRep, uploadSchoolPhoto,
} from '../lib/api';
import { gradesForPhase } from '../lib/grades';
import type {
  AccountCredentials, Cohort, Member, RoleAssignment, ScheduleSlot, Student, TeamGender,
} from '../lib/types';
import CredentialsShareModal from '../components/CredentialsShareModal';
import { Badge, Empty, Field, Loading, Modal, PageHeader, useToast } from '../components/ui';

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export default function Cohorts() {
  const { user } = useAuth();
  const { school, view, assignments, cohorts, refresh } = useSchool();
  const [adding, setAdding] = useState<'class' | 'team' | null>(null);
  const [createdCreds, setCreatedCreds] = useState<AccountCredentials | null>(null);

  const isLeaderView = view === 'leader';
  const visible = isLeaderView ? cohorts : cohortsForView(view, assignments, cohorts, user?.id);
  const classes = visible.filter(c => c.kind === 'class');
  const teams = visible.filter(c => c.kind === 'team');
  const showClasses = view !== 'coach';
  const showTeams = view !== 'teacher';

  const title = view === 'teacher' ? 'My Classes' : view === 'coach' ? 'My Extra-Murals' : 'Classes & Extra-Murals';

  return (
    <div className="sch-page">
      <PageHeader
        icon={<SchoolIcon size={28} />}
        title={title}
        subtitle={
          isLeaderView
            ? `Manage grades (${school?.school_phase === 'high' ? 'Grades 8–12' : 'Grades 000–7'}), classes (by grade or subject), extra-murals, teachers, coaches, and schedules.`
            : 'Open a class or extra-mural to manage your class list, assign Class Representatives, and view schedules.'
        }
        actions={isLeaderView && (
          <>
            <button className="sch-btn sch-btn-primary" onClick={() => setAdding('class')}><Plus size={20} /> Add class</button>
            <button className="sch-btn sch-btn-ghost" onClick={() => setAdding('team')}><Plus size={20} /> Add extra-mural</button>
          </>
        )}
      />

      {showClasses && (
        <>
          <h2 className="sch-section-title"><BookOpen size={22} /> Classes ({classes.length})</h2>
          {classes.length === 0 ? (
            <Empty
              title="No classes set up yet"
              text={isLeaderView ? 'Add your first class (e.g. “Grade 1A” or “Grade 1 Geography”) and assign its teacher.' : 'You haven’t been assigned to a class yet.'}
            />
          ) : (
            <div className="sch-card-grid">
              {classes.map(c => <CohortCard key={c.id} c={c} />)}
            </div>
          )}
        </>
      )}

      {showTeams && (
        <>
          <h2 className="sch-section-title"><Trophy size={22} /> Extra-Murals ({teams.length})</h2>
          {teams.length === 0 ? (
            <Empty
              title="No extra-murals yet"
              text={isLeaderView ? 'Add an extra-mural activity and assign a coach.' : 'You haven’t been assigned to an extra-mural yet.'}
            />
          ) : (
            <div className="sch-card-grid">
              {teams.map(c => <CohortCard key={c.id} c={c} />)}
            </div>
          )}
        </>
      )}

      {adding && school && (
        <CohortFormModal
          kind={adding}
          schoolId={school.id}
          onClose={() => setAdding(null)}
          onSaved={async (creds) => {
            setAdding(null);
            await refresh();
            if (creds) setCreatedCreds(creds);
          }}
        />
      )}

      {createdCreds && school && (
        <CredentialsShareModal
          credentials={createdCreds}
          schoolId={school.id}
          schoolName={school.name}
          onClose={() => setCreatedCreds(null)}
        />
      )}
    </div>
  );
}

function CohortCard({ c }: { c: Cohort }) {
  return (
    <Link to={`/app/cohorts/${c.id}`} className="sch-card sch-cohort-card">
      {c.kind === 'class' ? <BookOpen size={26} /> : <Trophy size={26} />}
      <strong>{c.name}</strong>
      <small>
        {c.kind === 'class'
          ? [c.grade, c.subject].filter(Boolean).join(' · ') || 'Class'
          : [c.sport, c.grade || c.age_group, c.gender].filter(Boolean).join(' · ')}
      </small>
      {(c.schedules?.length ?? 0) > 0 && (
        <small className="sch-muted">{c.schedules.length} schedule slot{c.schedules.length === 1 ? '' : 's'}</small>
      )}
      <ChevronRight size={20} className="sch-card-chevron" />
    </Link>
  );
}

function CohortFormModal({
  kind,
  schoolId,
  existing,
  onClose,
  onSaved,
}: {
  kind: 'class' | 'team';
  schoolId: string;
  existing?: Cohort;
  onClose: () => void;
  onSaved: (creds: AccountCredentials | null) => void;
}) {
  const { school } = useSchool();
  const toast = useToast();
  const phaseGrades = gradesForPhase(school?.school_phase);

  const [grade, setGrade] = useState(existing?.grade ?? phaseGrades[0] ?? 'Grade 1');
  const [name, setName] = useState(existing?.name ?? '');
  const [subject, setSubject] = useState(existing?.subject ?? '');
  const [gender, setGender] = useState<TeamGender>(existing?.gender ?? 'mixed');
  const [schedules, setSchedules] = useState<ScheduleSlot[]>(existing?.schedules ?? []);

  // Teacher / Coach assignment: pick existing staff OR create new with headshot & auto-credentials
  const [staffMembers, setStaffMembers] = useState<Member[]>([]);
  const [assignMode, setAssignMode] = useState<'existing' | 'new'>(existing?.teacher_id ? 'existing' : 'new');
  const [selectedTeacherId, setSelectedTeacherId] = useState(existing?.teacher_id ?? '');

  const [tFirst, setTFirst] = useState('');
  const [tLast, setTLast] = useState('');
  const [tEmail, setTEmail] = useState('');
  const [tPhone, setTPhone] = useState('');
  const [tPhotoUrl, setTPhotoUrl] = useState<string | null>(null);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    Promise.all([loadMembers(schoolId), loadAssignments(schoolId)]).then(([mList, rList]) => {
      const targetRole = kind === 'class' ? 'teacher' : 'coach';
      const matchingIds = new Set(rList.filter(r => r.role === targetRole || r.role === 'super_admin' || r.role === 'admin').map(r => r.user_id));
      const candidates = mList.filter(m => matchingIds.has(m.user_id));
      setStaffMembers(candidates);
      if (!existing && candidates.length > 0 && !selectedTeacherId) {
        setSelectedTeacherId(candidates[0].user_id);
      }
    });
  }, [schoolId, kind, existing, selectedTeacherId]);

  const handlePhoto = async (file: File | null) => {
    if (!file) return;
    setUploadingPhoto(true);
    try {
      const url = await uploadSchoolPhoto(schoolId, file);
      setTPhotoUrl(url);
      toast.success('Headshot uploaded.');
    } catch (err) {
      toast.error(err);
    } finally {
      setUploadingPhoto(false);
    }
  };

  const addScheduleSlot = () => {
    setSchedules(prev => [...prev, { day: 'Monday', start_time: '08:00', end_time: '09:00', venue: '' }]);
  };

  const save = async () => {
    if (!name.trim()) {
      return toast.error(kind === 'class' ? 'Enter a class name (e.g. Grade 1A or Grade 1 Geography).' : 'Enter the extra-mural activity name.');
    }

    setBusy(true);
    let generatedCreds: AccountCredentials | null = null;
    try {
      let assignedUid: string | null = assignMode === 'existing' ? (selectedTeacherId || null) : null;

      if (assignMode === 'new' && (tFirst.trim() || tLast.trim())) {
        if (!tFirst.trim() || !tLast.trim()) {
          setBusy(false);
          return toast.error(`Enter both Name and Surname for the ${kind === 'class' ? 'teacher' : 'coach'}.`);
        }
        const pw = generatePassword();
        const role = kind === 'class' ? 'teacher' : 'coach';
        const created = await createSchoolAccount({
          school_id: schoolId,
          full_name: `${tFirst.trim()} ${tLast.trim()}`,
          first_name: tFirst.trim(),
          last_name: tLast.trim(),
          username: '',
          password: pw,
          email: tEmail.trim() || null,
          phone: tPhone.trim() || null,
          avatar_url: tPhotoUrl,
          role,
          member_title: role,
          must_reset_password: true,
          grade: grade || null,
          sport: kind === 'team' ? name.trim() : null,
          subject: subject.trim() || null,
        });
        assignedUid = created.user_id;
        generatedCreds = {
          full_name: created.full_name,
          username: created.username,
          password: pw,
          email: created.email,
          phone: created.phone,
          roleLabel: `${ROLE_LABELS[role]} (${name.trim()})`,
        };
      }

      const payload: Record<string, unknown> = kind === 'class'
        ? {
            school_id: schoolId,
            kind: 'class' as const,
            name: name.trim(),
            grade: grade || null,
            class_label: name.trim(),
            subject: subject.trim() || null,
            teacher_id: assignedUid,
            schedules,
          }
        : {
            school_id: schoolId,
            kind: 'team' as const,
            name: name.trim(),
            sport: name.trim(),
            grade: grade === 'All Grades' ? null : grade,
            age_group: grade,
            gender,
            teacher_id: assignedUid,
            schedules,
          };

      let cohortId = existing?.id;
      if (existing) {
        must(await supabase.from('sch_cohorts').update(payload).eq('id', existing.id));
      } else {
        const inserted = must(await supabase.from('sch_cohorts').insert(payload).select('id')) as { id: string }[];
        cohortId = inserted[0]?.id;
      }

      if (assignedUid && cohortId) {
        const role = kind === 'class' ? 'teacher' : 'coach';
        const { data: existingRole } = await supabase
          .from('sch_role_assignments')
          .select('id')
          .eq('school_id', schoolId)
          .eq('user_id', assignedUid)
          .eq('role', role)
          .eq('cohort_id', cohortId)
          .maybeSingle();
        if (!existingRole) {
          await supabase.from('sch_role_assignments').insert({
            school_id: schoolId,
            user_id: assignedUid,
            role,
            cohort_id: cohortId,
            grade: grade === 'All Grades' ? null : grade,
            sport: kind === 'team' ? name.trim() : null,
            subject: subject.trim() || null,
          });
        }
      }

      toast.success(existing ? 'Details updated.' : kind === 'class' ? 'Class created.' : 'Extra-mural created.');
      onSaved(generatedCreds);
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  };

  const roleWord = kind === 'class' ? 'Teacher' : 'Coach';

  return (
    <Modal
      title={existing ? `Edit ${existing.name}` : kind === 'class' ? 'Add a Class' : 'Add an Extra-Mural'}
      onClose={onClose}
      wide
      footer={(
        <>
          <button className="sch-btn sch-btn-ghost" onClick={onClose}>Cancel</button>
          <button className="sch-btn sch-btn-primary" onClick={save} disabled={busy}>
            {busy ? 'Saving…' : existing ? 'Save changes' : kind === 'class' ? 'Create class' : 'Create extra-mural'}
          </button>
        </>
      )}
    >
      {kind === 'class' ? (
        <>
          <div className="sch-grid-2">
            <Field label="Grade">
              <select value={grade} onChange={e => setGrade(e.target.value)}>
                {phaseGrades.map(g => <option key={g} value={g}>{g}</option>)}
              </select>
            </Field>
            <Field label="Class Name" hint="By grade section OR subject (e.g. Grade 1A or Grade 1 Geography).">
              <input value={name} onChange={e => setName(e.target.value)} placeholder={`e.g. ${grade}A or ${grade} Geography`} />
            </Field>
          </div>
          <Field label="Subject (optional)" hint="Fill in if this class is dedicated to a specific subject.">
            <input value={subject} onChange={e => setSubject(e.target.value)} placeholder="e.g. Geography, Mathematics…" />
          </Field>
        </>
      ) : (
        <div className="sch-grid-3">
          <Field label="Extra-Mural Name">
            <input value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Netball, Chess, Rugby" />
          </Field>
          <Field label="Grade">
            <select value={grade} onChange={e => setGrade(e.target.value)}>
              <option value="All Grades">All Grades</option>
              {phaseGrades.map(g => <option key={g} value={g}>{g}</option>)}
            </select>
          </Field>
          <Field label="Gender">
            <select value={gender} onChange={e => setGender(e.target.value as TeamGender)}>
              <option value="mixed">Mixed</option>
              <option value="boys">Boys</option>
              <option value="girls">Girls</option>
            </select>
          </Field>
        </div>
      )}

      <h3 className="sch-subhead">Assigned {roleWord}</h3>
      <div className="sch-tabs" style={{ marginBottom: '.75rem' }}>
        <button type="button" className={assignMode === 'new' ? 'active' : ''} onClick={() => setAssignMode('new')}>
          Create new {roleWord.toLowerCase()} account
        </button>
        <button type="button" className={assignMode === 'existing' ? 'active' : ''} onClick={() => setAssignMode('existing')}>
          Choose existing ({staffMembers.length})
        </button>
      </div>

      {assignMode === 'existing' ? (
        <Field label={`Select ${roleWord}`}>
          <select value={selectedTeacherId} onChange={e => setSelectedTeacherId(e.target.value)}>
            <option value="">— Unassigned —</option>
            {staffMembers.map(m => (
              <option key={m.user_id} value={m.user_id}>{m.full_name} {m.email ? `(${m.email})` : ''}</option>
            ))}
          </select>
        </Field>
      ) : (
        <div className="sch-inset" style={{ marginTop: 0 }}>
          <p className="sch-muted" style={{ marginTop: 0 }}>
            Creates a username and temporary password automatically for this {roleWord.toLowerCase()} to share with them.
          </p>
          <div className="sch-photo-picker" style={{ marginBottom: '.65rem' }}>
            <div className="sch-photo-circle">
              {tPhotoUrl ? <img src={tPhotoUrl} alt="" /> : <Users size={22} />}
            </div>
            <label className="sch-btn sch-btn-ghost sch-btn-sm" style={{ cursor: 'pointer' }}>
              <Upload size={15} /> {uploadingPhoto ? 'Uploading…' : tPhotoUrl ? 'Change headshot' : `Upload ${roleWord.toLowerCase()} headshot`}
              <input type="file" accept="image/*" hidden disabled={uploadingPhoto} onChange={e => handlePhoto(e.target.files?.[0] ?? null)} />
            </label>
          </div>
          <div className="sch-grid-2">
            <Field label={`${roleWord} Name`}><input value={tFirst} onChange={e => setTFirst(e.target.value)} placeholder="First name" /></Field>
            <Field label={`${roleWord} Surname`}><input value={tLast} onChange={e => setTLast(e.target.value)} placeholder="Surname" /></Field>
            <Field label={kind === 'class' ? 'School Email Address' : 'Email Address (optional)'}>
              <input type="email" value={tEmail} onChange={e => setTEmail(e.target.value)} placeholder="teacher@school.edu.za" />
            </Field>
            <Field label="Phone Number"><input type="tel" value={tPhone} onChange={e => setTPhone(e.target.value)} placeholder="082 000 0000" /></Field>
          </div>
        </div>
      )}

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '1rem' }}>
        <h3 className="sch-subhead" style={{ margin: 0 }}><Calendar size={18} /> Schedule ({schedules.length})</h3>
        <button type="button" className="sch-btn sch-btn-ghost sch-btn-sm" onClick={addScheduleSlot}>
          <Plus size={15} /> Add time slot
        </button>
      </div>
      {schedules.map((slot, idx) => (
        <div key={idx} className="sch-grid-4" style={{ marginTop: '.5rem', alignItems: 'end' }}>
          <Field label="Day">
            <select value={slot.day} onChange={e => setSchedules(prev => prev.map((s, i) => i === idx ? { ...s, day: e.target.value } : s))}>
              {DAYS.map(d => <option key={d} value={d}>{d}</option>)}
            </select>
          </Field>
          <Field label="Start">
            <input type="time" value={slot.start_time} onChange={e => setSchedules(prev => prev.map((s, i) => i === idx ? { ...s, start_time: e.target.value } : s))} />
          </Field>
          <Field label="End">
            <input type="time" value={slot.end_time} onChange={e => setSchedules(prev => prev.map((s, i) => i === idx ? { ...s, end_time: e.target.value } : s))} />
          </Field>
          <div style={{ display: 'flex', gap: '.35rem', alignItems: 'center', marginBottom: '.85rem' }}>
            <input placeholder="Room / Field" value={slot.venue ?? ''} onChange={e => setSchedules(prev => prev.map((s, i) => i === idx ? { ...s, venue: e.target.value } : s))} />
            <button type="button" className="sch-icon-btn sch-danger" onClick={() => setSchedules(prev => prev.filter((_, i) => i !== idx))}><Trash2 size={16} /></button>
          </div>
        </div>
      ))}
    </Modal>
  );
}

export function CohortDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { school, cohorts, assignments, isLeader, refresh } = useSchool();
  const toast = useToast();
  const cohort = cohorts.find(c => c.id === id);
  const teachesThis = !!cohort && teachesCohort(assignments, cohort, user?.id);

  const [students, setStudents] = useState<Student[]>([]);
  const [assignedMember, setAssignedMember] = useState<Member | null>(null);
  const [staff, setStaff] = useState<{ member: Member; role: RoleAssignment }[]>([]);
  const [loading, setLoading] = useState(true);
  const [enrolling, setEnrolling] = useState(false);
  const [editingCohort, setEditingCohort] = useState(false);
  const [sharedCreds, setSharedCreds] = useState<{ primary: AccountCredentials; extra?: AccountCredentials[] } | null>(null);

  const canManage = !!cohort && (isLeader || managesCohort(assignments, cohort, user?.id));

  const load = useCallback(async () => {
    if (!cohort || !school) return;
    setLoading(true);
    const [s, m, r] = await Promise.all([
      loadCohortStudents(cohort.id),
      loadMembers(school.id),
      loadAssignments(school.id),
    ]);
    setStudents(s);
    setAssignedMember(cohort.teacher_id ? (m.find(x => x.user_id === cohort.teacher_id) ?? null) : null);
    setStaff(
      r.filter(a => ['teacher', 'coach'].includes(a.role) && (
        a.cohort_id === cohort.id
        || (!a.cohort_id && cohort.kind === 'class' && a.grade && a.grade === cohort.grade)
        || (!a.cohort_id && cohort.kind === 'team' && a.sport && a.sport === cohort.sport)
      ))
        .map(a => ({ member: m.find(x => x.user_id === a.user_id)!, role: a }))
        .filter(x => x.member),
    );
    setLoading(false);
  }, [cohort, school]);

  useEffect(() => { load(); }, [load]);

  if (!cohort) {
    return (
      <div className="sch-page">
        <Empty title="Class or extra-mural not found" action={<Link className="sch-btn sch-btn-ghost" to="/app/cohorts">Back</Link>} />
      </div>
    );
  }

  const handleToggleRep = async (s: Student, field: 'is_student_rep' | 'is_parent_rep', nextVal: boolean) => {
    if (!school) return;
    try {
      await toggleStudentClassRep(s.id, {
        school_id: school.id,
        cohort_id: cohort.id,
        [field]: nextVal,
      });
      toast.success(nextVal ? 'Class Representative role assigned.' : 'Class Representative role removed.');
      await load();
    } catch (err) {
      toast.error(err);
    }
  };

  const removeStudent = async (s: Student) => {
    if (!confirm(`Remove ${fullName(s)} from ${cohort.name}?`)) return;
    try {
      must(await supabase.from('sch_cohort_students').delete().eq('cohort_id', cohort.id).eq('student_id', s.id));
      toast.success(`${fullName(s)} removed from ${cohort.name}.`);
      load();
    } catch (err) { toast.error(err); }
  };

  const deleteCohort = async () => {
    if (!confirm(`Delete ${cohort.name}?`)) return;
    try {
      must(await supabase.from('sch_cohorts').delete().eq('id', cohort.id));
      toast.success(`${cohort.name} deleted.`);
      await refresh();
      navigate('/app/cohorts');
    } catch (err) { toast.error(err); }
  };

  return (
    <div className="sch-page">
      <Link to="/app/cohorts" className="sch-back"><ArrowLeft size={20} /> Back to {cohort.kind === 'class' ? 'classes' : 'extra-murals'}</Link>
      <PageHeader
        icon={cohort.kind === 'class' ? <BookOpen size={28} /> : <Trophy size={28} />}
        title={cohort.name}
        subtitle={
          cohort.kind === 'class'
            ? [cohort.grade, cohort.subject].filter(Boolean).join(' · ') || 'Class'
            : [cohort.sport, cohort.grade || cohort.age_group, cohort.gender].filter(Boolean).join(' · ')
        }
        actions={
          <div style={{ display: 'flex', gap: '.5rem', flexWrap: 'wrap' }}>
            {isLeader && (
              <button className="sch-btn sch-btn-ghost" onClick={() => setEditingCohort(true)}>
                <Edit3 size={18} /> Edit {cohort.kind === 'class' ? 'class' : 'extra-mural'}
              </button>
            )}
            {canManage && (
              <button className="sch-btn sch-btn-primary" onClick={() => setEnrolling(true)}>
                <UserPlus size={20} /> Add student to class list
              </button>
            )}
          </div>
        }
      />

      <div className="sch-tiles sch-tiles-compact">
        <Link to={`/app/learning-zone?cohort=${cohort.id}`} className="sch-tile">
          <Target size={26} />
          <span>Learning Zone Syllabus</span>
        </Link>
        {teachesThis && (
          <>
            <Link to={`/app/resources?add=1&cohort=${cohort.id}`} className="sch-tile">
              <FolderOpen size={26} />
              <span>Share Resources</span>
            </Link>
            <Link to={`/app/teachers-room?cohort=${cohort.id}`} className="sch-tile">
              <BookOpen size={26} />
              <span>{cohort.kind === 'team' ? 'Coach’s Room' : 'Teacher’s Room'}</span>
            </Link>
          </>
        )}
      </div>

      <div className="sch-home-columns">
        <section className="sch-card">
          <h2 className="sch-card-title"><Users size={22} /> Class List ({students.length})</h2>
          <p className="sch-muted" style={{ marginTop: '-.35rem' }}>
            Assign a <strong>Class Representative</strong> (Student and/or Parent) so they can message the {cohort.kind === 'class' ? 'teacher' : 'coach'} directly.
          </p>
          {loading ? <Loading /> : students.length === 0 ? (
            <p className="sch-muted">No students added yet. Click “Add student to class list” above.</p>
          ) : (
            <ul className="sch-list">
              {students.map((s, i) => (
                <li key={s.id} className="sch-list-row" style={{ alignItems: 'flex-start' }}>
                  <span className="sch-num">{i + 1}</span>
                  <div className="sch-list-main">
                    <div style={{ display: 'flex', alignItems: 'center', gap: '.45rem', flexWrap: 'wrap' }}>
                      <strong>{fullName(s)}</strong>
                      {s.age ? <small className="sch-muted">Age {s.age}</small> : null}
                      {s.sex ? <small className="sch-muted">· {s.sex}</small> : null}
                      <Badge>{s.account_holder_title === 'parent' ? 'Parent Account' : 'Student Account'}</Badge>
                      {s.is_student_rep && <Badge tone="role"><Award size={13} /> Student Class Rep</Badge>}
                      {s.is_parent_rep && <Badge tone="role"><Award size={13} /> Parent Class Rep</Badge>}
                    </div>
                    {(s.parent_first_name || s.parent_last_name || s.parent_phone || s.parent_email) && (
                      <small className="sch-muted" style={{ display: 'block', marginTop: '.2rem' }}>
                        Parent: {[s.parent_first_name, s.parent_last_name].filter(Boolean).join(' ') || '—'}
                        {s.parent_phone ? ` · ${s.parent_phone}` : ''}
                        {s.parent_email ? ` · ${s.parent_email}` : ''}
                      </small>
                    )}
                    {canManage && (
                      <div style={{ display: 'flex', gap: '.4rem', flexWrap: 'wrap', marginTop: '.4rem' }}>
                        {s.user_id && (
                          <button
                            type="button"
                            className={`sch-btn sch-btn-sm ${s.is_student_rep ? 'sch-btn-primary' : 'sch-btn-ghost'}`}
                            onClick={() => handleToggleRep(s, 'is_student_rep', !s.is_student_rep)}
                          >
                            <Award size={14} /> {s.is_student_rep ? 'Student Rep ✓' : 'Make Student Rep'}
                          </button>
                        )}
                        {s.parent_user_id && (
                          <button
                            type="button"
                            className={`sch-btn sch-btn-sm ${s.is_parent_rep ? 'sch-btn-primary' : 'sch-btn-ghost'}`}
                            onClick={() => handleToggleRep(s, 'is_parent_rep', !s.is_parent_rep)}
                          >
                            <Award size={14} /> {s.is_parent_rep ? 'Parent Rep ✓' : 'Make Parent Rep'}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                  {canManage && (
                    <button className="sch-icon-btn" aria-label={`Remove ${fullName(s)}`} onClick={() => removeStudent(s)}>
                      <Trash2 size={18} />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>

        <div>
          <section className="sch-card" style={{ marginBottom: '1rem' }}>
            <h2 className="sch-card-title">{cohort.kind === 'class' ? 'Assigned Teacher' : 'Assigned Coach'}</h2>
            {assignedMember ? (
              <div style={{ display: 'flex', gap: '.75rem', alignItems: 'center' }}>
                <span className="sch-avatar">
                  {assignedMember.avatar_url
                    ? <img src={assignedMember.avatar_url} alt="" style={{ width: '100%', height: '100%', borderRadius: '50%', objectFit: 'cover' }} />
                    : initials(assignedMember.full_name)}
                </span>
                <div>
                  <strong>{assignedMember.full_name}</strong>
                  <div className="sch-muted" style={{ fontSize: '.86rem' }}>
                    {assignedMember.email || ''}{assignedMember.phone ? ` · ${assignedMember.phone}` : ''}
                  </div>
                </div>
              </div>
            ) : staff.length > 0 ? (
              <ul className="sch-list">
                {staff.map(({ member, role }) => (
                  <li key={role.id} className="sch-list-row">
                    <span className="sch-list-main"><strong>{member.full_name}</strong><small>{ROLE_LABELS[role.role]}</small></span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="sch-muted">No {cohort.kind === 'class' ? 'teacher' : 'coach'} assigned yet.</p>
            )}
          </section>

          <section className="sch-card">
            <h2 className="sch-card-title"><Calendar size={20} /> Schedule</h2>
            {(!cohort.schedules || cohort.schedules.length === 0) ? (
              <p className="sch-muted">No schedule slots added yet.</p>
            ) : (
              <ul className="sch-list">
                {cohort.schedules.map((slot, idx) => (
                  <li key={idx} className="sch-list-row">
                    <span className="sch-list-main">
                      <strong>{slot.day}</strong>
                      <small>{slot.start_time} – {slot.end_time}{slot.venue ? ` · ${slot.venue}` : ''}</small>
                    </span>
                  </li>
                ))}
              </ul>
            )}

            {isLeader && (
              <button className="sch-link-btn sch-danger" style={{ marginTop: '1rem' }} onClick={deleteCohort}>
                Delete this {cohort.kind === 'class' ? 'class' : 'extra-mural'}
              </button>
            )}
          </section>
        </div>
      </div>

      {enrolling && school && (
        <EnrollStudentModal
          cohort={cohort}
          schoolId={school.id}
          currentStudents={students}
          onClose={() => setEnrolling(false)}
          onSaved={async (creds) => {
            setEnrolling(false);
            await load();
            if (creds) setSharedCreds(creds);
          }}
        />
      )}

      {editingCohort && school && (
        <CohortFormModal
          kind={cohort.kind}
          schoolId={school.id}
          existing={cohort}
          onClose={() => setEditingCohort(false)}
          onSaved={async (creds) => {
            setEditingCohort(false);
            await refresh();
            await load();
            if (creds) setSharedCreds({ primary: creds });
          }}
        />
      )}

      {sharedCreds && school && (
        <CredentialsShareModal
          credentials={sharedCreds.primary}
          extraAccounts={sharedCreds.extra}
          schoolId={school.id}
          schoolName={school.name}
          onClose={() => setSharedCreds(null)}
        />
      )}
    </div>
  );
}

function EnrollStudentModal({
  cohort,
  schoolId,
  currentStudents,
  onClose,
  onSaved,
}: {
  cohort: Cohort;
  schoolId: string;
  currentStudents: Student[];
  onClose: () => void;
  onSaved: (creds: { primary: AccountCredentials; extra?: AccountCredentials[] } | null) => void;
}) {
  const toast = useToast();
  const [tab, setTab] = useState<'new' | 'existing'>('new');

  // New student + parent details
  const [firstName, setFirstName] = useState('');
  const [middleName, setMiddleName] = useState('');
  const [lastName, setLastName] = useState('');
  const [age, setAge] = useState('');
  const [sex, setSex] = useState('Female');
  const [parentFirst, setParentFirst] = useState('');
  const [parentLast, setParentLast] = useState('');
  const [parentPhone, setParentPhone] = useState('');
  const [parentEmail, setParentEmail] = useState('');
  const [accountTitle, setAccountTitle] = useState<'student' | 'parent'>('student');
  const [alsoCreateParent, setAlsoCreateParent] = useState(true);
  const [isStudentRep, setIsStudentRep] = useState(false);
  const [isParentRep, setIsParentRep] = useState(false);

  // Existing school roll picker
  const [roll, setRoll] = useState<Student[]>([]);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    supabase.from('sch_students').select('*').eq('school_id', schoolId).order('last_name')
      .then(({ data }) => setRoll((data ?? []) as Student[]));
  }, [schoolId]);

  const available = roll.filter(
    s => !currentStudents.some(c => c.id === s.id) && fullName(s).toLowerCase().includes(query.toLowerCase()),
  );

  const save = async () => {
    setBusy(true);
    try {
      if (tab === 'existing') {
        const ids = [...picked];
        if (!ids.length) {
          setBusy(false);
          return toast.error('Select at least one student.');
        }
        // Each placement goes through the API so the learner's login is created on first use.
        const creds: AccountCredentials[] = [];
        for (const student_id of ids) {
          const res = await addLibraryStudentToClass(student_id, {
            school_id: schoolId,
            cohort_id: cohort.id,
            account_holder_title: (roll.find(r => r.id === student_id)?.account_holder_title ?? 'student'),
            create_separate_parent_account: false,
          });
          const label = `Student (${cohort.name})`;
          if (res.primary_credentials) {
            creds.push({ full_name: res.primary_credentials.full_name, username: res.primary_credentials.username, password: res.primary_credentials.password, email: res.primary_credentials.email, phone: res.primary_credentials.phone, roleLabel: label });
          }
          if (res.parent_credentials) {
            creds.push({ full_name: res.parent_credentials.full_name, username: res.parent_credentials.username, password: res.parent_credentials.password, email: res.parent_credentials.email, phone: res.parent_credentials.phone, roleLabel: `Parent (${cohort.name})` });
          }
        }
        toast.success(`${ids.length} student${ids.length === 1 ? '' : 's'} added to ${cohort.name}.`);
        if (creds.length) onSaved({ primary: creds[0], extra: creds.slice(1) });
        else onSaved(null);
        return;
      }

      if (!firstName.trim() || !lastName.trim()) {
        setBusy(false);
        return toast.error('Enter the student’s Name and Surname.');
      }

      const res = await enrollStudentWithAccount({
        school_id: schoolId,
        cohort_id: cohort.id,
        first_name: firstName.trim(),
        middle_name: middleName.trim() || null,
        last_name: lastName.trim(),
        age: age ? Number(age) : null,
        sex,
        grade: cohort.grade,
        parent_first_name: parentFirst.trim() || null,
        parent_last_name: parentLast.trim() || null,
        parent_phone: parentPhone.trim() || null,
        parent_email: parentEmail.trim() || null,
        account_holder_title: accountTitle,
        create_separate_parent_account: accountTitle === 'student' && alsoCreateParent && !!(parentFirst.trim() || parentLast.trim()),
        is_student_rep: accountTitle === 'student' ? isStudentRep : false,
        is_parent_rep: isParentRep,
      });

      const primaryCred: AccountCredentials = {
        full_name: res.primary_credentials.full_name,
        username: res.primary_credentials.username,
        password: res.primary_credentials.password,
        email: res.primary_credentials.email ?? (parentEmail.trim() || null),
        phone: res.primary_credentials.phone ?? (parentPhone.trim() || null),
        roleLabel: accountTitle === 'parent' ? `Parent (${cohort.name})` : `Student (${cohort.name})`,
      };
      const extra: AccountCredentials[] = [];
      if (res.parent_credentials) {
        extra.push({
          full_name: res.parent_credentials.full_name,
          username: res.parent_credentials.username,
          password: res.parent_credentials.password,
          email: res.parent_credentials.email,
          phone: res.parent_credentials.phone,
          roleLabel: `Parent of ${firstName.trim()} (${cohort.name})`,
        });
      }

      toast.success(`${firstName.trim()} ${lastName.trim()} added to ${cohort.name}.`);
      onSaved({ primary: primaryCred, extra });
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title={`Add student to ${cohort.name}`}
      onClose={onClose}
      wide
      footer={(
        <>
          <button className="sch-btn sch-btn-ghost" onClick={onClose}>Cancel</button>
          <button className="sch-btn sch-btn-primary" onClick={save} disabled={busy}>
            {busy ? 'Enrolling…' : tab === 'new' ? 'Enroll & create login' : 'Add selected'}
          </button>
        </>
      )}
    >
      <div className="sch-tabs" style={{ marginBottom: '.85rem' }}>
        <button type="button" className={tab === 'new' ? 'active' : ''} onClick={() => setTab('new')}>New student &amp; account</button>
        <button type="button" className={tab === 'existing' ? 'active' : ''} onClick={() => setTab('existing')}>Existing school roll ({available.length})</button>
      </div>

      {tab === 'new' ? (
        <>
          <h3 className="sch-subhead" style={{ marginTop: 0 }}>Student Details</h3>
          <div className="sch-grid-3">
            <Field label="Name"><input required value={firstName} onChange={e => setFirstName(e.target.value)} placeholder="First name" /></Field>
            <Field label="Middle Name (optional)"><input value={middleName} onChange={e => setMiddleName(e.target.value)} placeholder="Middle name" /></Field>
            <Field label="Surname"><input required value={lastName} onChange={e => setLastName(e.target.value)} placeholder="Surname" /></Field>
          </div>
          <div className="sch-grid-2">
            <Field label="Age"><input type="number" min={2} max={25} value={age} onChange={e => setAge(e.target.value)} placeholder="e.g. 10" /></Field>
            <Field label="Sex">
              <select value={sex} onChange={e => setSex(e.target.value)}>
                <option value="Female">Female</option>
                <option value="Male">Male</option>
                <option value="Other">Other</option>
              </select>
            </Field>
          </div>

          <h3 className="sch-subhead">Parent / Guardian Details</h3>
          <div className="sch-grid-2">
            <Field label="Parent Name"><input value={parentFirst} onChange={e => setParentFirst(e.target.value)} placeholder="First name" /></Field>
            <Field label="Parent Surname"><input value={parentLast} onChange={e => setParentLast(e.target.value)} placeholder="Surname" /></Field>
            <Field label="Parent Phone Number"><input type="tel" value={parentPhone} onChange={e => setParentPhone(e.target.value)} placeholder="082 000 0000" /></Field>
            <Field label="Parent Email"><input type="email" value={parentEmail} onChange={e => setParentEmail(e.target.value)} placeholder="parent@example.com" /></Field>
          </div>

          <h3 className="sch-subhead">Account Title &amp; Class Representative</h3>
          <Field label="Primary account title recorded in profile & database" hint="Students and Parents share the same dashboard view, with their chosen title recorded on their profile.">
            <div className="sch-choice-grid" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }}>
              <button type="button" className={`sch-choice ${accountTitle === 'student' ? 'active' : ''}`} onClick={() => setAccountTitle('student')}>
                <strong>Student</strong>
                <small>Primary login recorded as Student</small>
              </button>
              <button type="button" className={`sch-choice ${accountTitle === 'parent' ? 'active' : ''}`} onClick={() => setAccountTitle('parent')}>
                <strong>Parent</strong>
                <small>Primary login recorded as Parent</small>
              </button>
            </div>
          </Field>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '.45rem', marginTop: '.5rem' }}>
            {accountTitle === 'student' && (
              <label className="sch-check-inline">
                <input type="checkbox" checked={alsoCreateParent} onChange={e => setAlsoCreateParent(e.target.checked)} />
                <span>Also generate a separate Parent login account (if parent name is entered above)</span>
              </label>
            )}
            {accountTitle === 'student' && (
              <label className="sch-check-inline">
                <input type="checkbox" checked={isStudentRep} onChange={e => setIsStudentRep(e.target.checked)} />
                <span>Assign student as <strong>Class Representative</strong> (can message teacher/coach)</span>
              </label>
            )}
            <label className="sch-check-inline">
              <input type="checkbox" checked={isParentRep} onChange={e => setIsParentRep(e.target.checked)} />
              <span>Assign parent as <strong>Class Representative</strong> (can message teacher/coach)</span>
            </label>
          </div>
        </>
      ) : (
        <>
          <div className="sch-search"><input placeholder="Search school roll…" value={query} onChange={e => setQuery(e.target.value)} /></div>
          <div className="sch-pick-list sch-pick-list-tall">
            {available.map(s => (
              <label key={s.id} className={`sch-pick ${picked.has(s.id) ? 'active' : ''}`}>
                <input
                  type="checkbox"
                  checked={picked.has(s.id)}
                  onChange={() => setPicked(p => { const n = new Set(p); if (n.has(s.id)) n.delete(s.id); else n.add(s.id); return n; })}
                />
                {fullName(s)} <small>{s.grade}</small>
              </label>
            ))}
            {available.length === 0 && <p className="sch-muted">No other students found on the school roll.</p>}
          </div>
        </>
      )}
    </Modal>
  );
}
