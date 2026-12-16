import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { BookOpen, ChevronRight, Plus, School as SchoolIcon, Trash2, Trophy, UserPlus, Users, ArrowLeft, MessageCircle, Video } from 'lucide-react';
import { useSchool } from '../context/SchoolContext';
import { cohortsForView, fullName, loadAssignments, loadCohortStudents, loadMembers, managesCohort, must, supabase, ROLE_LABELS } from '../lib/api';
import type { Cohort, Member, RoleAssignment, Student, TeamGender } from '../lib/types';
import { Badge, Empty, Field, Loading, Modal, PageHeader, useToast } from '../components/ui';

export default function Cohorts() {
  const { school, view, assignments, cohorts, refresh } = useSchool();
  const [adding, setAdding] = useState<'class' | 'team' | null>(null);
  const isLeaderView = view === 'leader';
  const visible = isLeaderView ? cohorts : cohortsForView(view, assignments, cohorts);
  const classes = visible.filter(c => c.kind === 'class');
  const teams = visible.filter(c => c.kind === 'team');
  const showClasses = view !== 'coach';
  const showTeams = view !== 'teacher';

  const title = view === 'teacher' ? 'My Classes' : view === 'coach' ? 'My Teams' : 'Classes & Teams';

  return (
    <div className="sch-page">
      <PageHeader icon={<SchoolIcon size={28} />} title={title}
        subtitle={isLeaderView ? 'Set up classes (grade + class) and sports teams (sport + age group + boys/girls).' : 'Tap a class or team to see the learners.'}
        actions={isLeaderView && (
          <>
            <button className="sch-btn sch-btn-primary" onClick={() => setAdding('class')}><Plus size={20} /> New class</button>
            <button className="sch-btn sch-btn-ghost" onClick={() => setAdding('team')}><Plus size={20} /> New team</button>
          </>
        )} />

      {showClasses && (
        <>
          <h2 className="sch-section-title"><BookOpen size={22} /> Classes</h2>
          {classes.length === 0 ? <Empty title="No classes yet" text={isLeaderView ? 'Create a class such as “Grade 4A”.' : 'You haven’t been assigned to a class yet.'} /> : (
            <div className="sch-card-grid">
              {classes.map(c => <CohortCard key={c.id} c={c} />)}
            </div>
          )}
        </>
      )}
      {showTeams && (
        <>
          <h2 className="sch-section-title"><Trophy size={22} /> Sports teams</h2>
          {teams.length === 0 ? <Empty title="No teams yet" text={isLeaderView ? 'Create a team such as “U13 Girls Netball”.' : 'You haven’t been assigned to a team yet.'} /> : (
            <div className="sch-card-grid">
              {teams.map(c => <CohortCard key={c.id} c={c} />)}
            </div>
          )}
        </>
      )}

      {adding && school && <CohortForm kind={adding} schoolId={school.id} onClose={() => setAdding(null)} onSaved={async () => { setAdding(null); await refresh(); }} />}
    </div>
  );
}

function CohortCard({ c }: { c: Cohort }) {
  return (
    <Link to={`/app/cohorts/${c.id}`} className="sch-card sch-cohort-card">
      {c.kind === 'class' ? <BookOpen size={26} /> : <Trophy size={26} />}
      <strong>{c.name}</strong>
      <small>{c.kind === 'class' ? c.grade : `${c.sport} · ${c.age_group} · ${c.gender}`}</small>
      <ChevronRight size={20} className="sch-card-chevron" />
    </Link>
  );
}

