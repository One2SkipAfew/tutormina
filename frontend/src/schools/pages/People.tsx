import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Edit3, Eye, EyeOff, KeyRound, Mail, Phone, RefreshCw, Search, Shield,
  Trash2, Upload, UserPlus, Users,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useSchool } from '../context/SchoolContext';
import {
  ROLE_LABELS, createSchoolAccount, describeScope, fullName, generatePassword, initials,
  loadAssignments, loadMembers, must, removeSchoolAccount, resetSchoolAccountPassword,
  suggestUsername, supabase, updateSchoolAccount, uploadSchoolPhoto,
} from '../lib/api';
import { gradesForPhase } from '../lib/grades';
import type { AccountCredentials, Guardian, Member, RoleAssignment, SchRole, Student } from '../lib/types';
import CredentialsShareModal from '../components/CredentialsShareModal';
import { Badge, Empty, Field, Loading, Modal, PageHeader, useToast } from '../components/ui';

type Scope = { role: SchRole; cohort_id: string; grade: string; sport: string; subject: string };
const EMPTY_SCOPE: Scope = { role: 'teacher', cohort_id: '', grade: '', sport: '', subject: '' };

const ROLE_HELP: Partial<Record<SchRole, string>> = {
  super_admin: 'Full school control (max 2 per school). Creates/deletes accounts and assigns Admins.',
  admin: 'Manages classes, extra-murals, teachers, and coaches (max 5 per school).',
  teacher: 'Manages class lists, syllabus landmarks, Teacher’s Room, and class resources.',
  coach: 'Manages extra-mural rosters, schedules, Coach’s Room, and training landmarks.',
};

