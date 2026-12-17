import { useCallback, useEffect, useMemo, useState, type ChangeEvent } from 'react';
import { LibraryBig, Plus, Search, UserPlus, Users } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useSchool } from '../context/SchoolContext';
import {
  addLibraryStudentToClass, createLibraryStudent, fullName, must, supabase, teachesCohort,
  type AddLibraryStudentResponse, type CreatedAccountResponse,
} from '../lib/api';
import { gradesForPhase } from '../lib/grades';
import type { AccountCredentials, Student } from '../lib/types';
import CredentialsShareModal from '../components/CredentialsShareModal';
import { Badge, Empty, Field, Loading, Modal, PageHeader, useToast } from '../components/ui';

type ClassLink = { student_id: string; cohort_id: string };

const EMPTY_FORM = {
  first_name: '', middle_name: '', last_name: '', age: '', sex: 'Female', grade: '',
  parent_first_name: '', parent_last_name: '', parent_phone: '', parent_email: '',
};

export default function StudentLibrary() {
  const { user } = useAuth();
  const { school, cohorts, assignments, isLeader, isTeacher } = useSchool();
  const toast = useToast();

  const [students, setStudents] = useState<Student[]>([]);
  const [links, setLinks] = useState<ClassLink[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [gradeFilter, setGradeFilter] = useState('all');
  const [adding, setAdding] = useState(false);
  const [placing, setPlacing] = useState<Student | null>(null);
  const [creds, setCreds] = useState<{ primary: AccountCredentials; extra: AccountCredentials[] } | null>(null);

  const canEdit = isTeacher || isLeader;
  const placeableCohorts = useMemo(
    () => (isLeader ? cohorts : cohorts.filter(c => teachesCohort(assignments, c, user?.id))),
    [isLeader, cohorts, assignments, user?.id],
  );

  const load = useCallback(async () => {
    if (!school) return;
    setLoading(true);
    try {
      const [s, l] = await Promise.all([
        supabase.from('sch_students').select('*').eq('school_id', school.id).order('last_name'),
        supabase.from('sch_cohort_students').select('student_id, cohort_id'),
      ]);
      setStudents((must(s) ?? []) as Student[]);
      setLinks((must(l) ?? []) as ClassLink[]);
    } catch (err) {
      toast.error(err);
    } finally {
      setLoading(false);
    }
  }, [school, toast]);

  useEffect(() => { load(); }, [load]);

  const classesFor = (studentId: string) =>
    links.filter(l => l.student_id === studentId).map(l => cohorts.find(c => c.id === l.cohort_id)).filter(Boolean);

  const grades = useMemo(() => {
    const set = new Set<string>(gradesForPhase(school?.school_phase));
    students.forEach(s => { if (s.grade) set.add(s.grade); });
    return [...set];
  }, [school?.school_phase, students]);

  const shown = students.filter(s => {
    if (gradeFilter !== 'all' && s.grade !== gradeFilter) return false;
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return [fullName(s), s.parent_first_name, s.parent_last_name, s.parent_email, s.grade]
      .filter(Boolean).join(' ').toLowerCase().includes(q);
  });

  // Show login details only when this placement created new accounts.
  const showCredentials = (res: AddLibraryStudentResponse, className: string) => {
    if (!res.primary_credentials) return;
    const learner = fullName(res.student);
    const primaryLabel = res.student.account_holder_title === 'parent'
      ? `Parent of ${learner} (${className})`
      : `Student (${className})`;
    const toCreds = (a: CreatedAccountResponse, roleLabel: string): AccountCredentials => ({
      full_name: a.full_name,
      username: a.username,
      password: a.password,
      email: a.email,
      phone: a.phone,
      roleLabel,
    });
    setCreds({
      primary: toCreds(res.primary_credentials, primaryLabel),
      extra: res.parent_credentials ? [toCreds(res.parent_credentials, `Parent of ${learner} (${className})`)] : [],
    });
  };

  return (
    <div className="sch-page">
      <PageHeader
        icon={<LibraryBig size={28} />}
        title="Student Library"
        subtitle={
          canEdit
            ? 'Every learner registered at your school. Add a student once, then place them in as many classes as you teach.'
            : 'Every learner registered at your school, with the classes they belong to.'
        }
        actions={canEdit && (
          <button className="sch-btn sch-btn-primary" onClick={() => setAdding(true)}>
            <Plus size={20} /> Add student to library
          </button>
        )}
      />

      <div className="sch-toolbar">
        <label className="sch-search">
          <Search size={18} />
          <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search by name, parent or grade" />
        </label>
        <select value={gradeFilter} onChange={e => setGradeFilter(e.target.value)}>
          <option value="all">All grades</option>
          {grades.map(g => <option key={g} value={g}>{g}</option>)}
        </select>
      </div>

      {loading ? <Loading /> : shown.length === 0 ? (
        <Empty
          icon={<Users size={36} />}
          title={students.length === 0 ? 'The library is empty' : 'No students match'}
          text={students.length === 0 && canEdit ? 'Add your first student. You can place them in a class straight after.' : 'Try a different search or grade.'}
        />
      ) : (
        <ul className="sch-list sch-card" style={{ padding: '.25rem .9rem' }}>
          {shown.map(s => {
            const mine = classesFor(s.id);
            const hasLogin = !!s.user_id || !!s.parent_user_id;
            return (
              <li key={s.id} className="sch-list-row" style={{ flexWrap: 'wrap' }}>
                <span className="sch-list-main">
                  <strong>{fullName(s)}</strong>
                  <small>
                    {[s.grade, s.sex, s.age ? `Age ${s.age}` : null].filter(Boolean).join(' · ') || 'No grade set'}
                    {s.parent_first_name || s.parent_last_name
                      ? ` · Parent: ${[s.parent_first_name, s.parent_last_name].filter(Boolean).join(' ')}`
                      : ''}
                    {s.parent_phone ? ` · ${s.parent_phone}` : ''}
                  </small>
                  <span className="sch-chips" style={{ marginTop: '.3rem' }}>
                    {mine.length === 0
                      ? <Badge>Not in a class yet</Badge>
                      : mine.map(c => c && <Badge key={c.id} tone="role">{c.name}</Badge>)}
                    {hasLogin
                      ? <Badge tone="good">Login created</Badge>
                      : <Badge>No login yet</Badge>}
                  </span>
                </span>
                {canEdit && placeableCohorts.some(c => !mine.some(m => m?.id === c.id)) && (
                  <button className="sch-btn sch-btn-ghost sch-btn-sm" onClick={() => setPlacing(s)}>
                    <UserPlus size={16} /> Add to class
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {adding && (
        <AddLibraryStudentModal
          schoolId={school!.id}
          grades={gradesForPhase(school?.school_phase)}
          existing={students}
          onClose={() => setAdding(false)}
          onSaved={async (student) => {
            setAdding(false);
            toast.success(`${fullName(student)} added to the library.`);
            await load();
          }}
        />
      )}

      {placing && (
        <PlaceInClassModal
          student={placing}
          schoolId={school!.id}
          cohorts={placeableCohorts.filter(c => !classesFor(placing.id).some(m => m?.id === c.id))}
          onClose={() => setPlacing(null)}
          onPlaced={async (res, className) => {
            showCredentials(res, className);
            setPlacing(null);
            toast.success(`${fullName(res.student)} added to ${className}.`);
            await load();
          }}
        />
      )}

      {creds && (
        <CredentialsShareModal
          credentials={creds.primary}
          extraAccounts={creds.extra}
          schoolId={school!.id}
          schoolName={school!.name}
          onClose={() => setCreds(null)}
        />
      )}
    </div>
  );
}

function AddLibraryStudentModal({
  schoolId, grades, existing, onClose, onSaved,
}: {
  schoolId: string;
  grades: string[];
  existing: Student[];
  onClose: () => void;
  onSaved: (student: Student) => void | Promise<void>;
}) {
  const toast = useToast();
  const [form, setForm] = useState(EMPTY_FORM);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof EMPTY_FORM) => (e: ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setForm(f => ({ ...f, [k]: e.target.value }));

  // Warn (never block) when a learner with the same name is already in the library.
  const possibleDuplicates = form.first_name.trim() && form.last_name.trim()
    ? existing.filter(s =>
        s.first_name.toLowerCase() === form.first_name.trim().toLowerCase()
        && s.last_name.toLowerCase() === form.last_name.trim().toLowerCase())
    : [];

  const save = async () => {
    if (!form.first_name.trim() || !form.last_name.trim()) return toast.error('Enter the student’s name and surname.');
    setBusy(true);
    try {
      const res = await createLibraryStudent({
        school_id: schoolId,
        first_name: form.first_name.trim(),
        middle_name: form.middle_name.trim() || null,
        last_name: form.last_name.trim(),
        age: form.age ? Number(form.age) : null,
        sex: form.sex,
        grade: form.grade || null,
        parent_first_name: form.parent_first_name.trim() || null,
        parent_last_name: form.parent_last_name.trim() || null,
        parent_phone: form.parent_phone.trim() || null,
        parent_email: form.parent_email.trim() || null,
      });
      await onSaved(res.student);
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Add student to library"
      onClose={onClose}
      wide
      footer={(
        <>
          <button className="sch-btn sch-btn-ghost" onClick={onClose}>Cancel</button>
          <button className="sch-btn sch-btn-primary" onClick={save} disabled={busy}>
            {busy ? 'Saving…' : 'Add to library'}
          </button>
        </>
      )}
    >
      <p className="sch-muted" style={{ marginTop: 0 }}>
        The student is saved to the school library. Place them in a class from here, or later from any class list.
      </p>
      <div className="sch-grid-3">
        <Field label="Name"><input required value={form.first_name} onChange={set('first_name')} placeholder="First name" /></Field>
        <Field label="Middle Name (optional)"><input value={form.middle_name} onChange={set('middle_name')} placeholder="Middle name" /></Field>
        <Field label="Surname"><input required value={form.last_name} onChange={set('last_name')} placeholder="Surname" /></Field>
      </div>
      {possibleDuplicates.length > 0 && (
        <p className="sch-muted" style={{ color: '#a15c00' }}>
          A student with this name is already in the library ({possibleDuplicates.map(s => s.grade ?? 'no grade').join(', ')}). Check it is not the same learner before adding.
        </p>
      )}
      <div className="sch-grid-3">
        <Field label="Grade">
          <select value={form.grade} onChange={set('grade')}>
            <option value="">— Not set —</option>
            {grades.map(g => <option key={g} value={g}>{g}</option>)}
          </select>
        </Field>
        <Field label="Age"><input type="number" min={2} max={25} value={form.age} onChange={set('age')} placeholder="e.g. 10" /></Field>
        <Field label="Sex">
          <select value={form.sex} onChange={set('sex')}>
            <option value="Female">Female</option>
            <option value="Male">Male</option>
            <option value="Other">Other</option>
          </select>
        </Field>
      </div>
      <h3 className="sch-subhead">Parent / Guardian</h3>
      <div className="sch-grid-2">
        <Field label="Parent Name"><input value={form.parent_first_name} onChange={set('parent_first_name')} placeholder="First name" /></Field>
        <Field label="Parent Surname"><input value={form.parent_last_name} onChange={set('parent_last_name')} placeholder="Surname" /></Field>
        <Field label="Parent Phone"><input type="tel" value={form.parent_phone} onChange={set('parent_phone')} placeholder="082 000 0000" /></Field>
        <Field label="Parent Email"><input type="email" value={form.parent_email} onChange={set('parent_email')} placeholder="parent@example.com" /></Field>
      </div>
    </Modal>
  );
}

function PlaceInClassModal({
  student, schoolId, cohorts, onClose, onPlaced,
}: {
  student: Student;
  schoolId: string;
  cohorts: { id: string; name: string }[];
  onClose: () => void;
  onPlaced: (res: AddLibraryStudentResponse, className: string) => void | Promise<void>;
}) {
  const toast = useToast();
  const [cohortId, setCohortId] = useState(cohorts[0]?.id ?? '');
  const [title, setTitle] = useState<'student' | 'parent'>(student.account_holder_title ?? 'student');
  const [alsoParent, setAlsoParent] = useState(true);
  const [studentRep, setStudentRep] = useState(false);
  const [parentRep, setParentRep] = useState(false);
  const [busy, setBusy] = useState(false);

  const hasParentDetails = !!(student.parent_first_name || student.parent_last_name);

  const save = async () => {
    if (!cohortId) return toast.error('Choose a class.');
    setBusy(true);
    try {
      const res = await addLibraryStudentToClass(student.id, {
        school_id: schoolId,
        cohort_id: cohortId,
        account_holder_title: title,
        create_separate_parent_account: title === 'student' && alsoParent && hasParentDetails,
        is_student_rep: title === 'student' ? studentRep : false,
        is_parent_rep: parentRep,
      });
      const className = cohorts.find(c => c.id === cohortId)?.name ?? 'class';
      await onPlaced(res, className);
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title={`Add ${fullName(student)} to a class`}
      onClose={onClose}
      footer={(
        <>
          <button className="sch-btn sch-btn-ghost" onClick={onClose}>Cancel</button>
          <button className="sch-btn sch-btn-primary" onClick={save} disabled={busy || !cohortId}>
            {busy ? 'Adding…' : 'Add to class'}
          </button>
        </>
      )}
    >
      <Field label="Class / Extra-Mural">
        <select value={cohortId} onChange={e => setCohortId(e.target.value)}>
          {cohorts.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </Field>
      <Field label="Login is recorded for" hint="Created the first time the student is placed in a class. Later classes reuse the same login.">
        <select value={title} onChange={e => setTitle(e.target.value as 'student' | 'parent')}>
          <option value="student">Student</option>
          <option value="parent">Parent</option>
        </select>
      </Field>
      {title === 'student' && hasParentDetails && (
        <label className="sch-check-inline">
          <input type="checkbox" checked={alsoParent} onChange={e => setAlsoParent(e.target.checked)} />
          Also create a parent login
        </label>
      )}
      {title === 'student' && (
        <label className="sch-check-inline">
          <input type="checkbox" checked={studentRep} onChange={e => setStudentRep(e.target.checked)} />
          Student Class Representative
        </label>
      )}
      <label className="sch-check-inline">
        <input type="checkbox" checked={parentRep} onChange={e => setParentRep(e.target.checked)} />
        Parent Class Representative
      </label>
    </Modal>
  );
}