function CohortForm({ kind, schoolId, onClose, onSaved }: { kind: 'class' | 'team'; schoolId: string; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [grade, setGrade] = useState('');
  const [label, setLabel] = useState('');
  const [sport, setSport] = useState('');
  const [age, setAge] = useState('');
  const [gender, setGender] = useState<TeamGender>('boys');

  const save = async () => {
    try {
      if (kind === 'class') {
        if (!grade.trim() || !label.trim()) return toast.error('Enter the grade and the class name.');
        const g = /^grade/i.test(grade.trim()) ? grade.trim() : `Grade ${grade.trim()}`;
        const gradeToken = g.replace(/^grade\s*/i, '');
        // "4" + "4A" reads as "Grade 4A"; "4" + "Blue" reads as "Grade 4 Blue".
        const name = label.trim().toLowerCase().startsWith(gradeToken.toLowerCase()) ? `Grade ${label.trim()}` : `${g} ${label.trim()}`;
        must(await supabase.from('sch_cohorts').insert({ school_id: schoolId, kind, grade: g, class_label: label.trim(), name }));
      } else {
        if (!sport.trim() || !age.trim()) return toast.error('Enter the sport and the age group.');
        const genderWord = gender === 'boys' ? 'Boys' : gender === 'girls' ? 'Girls' : 'Mixed';
        must(await supabase.from('sch_cohorts').insert({ school_id: schoolId, kind, sport: sport.trim(), age_group: age.trim(), gender, name: `${age.trim()} ${genderWord} ${sport.trim()}` }));
      }
      toast.success(kind === 'class' ? 'Class created.' : 'Team created.');
      onSaved();
    } catch (err) { toast.error(err); }
  };

  return (
    <Modal title={kind === 'class' ? 'New class' : 'New sports team'} onClose={onClose}
      footer={<><button className="sch-btn sch-btn-ghost" onClick={onClose}>Cancel</button><button className="sch-btn sch-btn-primary" onClick={save}>Create</button></>}>
      {kind === 'class' ? (
        <div className="sch-grid-2">
          <Field label="Grade" hint="e.g. 4 or Grade R"><input value={grade} onChange={e => setGrade(e.target.value)} /></Field>
          <Field label="Class" hint="e.g. 4A or Blue"><input value={label} onChange={e => setLabel(e.target.value)} /></Field>
        </div>
      ) : (
        <>
          <div className="sch-grid-2">
            <Field label="Sport"><input list="sch-sports" value={sport} onChange={e => setSport(e.target.value)} placeholder="e.g. Netball" /></Field>
            <Field label="Age group"><input list="sch-ages" value={age} onChange={e => setAge(e.target.value)} placeholder="e.g. U13" /></Field>
          </div>
          <datalist id="sch-sports">{['Rugby', 'Netball', 'Soccer', 'Hockey', 'Cricket', 'Athletics', 'Swimming', 'Tennis', 'Chess'].map(s => <option key={s} value={s} />)}</datalist>
          <datalist id="sch-ages">{['U9', 'U10', 'U11', 'U12', 'U13', 'U14', 'U15', 'U16', 'U19', 'Open'].map(s => <option key={s} value={s} />)}</datalist>
          <Field label="Team">
            <div className="sch-segment">
              {(['boys', 'girls', 'mixed'] as const).map(g => (
                <button type="button" key={g} className={gender === g ? 'active' : ''} onClick={() => setGender(g)}>{g[0].toUpperCase() + g.slice(1)}</button>
              ))}
            </div>
          </Field>
        </>
      )}
    </Modal>
  );
}

export function CohortDetail() {
  const { id } = useParams();
  const { school, cohorts, assignments, view, refresh } = useSchool();
  const toast = useToast();
  const cohort = cohorts.find(c => c.id === id);
  const [students, setStudents] = useState<Student[]>([]);
  const [staff, setStaff] = useState<{ member: Member; role: RoleAssignment }[]>([]);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const canManage = !!cohort && managesCohort(assignments, cohort);

  const load = useCallback(async () => {
    if (!cohort || !school) return;
    setLoading(true);
    const [s, m, r] = await Promise.all([loadCohortStudents(cohort.id), loadMembers(school.id), loadAssignments(school.id)]);
    setStudents(s);
    setStaff(r.filter(a => a.role !== 'parent' && a.role !== 'super_admin' && (
      a.cohort_id === cohort.id
      || (!a.cohort_id && cohort.kind === 'class' && a.grade && a.grade === cohort.grade)
      || (!a.cohort_id && cohort.kind === 'team' && a.sport && a.sport === cohort.sport)))
      .map(a => ({ member: m.find(x => x.user_id === a.user_id)!, role: a })).filter(x => x.member));
    setLoading(false);
  }, [cohort, school]);

  useEffect(() => { load(); }, [load]);

  if (!cohort) return <div className="sch-page"><Empty title="Class or team not found" action={<Link className="sch-btn sch-btn-ghost" to="/app/cohorts">Back</Link>} /></div>;

  const removeStudent = async (s: Student) => {
    if (!confirm(`Remove ${fullName(s)} from ${cohort.name}?`)) return;
    try {
      must(await supabase.from('sch_cohort_students').delete().eq('cohort_id', cohort.id).eq('student_id', s.id));
      toast.success(`${fullName(s)} removed.`);
      load();
    } catch (err) { toast.error(err); }
  };

  const deleteCohort = async () => {
    if (!confirm(`Delete ${cohort.name}? Its courses and marks will also be removed. Learners stay on the school roll.`)) return;
    try {
      must(await supabase.from('sch_cohorts').delete().eq('id', cohort.id));
      toast.success(`${cohort.name} deleted.`);
      await refresh();
      history.back();
    } catch (err) { toast.error(err); }
  };

  return (
    <div className="sch-page">
      <Link to="/app/cohorts" className="sch-back"><ArrowLeft size={20} /> Back</Link>
      <PageHeader icon={cohort.kind === 'class' ? <BookOpen size={28} /> : <Trophy size={28} />} title={cohort.name}
        subtitle={cohort.kind === 'class' ? `${cohort.grade} class` : `${cohort.sport} · ${cohort.age_group} · ${cohort.gender}`}
        actions={canManage && <button className="sch-btn sch-btn-primary" onClick={() => setAdding(true)}><UserPlus size={20} /> Add learners</button>} />

      <div className="sch-tiles sch-tiles-compact">
        <Link to={`/app/courses?cohort=${cohort.id}`} className="sch-tile"><BookOpen size={26} /><span>{cohort.kind === 'class' ? 'Subjects & marks' : 'Training & results'}</span></Link>
        <Link to={`/app/live?add=1&cohort=${cohort.id}`} className="sch-tile"><Video size={26} /><span>Live class</span></Link>
        <Link to={`/app/resources?add=1&cohort=${cohort.id}`} className="sch-tile"><Plus size={26} /><span>Share with {cohort.kind === 'class' ? 'class' : 'team'}</span></Link>
      </div>

      <div className="sch-home-columns">
        <section className="sch-card">
          <h2 className="sch-card-title"><Users size={22} /> Learners ({students.length})</h2>
          {loading ? <Loading /> : students.length === 0 ? <p className="sch-muted">No learners yet.</p> : (
            <ul className="sch-list">
              {students.map((s, i) => (
                <li key={s.id} className="sch-list-row">
                  <span className="sch-num">{i + 1}</span>
                  <span className="sch-list-main"><strong>{fullName(s)}</strong><small>{s.student_number}</small></span>
                  {canManage && <button className="sch-icon-btn" aria-label={`Remove ${fullName(s)}`} onClick={() => removeStudent(s)}><Trash2 size={18} /></button>}
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="sch-card">
          <h2 className="sch-card-title"><UserPlus size={22} /> {cohort.kind === 'class' ? 'Teachers' : 'Coaches'}</h2>
          {staff.length === 0 ? <p className="sch-muted">Nobody assigned yet{view === 'leader' ? ' — add them in People & Roles.' : '.'}</p> : (
            <ul className="sch-list">
              {staff.map(({ member, role }) => (
                <li key={role.id} className="sch-list-row">
                  <span className="sch-list-main"><strong>{member.full_name}</strong><small>{ROLE_LABELS[role.role]}{role.subject ? ` · ${role.subject}` : ''}</small></span>
                  <Link to={`/app/inbox?new=1&to=${member.user_id}`} className="sch-icon-btn" aria-label={`Message ${member.full_name}`}><MessageCircle size={20} /></Link>
                </li>
              ))}
            </ul>
          )}
          {view === 'leader' && <Badge>{canManage ? 'You can manage this group' : 'View only'}</Badge>}
          {view === 'leader' && canManage && <button className="sch-link-btn sch-danger" onClick={deleteCohort}>Delete this {cohort.kind}</button>}
        </section>
      </div>

      {adding && school && <AddLearners cohort={cohort} schoolId={school.id} current={students} onClose={() => setAdding(false)} onSaved={() => { setAdding(false); load(); }} />}
    </div>
  );
}

/** Pick existing learners or paste a list of new names — one per line, the easiest way to load a class. */
function AddLearners({ cohort, schoolId, current, onClose, onSaved }: { cohort: Cohort; schoolId: string; current: Student[]; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [tab, setTab] = useState<'new' | 'existing'>(cohort.kind === 'team' ? 'existing' : 'new');
  const [names, setNames] = useState('');
  const [roll, setRoll] = useState<Student[]>([]);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    supabase.from('sch_students').select('*').eq('school_id', schoolId).order('last_name').then(({ data }) => setRoll((data ?? []) as Student[]));
  }, [schoolId]);

  const available = roll.filter(s => !current.some(c => c.id === s.id) && fullName(s).toLowerCase().includes(query.toLowerCase()));

  const save = async () => {
    setBusy(true);
    try {
      let ids = [...picked];
      if (tab === 'new') {
        const rows = names.split('\n').map(l => l.trim()).filter(Boolean).map(l => {
          const parts = l.split(/\s+/);
          return { school_id: schoolId, first_name: parts[0], last_name: parts.slice(1).join(' ') || '-', grade: cohort.grade };
        });
        if (!rows.length) { toast.error('Type at least one name.'); return; }
        const created = must(await supabase.from('sch_students').insert(rows).select('id')) as { id: string }[];
        ids = created.map(r => r.id);
      }
      if (!ids.length) { toast.error('Choose at least one learner.'); return; }
      must(await supabase.from('sch_cohort_students').insert(ids.map(student_id => ({ cohort_id: cohort.id, student_id }))));
      toast.success(`${ids.length} learner${ids.length === 1 ? '' : 's'} added to ${cohort.name}.`);
      onSaved();
    } catch (err) { toast.error(err); } finally { setBusy(false); }
  };

  return (
    <Modal title={`Add learners to ${cohort.name}`} onClose={onClose} wide
      footer={<><button className="sch-btn sch-btn-ghost" onClick={onClose}>Cancel</button><button className="sch-btn sch-btn-primary" onClick={save} disabled={busy}>{busy ? 'Adding…' : 'Add learners'}</button></>}>
      <div className="sch-tabs">
        <button className={tab === 'new' ? 'active' : ''} onClick={() => setTab('new')}>New learners</button>
        <button className={tab === 'existing' ? 'active' : ''} onClick={() => setTab('existing')}>Already at the school</button>
      </div>
      {tab === 'new' ? (
        <Field label="Learner names" hint="One learner per line: first name then surname. You can paste a list from Excel or Word.">
          <textarea rows={10} value={names} onChange={e => setNames(e.target.value)} placeholder={'Lerato Mokoena\nThabo Dlamini\nAyanda Nkosi'} />
        </Field>
      ) : (
        <>
          <div className="sch-search"><input placeholder="Search learners" value={query} onChange={e => setQuery(e.target.value)} /></div>
          <div className="sch-pick-list sch-pick-list-tall">
            {available.map(s => (
              <label key={s.id} className={`sch-pick ${picked.has(s.id) ? 'active' : ''}`}>
                <input type="checkbox" checked={picked.has(s.id)} onChange={() => setPicked(p => { const n = new Set(p); if (n.has(s.id)) n.delete(s.id); else n.add(s.id); return n; })} />
                {fullName(s)} <small>{s.grade}</small>
              </label>
            ))}
            {available.length === 0 && <p className="sch-muted">No other learners found.</p>}
          </div>
        </>
      )}
    </Modal>
  );
}