function RoleScopeFields({
  scope,
  setScope,
  allowedRoles,
}: {
  scope: Scope;
  setScope: (s: Scope) => void;
  allowedRoles: SchRole[];
}) {
  const { school, cohorts } = useSchool();
  const phaseGrades = gradesForPhase(school?.school_phase);
  const sports = [...new Set(cohorts.filter(c => c.sport).map(c => c.sport as string))].sort();
  const classes = cohorts.filter(c => c.kind === 'class');
  const teams = cohorts.filter(c => c.kind === 'team');
  const set = (patch: Partial<Scope>) => setScope({ ...scope, ...patch });

  return (
    <>
      <Field label="Role">
        <div className="sch-choice-grid">
          {allowedRoles.map(r => (
            <button
              type="button"
              key={r}
              className={`sch-choice ${scope.role === r ? 'active' : ''}`}
              onClick={() => setScope({ ...EMPTY_SCOPE, role: r })}
            >
              <strong>{ROLE_LABELS[r]}</strong>
              <small>{ROLE_HELP[r] ?? ''}</small>
            </button>
          ))}
        </div>
      </Field>

      {scope.role === 'teacher' && (
        <>
          <div className="sch-grid-2">
            <Field label="Assign to Class (optional)" hint="Or assign later under Classes & Extra-Murals.">
              <select value={scope.cohort_id} onChange={e => set({ cohort_id: e.target.value, grade: '' })}>
                <option value="">— Any / Assign later —</option>
                {classes.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </Field>
            <Field label="…or Grade">
              <select value={scope.grade} onChange={e => set({ grade: e.target.value, cohort_id: '' })}>
                <option value="">—</option>
                {phaseGrades.map(g => <option key={g} value={g}>{g}</option>)}
              </select>
            </Field>
          </div>
          <Field label="Subject (optional)" hint="e.g. Mathematics or Geography">
            <input value={scope.subject} onChange={e => set({ subject: e.target.value })} />
          </Field>
        </>
      )}

      {scope.role === 'coach' && (
        <div className="sch-grid-2">
          <Field label="Extra-Mural Activity (optional)">
            <select value={scope.cohort_id} onChange={e => set({ cohort_id: e.target.value, sport: '' })}>
              <option value="">— Any / Assign later —</option>
              {teams.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </Field>
          <Field label="…or Sport / Activity Name">
            <input
              list="sch-coach-sports"
              value={scope.sport}
              onChange={e => set({ sport: e.target.value, cohort_id: '' })}
              placeholder="e.g. Netball, Rugby, Chess"
            />
            <datalist id="sch-coach-sports">
              {sports.map(s => <option key={s} value={s} />)}
            </datalist>
          </Field>
        </div>
      )}
    </>
  );
}

export default function People() {
  const { user } = useAuth();
  const { school, cohorts, isSuperAdmin, refresh: refreshMe } = useSchool();
  const [params, setParams] = useSearchParams();
  const [members, setMembers] = useState<Member[]>([]);
  const [roles, setRoles] = useState<RoleAssignment[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [guardians, setGuardians] = useState<Guardian[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'all' | 'leaders' | 'staff' | 'learners'>('all');
  const [query, setQuery] = useState('');
  const [adding, setAdding] = useState(params.get('add') === '1');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [sharedCreds, setSharedCreds] = useState<AccountCredentials | null>(null);

  const load = useCallback(async () => {
    if (!school) return;
    const [m, r, s, g] = await Promise.all([
      loadMembers(school.id),
      loadAssignments(school.id),
      supabase.from('sch_students').select('*').eq('school_id', school.id).order('last_name'),
      supabase.from('sch_guardians').select('*').eq('school_id', school.id),
    ]);
    setMembers(m);
    setRoles(r);
    setStudents((s.data ?? []) as Student[]);
    setGuardians((g.data ?? []) as Guardian[]);
    setLoading(false);
  }, [school]);

  useEffect(() => { load(); }, [load]);

  const rolesOf = useCallback((userId: string) => roles.filter(r => r.user_id === userId), [roles]);

  // Role counts (visible to Super Admin)
  const superAdminMembers = useMemo(
    () => members.filter(m => rolesOf(m.user_id).some(r => r.role === 'super_admin')),
    [members, rolesOf],
  );
  const adminCount = useMemo(
    () => new Set(roles.filter(r => r.role === 'admin').map(r => r.user_id)).size,
    [roles],
  );

  // Enforce Admin visibility rule in UI too (also enforced by RLS): non-Super Admins never see other Admins
  const visibleMembers = useMemo(() => {
    if (isSuperAdmin) return members;
    return members.filter(m => {
      if (m.user_id === user?.id) return true;
      const mRoles = rolesOf(m.user_id);
      const isOtherAdmin = mRoles.some(r => r.role === 'admin') && !mRoles.some(r => r.role === 'super_admin');
      return !isOtherAdmin;
    });
  }, [members, isSuperAdmin, user?.id, rolesOf]);

  const filtered = useMemo(() => visibleMembers.filter(m => {
    const mine = rolesOf(m.user_id);
    if (tab === 'leaders' && !mine.some(r => r.role === 'super_admin' || r.role === 'admin')) return false;
    if (tab === 'staff' && !mine.some(r => r.role === 'teacher' || r.role === 'coach')) return false;
    if (tab === 'learners' && !mine.some(r => r.role === 'student' || r.role === 'parent')) return false;
    const q = query.trim().toLowerCase();
    return !q
      || m.full_name.toLowerCase().includes(q)
      || (m.username ?? '').toLowerCase().includes(q)
      || (m.email ?? '').toLowerCase().includes(q);
  }), [visibleMembers, tab, query, rolesOf]);

  const selected = useMemo(() => visibleMembers.find(m => m.user_id === selectedId) ?? null, [visibleMembers, selectedId]);
  const closeAdd = () => { setAdding(false); if (params.get('add')) setParams({}, { replace: true }); };

  const allowedCreateRoles: SchRole[] = useMemo(() => {
    if (!isSuperAdmin) return ['teacher', 'coach'];
    const list: SchRole[] = ['teacher', 'coach'];
    if (adminCount < 5) list.push('admin');
    if (superAdminMembers.length < 2) list.push('super_admin');
    return list;
  }, [isSuperAdmin, adminCount, superAdminMembers.length]);

  return (
    <div className="sch-page">
      <PageHeader
        icon={<Users size={28} />}
        title="User & Role Management"
        subtitle={
          isSuperAdmin
            ? 'Manage Super Admins (max 2), Admins (max 5), Teachers, Coaches, Students, and Parents.'
            : 'View Super Admin contact details and add or manage Teacher and Coach accounts.'
        }
        actions={
          <button className="sch-btn sch-btn-primary" onClick={() => setAdding(true)}>
            <UserPlus size={20} /> {isSuperAdmin ? 'Create user account' : 'Add Teacher / Coach'}
          </button>
        }
      />

      {/* Super Admin role capacity bar OR Admin's Super Admin Contact Card */}
      {isSuperAdmin ? (
        <div className="sch-stats" style={{ marginBottom: '1rem' }}>
          <div className="sch-stat"><strong>{superAdminMembers.length} / 2</strong><span>Super Admins</span></div>
          <div className="sch-stat"><strong>{adminCount} / 5</strong><span>Admins</span></div>
          <div className="sch-stat">
            <strong>{visibleMembers.filter(m => rolesOf(m.user_id).some(r => r.role === 'teacher' || r.role === 'coach')).length}</strong>
            <span>Teachers &amp; Coaches</span>
          </div>
          <div className="sch-stat">
            <strong>{visibleMembers.filter(m => rolesOf(m.user_id).some(r => r.role === 'student' || r.role === 'parent')).length}</strong>
            <span>Students &amp; Parents</span>
          </div>
        </div>
      ) : (
        <section className="sch-card" style={{ marginBottom: '1rem' }}>
          <h2 className="sch-card-title"><Shield size={20} /> Super Admin Contact Details</h2>
          <div className="sch-grid-2">
            {superAdminMembers.map(sa => (
              <div key={sa.id} className="sch-inset" style={{ marginTop: 0, display: 'flex', gap: '.75rem', alignItems: 'center' }}>
                <span className="sch-avatar">
                  {sa.avatar_url ? <img src={sa.avatar_url} alt="" style={{ width: '100%', height: '100%', borderRadius: '50%', objectFit: 'cover' }} /> : initials(sa.full_name)}
                </span>
                <div>
                  <strong>{sa.full_name}</strong>
                  <div className="sch-muted" style={{ fontSize: '.86rem' }}>
                    {sa.email && <span><Mail size={13} /> {sa.email} </span>}
                    {sa.phone && <span>· <Phone size={13} /> {sa.phone}</span>}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      <div className="sch-toolbar">
        <div className="sch-tabs" role="tablist">
          {([
            { k: 'all', label: 'Everyone' },
            { k: 'leaders', label: isSuperAdmin ? 'Super Admins & Admins' : 'Super Admins' },
            { k: 'staff', label: 'Teachers & Coaches' },
            { k: 'learners', label: 'Students & Parents' },
          ] as const).map(t => (
            <button key={t.k} role="tab" aria-selected={tab === t.k} className={tab === t.k ? 'active' : ''} onClick={() => setTab(t.k)}>
              {t.label}
            </button>
          ))}
        </div>
        <div className="sch-search">
          <Search size={18} />
          <input placeholder="Search by name, username or email" value={query} onChange={e => setQuery(e.target.value)} />
        </div>
      </div>

      {loading ? <Loading /> : filtered.length === 0 ? (
        <Empty icon={<Users size={36} />} title="No matching accounts" text="Create a teacher or coach account above, or enroll students from a Class List." />
      ) : (
        <div className="sch-card">
          <ul className="sch-list">
            {filtered.map(m => (
              <li key={m.id}>
                <button className="sch-list-row" onClick={() => setSelectedId(m.user_id)}>
                  <span className="sch-avatar">
                    {m.avatar_url
                      ? <img src={m.avatar_url} alt="" style={{ width: '100%', height: '100%', borderRadius: '50%', objectFit: 'cover' }} />
                      : initials(m.full_name || m.username || m.email || '')}
                  </span>
                  <span className="sch-list-main">
                    <strong>
                      {m.full_name || m.username || m.email}
                      {m.member_title && ['student', 'parent'].includes(m.member_title) && (
                        <small style={{ marginLeft: '.45rem', fontWeight: 600, color: 'var(--sch-accent)', textTransform: 'capitalize' }}>
                          ({m.member_title})
                        </small>
                      )}
                    </strong>
                    {(m.username || m.email || m.phone) && (
                      <small className="sch-muted">
                        {m.username ? `@${m.username}` : ''}
                        {m.username && m.email ? ' · ' : ''}
                        {m.email ?? ''}
                        {m.phone ? ` · ${m.phone}` : ''}
                      </small>
                    )}
                    <span className="sch-chips">
                      {rolesOf(m.user_id).map(r => (
                        <Badge key={r.id} tone="role">
                          {ROLE_LABELS[r.role]}
                          {!['parent', 'student', 'super_admin'].includes(r.role) ? ` · ${describeScope(r, cohorts)}` : ''}
                        </Badge>
                      ))}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {adding && school && (
        <CreateAccountModal
          allowedRoles={allowedCreateRoles}
          onClose={closeAdd}
          onDone={async (creds) => {
            closeAdd();
            await load();
            await refreshMe();
            if (creds) setSharedCreds(creds);
          }}
        />
      )}

      {selected && school && (
        <PersonModal
          member={selected}
          isSelf={selected.user_id === user?.id}
          roles={rolesOf(selected.user_id)}
          students={students}
          guardians={guardians.filter(g => g.user_id === selected.user_id)}
          isSuperAdmin={isSuperAdmin}
          allowedRoles={allowedCreateRoles}
          onClose={() => setSelectedId(null)}
          onChanged={async () => { await load(); await refreshMe(); }}
          onPasswordReset={(creds) => { setSelectedId(null); setSharedCreds(creds); }}
        />
      )}

      {sharedCreds && school && (
        <CredentialsShareModal
          credentials={sharedCreds}
          schoolId={school.id}
          schoolName={school.name}
          onClose={() => setSharedCreds(null)}
        />
      )}
    </div>
  );
}

function CreateAccountModal({
  allowedRoles,
  onClose,
  onDone,
}: {
  allowedRoles: SchRole[];
  onClose: () => void;
  onDone: (creds: AccountCredentials | null) => void;
}) {
  const { school } = useSchool();
  const toast = useToast();
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [username, setUsername] = useState('');
  const [usernameEdited, setUsernameEdited] = useState(false);
  const [password, setPassword] = useState(() => generatePassword());
  const [showPassword, setShowPassword] = useState(true);
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [scope, setScope] = useState<Scope>({ ...EMPTY_SCOPE, role: allowedRoles[0] ?? 'teacher' });
  const [busy, setBusy] = useState(false);

  const syncSuggestedUsername = (f: string, l: string) => {
    if (!usernameEdited) {
      setUsername(suggestUsername(`${f} ${l}`));
    }
  };

  const handlePhotoUpload = async (file: File | null) => {
    if (!file || !school) return;
    setUploadingPhoto(true);
    try {
      const url = await uploadSchoolPhoto(school.id, file);
      setAvatarUrl(url);
      toast.success('Headshot uploaded.');
    } catch (err) {
      toast.error(err);
    } finally {
      setUploadingPhoto(false);
    }
  };

  const save = async () => {
    if (!school) return;
    const f = firstName.trim();
    const l = lastName.trim();
    if (!f || !l) return toast.error('Enter both Name and Surname.');
    const cleanUsername = username.trim().toLowerCase().replace(/^@/, '');
    if (cleanUsername && !/^[a-z0-9][a-z0-9._-]{2,31}$/.test(cleanUsername)) {
      return toast.error('Username must be 3–32 characters using lowercase letters, numbers, dots, underscores, or hyphens.');
    }
    if (password.length < 6) return toast.error('Temporary password must be at least 6 characters.');

    setBusy(true);
    try {
      const created = await createSchoolAccount({
        school_id: school.id,
        full_name: `${f} ${l}`,
        first_name: f,
        last_name: l,
        username: cleanUsername,
        password,
        email: email.trim().toLowerCase() || null,
        phone: phone.trim() || null,
        avatar_url: avatarUrl,
        role: scope.role,
        member_title: scope.role === 'class_rep' ? 'student' : scope.role,
        must_reset_password: true,
        cohort_id: scope.cohort_id || null,
        grade: scope.grade || null,
        sport: scope.sport || null,
        subject: scope.subject.trim() || null,
      });
      toast.success(`Account created for ${created.full_name}.`);
      onDone({
        full_name: created.full_name,
        username: created.username,
        password,
        email: created.email,
        phone: created.phone,
        roleLabel: ROLE_LABELS[created.role],
      });
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Create user account"
      onClose={onClose}
      wide
      footer={(
        <>
          <button className="sch-btn sch-btn-ghost" onClick={onClose}>Cancel</button>
          <button className="sch-btn sch-btn-primary" onClick={save} disabled={busy}>
            {busy ? 'Creating account…' : 'Create account'}
          </button>
        </>
      )}
    >
      <div className="sch-photo-picker" style={{ marginBottom: '.75rem' }}>
        <div className="sch-photo-circle">
          {avatarUrl ? <img src={avatarUrl} alt="" /> : <Users size={24} />}
        </div>
        <div>
          <label className="sch-btn sch-btn-ghost sch-btn-sm" style={{ cursor: 'pointer' }}>
            <Upload size={16} /> {uploadingPhoto ? 'Uploading…' : avatarUrl ? 'Change headshot' : 'Upload headshot (optional)'}
            <input type="file" accept="image/*" hidden disabled={uploadingPhoto} onChange={e => handlePhotoUpload(e.target.files?.[0] ?? null)} />
          </label>
        </div>
      </div>

      <div className="sch-grid-2">
        <Field label="Name">
          <input value={firstName} onChange={e => { setFirstName(e.target.value); syncSuggestedUsername(e.target.value, lastName); }} placeholder="e.g. Nomvula" />
        </Field>
        <Field label="Surname">
          <input value={lastName} onChange={e => { setLastName(e.target.value); syncSuggestedUsername(firstName, e.target.value); }} placeholder="e.g. Dlamini" />
        </Field>
      </div>

      <div className="sch-grid-2">
        <Field label="Username" hint="Used to sign in.">
          <input
            value={username}
            onChange={e => { setUsernameEdited(true); setUsername(e.target.value.toLowerCase().replace(/\s+/g, '')); }}
            placeholder="e.g. nomvula.dlamini"
          />
        </Field>
        <Field label="Temporary password" hint="User resets this on first sign-in.">
          <div className="sch-password-row">
            <input type={showPassword ? 'text' : 'password'} value={password} onChange={e => setPassword(e.target.value)} />
            <button type="button" className="sch-btn sch-btn-ghost sch-btn-sm" onClick={() => setShowPassword(s => !s)}>
              {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
            <button type="button" className="sch-btn sch-btn-ghost sch-btn-sm" onClick={() => { setPassword(generatePassword()); setShowPassword(true); }}>
              <RefreshCw size={15} />
            </button>
          </div>
        </Field>
      </div>

      <div className="sch-grid-2">
        <Field label="School / Contact Email (optional)">
          <input type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="n.dlamini@school.edu.za" />
        </Field>
        <Field label="Phone / WhatsApp Number">
          <input type="tel" value={phone} onChange={e => setPhone(e.target.value)} placeholder="082 123 4567" />
        </Field>
      </div>

      <RoleScopeFields scope={scope} setScope={setScope} allowedRoles={allowedRoles} />
    </Modal>
  );
}

function PersonModal({
  member,
  isSelf,
  roles,
  students,
  guardians,
  isSuperAdmin,
  allowedRoles,
  onClose,
  onChanged,
  onPasswordReset,
}: {
  member: Member;
  isSelf: boolean;
  roles: RoleAssignment[];
  students: Student[];
  guardians: Guardian[];
  isSuperAdmin: boolean;
  allowedRoles: SchRole[];
  onClose: () => void;
  onChanged: () => Promise<void>;
  onPasswordReset: (creds: AccountCredentials) => void;
}) {
  const { school, cohorts } = useSchool();
  const toast = useToast();
  const [addingRole, setAddingRole] = useState(false);
  const [scope, setScope] = useState<Scope>({ ...EMPTY_SCOPE, role: allowedRoles[0] ?? 'teacher' });
  const [editing, setEditing] = useState(false);
  const [editForm, setEditForm] = useState({
    full_name: member.full_name,
    username: member.username ?? '',
    email: member.email ?? '',
    phone: member.phone ?? '',
    avatar_url: member.avatar_url ?? '',
  });
  const [resetting, setResetting] = useState(false);
  const [newPassword, setNewPassword] = useState(() => generatePassword());
  const [showNewPassword, setShowNewPassword] = useState(true);
  const [busy, setBusy] = useState(false);

  const isTargetLeader = roles.some(r => r.role === 'admin' || r.role === 'super_admin');
  const canManageAccount = isSuperAdmin || !isTargetLeader;

  const removeRole = async (r: RoleAssignment) => {
    if (!confirm(`Remove the ${ROLE_LABELS[r.role]} role from ${member.full_name}?`)) return;
    try {
      must(await supabase.from('sch_role_assignments').delete().eq('id', r.id));
      toast.success('Role removed.');
      await onChanged();
    } catch (err) { toast.error(err); }
  };

  const addRole = async () => {
    if (!school) return;
    try {
      must(await supabase.from('sch_role_assignments').insert({
        school_id: school.id,
        user_id: member.user_id,
        role: scope.role,
        cohort_id: scope.cohort_id || null,
        grade: scope.grade || null,
        sport: scope.sport || null,
        subject: scope.subject.trim() || null,
      }));
      toast.success('Role added.');
      setAddingRole(false);
      await onChanged();
    } catch (err) { toast.error(err); }
  };

  const saveDetails = async () => {
    if (!school) return;
    setBusy(true);
    try {
      await updateSchoolAccount(member.user_id, {
        school_id: school.id,
        full_name: editForm.full_name.trim(),
        username: editForm.username.trim().toLowerCase().replace(/^@/, '') || undefined,
        email: editForm.email.trim(),
        phone: editForm.phone.trim(),
        avatar_url: editForm.avatar_url,
      });
      toast.success('Account details updated.');
      setEditing(false);
      await onChanged();
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  };

  const savePassword = async () => {
    if (!school) return;
    if (newPassword.length < 6) return toast.error('Password must be at least 6 characters.');
    setBusy(true);
    try {
      const res = await resetSchoolAccountPassword(school.id, member.user_id, newPassword);
      toast.success('Temporary password set.');
      onPasswordReset({
        full_name: res.full_name || member.full_name,
        username: res.username || member.username || member.email || '',
        password: newPassword,
        email: res.email ?? member.email,
        phone: res.phone ?? member.phone,
        roleLabel: roles.map(r => ROLE_LABELS[r.role]).join(', ') || 'Member',
        isReset: true,
      });
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  };

  const removeMember = async () => {
    if (!school) return;
    if (!confirm(`Delete ${member.full_name || member.username}'s account from ${school.name}?`)) return;
    setBusy(true);
    try {
      await removeSchoolAccount(school.id, member.user_id);
      toast.success('Account removed from school.');
      onClose();
      await onChanged();
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={member.full_name || member.username || 'Account Details'} onClose={onClose} wide>
      <div className="sch-person-meta">
        <div style={{ display: 'flex', gap: '.75rem', alignItems: 'center' }}>
          <span className="sch-avatar">
            {member.avatar_url
              ? <img src={member.avatar_url} alt="" style={{ width: '100%', height: '100%', borderRadius: '50%', objectFit: 'cover' }} />
              : initials(member.full_name)}
          </span>
          <div>
            <p className="sch-muted" style={{ margin: 0 }}>
              {member.username ? <strong>@{member.username}</strong> : null}
              {member.member_title ? ` · Title: ${member.member_title.replace('_', ' ')}` : ''}
            </p>
            <p className="sch-muted" style={{ margin: 0, fontSize: '.86rem' }}>
              {member.email || 'No email on file'}{member.phone ? ` · ${member.phone}` : ''}
            </p>
          </div>
        </div>

        {canManageAccount && (
          <div className="sch-person-actions">
            <button type="button" className="sch-btn sch-btn-ghost sch-btn-sm" onClick={() => { setEditing(v => !v); setResetting(false); }}>
              <Edit3 size={16} /> Edit details
            </button>
            <button type="button" className="sch-btn sch-btn-ghost sch-btn-sm" onClick={() => { setResetting(v => !v); setEditing(false); setNewPassword(generatePassword()); setShowNewPassword(true); }}>
              <KeyRound size={16} /> Reset password
            </button>
          </div>
        )}
      </div>

      {editing && school && (
        <div className="sch-inset">
          <div className="sch-grid-2">
            <Field label="Full name"><input value={editForm.full_name} onChange={e => setEditForm(f => ({ ...f, full_name: e.target.value }))} /></Field>
            <Field label="Username"><input value={editForm.username} onChange={e => setEditForm(f => ({ ...f, username: e.target.value.toLowerCase().replace(/\s+/g, '') }))} /></Field>
            <Field label="Email"><input type="email" value={editForm.email} onChange={e => setEditForm(f => ({ ...f, email: e.target.value }))} /></Field>
            <Field label="Phone"><input type="tel" value={editForm.phone} onChange={e => setEditForm(f => ({ ...f, phone: e.target.value }))} /></Field>
          </div>
          <Field label="Headshot">
            <input
              type="file"
              accept="image/*"
              onChange={async e => {
                const file = e.target.files?.[0];
                if (!file) return;
                try {
                  const url = await uploadSchoolPhoto(school.id, file);
                  setEditForm(f => ({ ...f, avatar_url: url }));
                  toast.success('Photo uploaded — click Save details.');
                } catch (err) { toast.error(err); }
              }}
            />
          </Field>
          <div className="sch-row-end">
            <button type="button" className="sch-btn sch-btn-ghost" onClick={() => setEditing(false)}>Cancel</button>
            <button type="button" className="sch-btn sch-btn-primary" onClick={saveDetails} disabled={busy}>{busy ? 'Saving…' : 'Save details'}</button>
          </div>
        </div>
      )}

      {resetting && (
        <div className="sch-inset">
          <Field label="Temporary password" hint="They will be prompted to create their own password upon logging in.">
            <div className="sch-password-row">
              <input type={showNewPassword ? 'text' : 'password'} value={newPassword} onChange={e => setNewPassword(e.target.value)} />
              <button type="button" className="sch-btn sch-btn-ghost sch-btn-sm" onClick={() => setShowNewPassword(s => !s)}>
                {showNewPassword ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
              <button type="button" className="sch-btn sch-btn-ghost sch-btn-sm" onClick={() => { setNewPassword(generatePassword()); setShowNewPassword(true); }}>
                <RefreshCw size={16} /> Generate
              </button>
            </div>
          </Field>
          <div className="sch-row-end">
            <button type="button" className="sch-btn sch-btn-ghost" onClick={() => setResetting(false)}>Cancel</button>
            <button type="button" className="sch-btn sch-btn-primary" onClick={savePassword} disabled={busy}>
              {busy ? 'Updating…' : 'Save & share password'}
            </button>
          </div>
        </div>
      )}

      <h3 className="sch-subhead">Assigned Roles</h3>
      <ul className="sch-list">
        {roles.map(r => (
          <li key={r.id} className="sch-list-row">
            <Badge tone="role">{ROLE_LABELS[r.role]}</Badge>
            <span className="sch-list-main">{describeScope(r, cohorts)}</span>
            {(isSuperAdmin || !['admin', 'super_admin'].includes(r.role)) && (
              <button className="sch-icon-btn" aria-label="Remove role" onClick={() => removeRole(r)}><Trash2 size={20} /></button>
            )}
          </li>
        ))}
      </ul>

      {guardians.length > 0 && (
        <>
          <h3 className="sch-subhead">Linked Learners</h3>
          <ul className="sch-list">
            {guardians.map(g => {
              const s = students.find(x => x.id === g.student_id);
              return (
                <li key={g.id} className="sch-list-row">
                  <span className="sch-list-main"><strong>{s ? fullName(s) : 'Learner'}</strong><small>{s?.grade}</small></span>
                </li>
              );
            })}
          </ul>
        </>
      )}

      {canManageAccount && (
        addingRole ? (
          <div className="sch-inset">
            <RoleScopeFields scope={scope} setScope={setScope} allowedRoles={allowedRoles} />
            <div className="sch-row-end">
              <button className="sch-btn sch-btn-ghost" onClick={() => setAddingRole(false)}>Cancel</button>
              <button className="sch-btn sch-btn-primary" onClick={addRole}>Assign role</button>
            </div>
          </div>
        ) : (
          <button className="sch-btn sch-btn-ghost sch-btn-block" onClick={() => setAddingRole(true)}>
            <UserPlus size={20} /> Assign additional role
          </button>
        )
      )}

      {canManageAccount && !isSelf && (
        <div style={{ marginTop: '1.25rem', paddingTop: '1rem', borderTop: '1px solid var(--sch-border)' }}>
          <button type="button" className="sch-btn sch-btn-ghost sch-danger" onClick={removeMember} disabled={busy}>
            <Trash2 size={18} /> Delete account from school
          </button>
        </div>
      )}
    </Modal>
  );
}
