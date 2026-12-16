import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Clock, Copy, Download, Edit3, Eye, EyeOff, KeyRound, Mail, MessageSquare,
  Printer, RefreshCw, Search, Send, Smartphone, Trash2, UserPlus, Users,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useSchool } from '../context/SchoolContext';
import {
  ROLE_LABELS, createSchoolAccount, describeScope, fullName, generatePassword, initials,
  loadAssignments, loadMembers, must, removeSchoolAccount, resetSchoolAccountPassword,
  sendCredentialsEmail, suggestUsername, supabase, updateSchoolAccount,
} from '../lib/api';
import { schoolsUrl } from '../lib/host';
import type { AccountCredentials, Guardian, Invite, Member, RoleAssignment, SchRole, Student } from '../lib/types';
import { Badge, Empty, Field, Loading, Modal, PageHeader, useToast } from '../components/ui';

type Scope = { role: SchRole; cohort_id: string; grade: string; sport: string; subject: string; student_id: string; relationship: string };
const EMPTY_SCOPE: Scope = { role: 'teacher', cohort_id: '', grade: '', sport: '', subject: '', student_id: '', relationship: 'Mother' };

const ROLE_HELP: Record<SchRole, string> = {
  super_admin: 'Full control of the school, including who is an admin.',
  admin: 'Manages people, classes and teams — for the whole school, or one grade or sport.',
  teacher: 'Plans lessons, captures marks and writes report comments for a grade or class.',
  coach: 'Runs a sport or a specific team (age group, boys or girls).',
  parent: 'Sees only their own child’s results, report cards and notices.',
};

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function normalizePhoneDigits(phone?: string | null): string {
  if (!phone) return '';
  const digits = phone.replace(/[^\d+]/g, '');
  if (digits.startsWith('+')) return digits.slice(1);
  if (digits.startsWith('0') && digits.length === 10) return `27${digits.slice(1)}`;
  return digits.replace(/\D/g, '');
}

/** Picks the role and exactly what it covers. Shared by "Create account" and "Add a role". */
function RoleScopeFields({ scope, setScope, students }: { scope: Scope; setScope: (s: Scope) => void; students: Student[] }) {
  const { cohorts, isSuperAdmin } = useSchool();
  const grades = [...new Set(cohorts.filter(c => c.grade).map(c => c.grade as string))].sort();
  const sports = [...new Set(cohorts.filter(c => c.sport).map(c => c.sport as string))].sort();
  const classes = cohorts.filter(c => c.kind === 'class');
  const teams = cohorts.filter(c => c.kind === 'team');
  const roles: SchRole[] = isSuperAdmin ? ['teacher', 'coach', 'parent', 'admin', 'super_admin'] : ['teacher', 'coach', 'parent'];
  const set = (patch: Partial<Scope>) => setScope({ ...scope, ...patch });
  const [studentQuery, setStudentQuery] = useState('');
  const matches = students.filter(s => fullName(s).toLowerCase().includes(studentQuery.toLowerCase())).slice(0, 8);

  return (
    <>
      <Field label="Role">
        <div className="sch-choice-grid">
          {roles.map(r => (
            <button type="button" key={r} className={`sch-choice ${scope.role === r ? 'active' : ''}`}
              onClick={() => setScope({ ...EMPTY_SCOPE, role: r })}>
              <strong>{ROLE_LABELS[r]}</strong>
              <small>{ROLE_HELP[r]}</small>
            </button>
          ))}
        </div>
      </Field>

      {scope.role === 'admin' && (
        <div className="sch-grid-2">
          <Field label="Grade (optional)" hint="Leave all blank for the whole school.">
            <select value={scope.grade} onChange={e => set({ grade: e.target.value, sport: '', cohort_id: '' })}>
              <option value="">— Whole school —</option>
              {grades.map(g => <option key={g}>{g}</option>)}
            </select>
          </Field>
          <Field label="Sport (optional)">
            <select value={scope.sport} onChange={e => set({ sport: e.target.value, grade: '', cohort_id: '' })}>
              <option value="">—</option>
              {sports.map(g => <option key={g}>{g}</option>)}
            </select>
          </Field>
        </div>
      )}

      {scope.role === 'teacher' && (
        <>
          <div className="sch-grid-2">
            <Field label="Class" hint="Choose a class, or a whole grade below.">
              <select value={scope.cohort_id} onChange={e => set({ cohort_id: e.target.value, grade: '' })}>
                <option value="">— Choose a class —</option>
                {classes.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </Field>
            <Field label="…or the whole grade">
              <select value={scope.grade} onChange={e => set({ grade: e.target.value, cohort_id: '' })}>
                <option value="">—</option>
                {grades.map(g => <option key={g}>{g}</option>)}
              </select>
            </Field>
          </div>
          <Field label="Subject (optional)" hint="e.g. Mathematics. Leave blank for a class teacher.">
            <input value={scope.subject} onChange={e => set({ subject: e.target.value })} />
          </Field>
        </>
      )}

      {scope.role === 'coach' && (
        <div className="sch-grid-2">
          <Field label="Team" hint="Sport · age group · boys / girls">
            <select value={scope.cohort_id} onChange={e => set({ cohort_id: e.target.value, sport: '' })}>
              <option value="">— Choose a team —</option>
              {teams.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </Field>
          <Field label="…or every team in a sport">
            <select value={scope.sport} onChange={e => set({ sport: e.target.value, cohort_id: '' })}>
              <option value="">—</option>
              {sports.map(g => <option key={g}>{g}</option>)}
            </select>
          </Field>
        </div>
      )}

      {scope.role === 'parent' && (
        <>
          <Field label="Their child" hint="Search by the learner’s name.">
            <div className="sch-search"><Search size={18} /><input value={studentQuery} onChange={e => setStudentQuery(e.target.value)} placeholder="Type a name…" /></div>
          </Field>
          <div className="sch-pick-list">
            {matches.map(s => (
              <button type="button" key={s.id} className={`sch-pick ${scope.student_id === s.id ? 'active' : ''}`} onClick={() => set({ student_id: s.id })}>
                {fullName(s)} <small>{s.grade}</small>
              </button>
            ))}
            {matches.length === 0 && <p className="sch-muted">No learners match. Add learners under Classes & Teams first.</p>}
          </div>
          <Field label="Relationship">
            <select value={scope.relationship} onChange={e => set({ relationship: e.target.value })}>
              {['Mother', 'Father', 'Guardian', 'Grandparent', 'Other'].map(r => <option key={r}>{r}</option>)}
            </select>
          </Field>
        </>
      )}
    </>
  );
}

function scopeIsValid(s: Scope): string | null {
  if (s.role === 'teacher' && !s.cohort_id && !s.grade) return 'Choose a class or a grade for this teacher.';
  if (s.role === 'coach' && !s.cohort_id && !s.sport) return 'Choose a team or a sport for this coach.';
  if (s.role === 'parent' && !s.student_id) return 'Choose the parent’s child.';
  return null;
}

function scopeRow(s: Scope) {
  return {
    role: s.role,
    cohort_id: s.cohort_id || null,
    grade: s.grade || null,
    sport: s.sport || null,
    subject: s.subject.trim() || null,
  };
}

/** Attach a role (and, for parents, the child link) to someone already in the school. */
async function grantRole(schoolId: string, userId: string, scope: Scope) {
  const hasParentRole = scope.role === 'parent' && (must(await supabase.from('sch_role_assignments').select('id')
    .eq('school_id', schoolId).eq('user_id', userId).eq('role', 'parent')) as unknown[]).length > 0;
  if (!hasParentRole) {
    must(await supabase.from('sch_role_assignments').insert({ school_id: schoolId, user_id: userId, ...scopeRow(scope) }));
  }
  if (scope.role === 'parent') {
    must(await supabase.from('sch_guardians').upsert(
      { school_id: schoolId, student_id: scope.student_id, user_id: userId, relationship: scope.relationship },
      { onConflict: 'student_id,user_id' },
    ));
  }
}

function CredentialsShareModal({
  credentials, schoolId, schoolName, onClose,
}: {
  credentials: AccountCredentials;
  schoolId: string;
  schoolName: string;
  onClose: () => void;
}) {
  const toast = useToast();
  const [sendingEmail, setSendingEmail] = useState(false);
  const [emailSent, setEmailSent] = useState(false);

  const loginUrl = schoolsUrl('/signin');
  const firstName = credentials.full_name.split(/\s+/)[0] || '';
  const message = credentials.isReset
    ? `Hi ${firstName},\n\nYour password for ${schoolName} on TutorMina Schools has been updated.\n\nSign in here: ${loginUrl}\nUsername: ${credentials.username}\nPassword: ${credentials.password}\n\nYou can sign in right away — no registration needed.`
    : `Hi ${firstName},\n\n${schoolName} has created your TutorMina Schools account (${credentials.roleLabel}). You can sign in right away — no registration needed.\n\nSign in here: ${loginUrl}\nUsername: ${credentials.username}\nPassword: ${credentials.password}`;

  const waDigits = normalizePhoneDigits(credentials.phone);
  const waHref = `https://wa.me/${waDigits}?text=${encodeURIComponent(message)}`;
  const smsHref = `sms:${credentials.phone ? encodeURIComponent(credentials.phone) : ''}?body=${encodeURIComponent(message)}`;
  const mailSubject = credentials.isReset
    ? `Your updated ${schoolName} login details`
    : `Your ${schoolName} TutorMina Schools login details`;
  const mailtoHref = `mailto:${encodeURIComponent(credentials.email ?? '')}?subject=${encodeURIComponent(mailSubject)}&body=${encodeURIComponent(message)}`;

  const copyText = (value: string, label: string) => {
    navigator.clipboard.writeText(value).then(
      () => toast.success(`${label} copied.`),
      () => toast.error('Could not copy to clipboard.'),
    );
  };

  const downloadSlip = () => {
    const blob = new Blob([message + '\n'], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${credentials.username.replace(/[^a-z0-9._-]/gi, '_')}-login.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const printSlip = () => {
    const win = window.open('', '_blank', 'width=640,height=520');
    if (!win) return toast.error('Please allow pop-ups to print the login card.');
    win.document.write(`<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(schoolName)} — Login Card</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; padding: 32px; color: #1f2933; }
    .card { border: 2px solid #2f6f4f; border-radius: 14px; padding: 24px 28px; max-width: 480px; margin: 0 auto; }
    h1 { margin: 0 0 4px; color: #2f6f4f; font-size: 22px; }
    .sub { margin: 0 0 18px; color: #52606d; font-size: 14px; }
    .row { display: flex; justify-content: space-between; gap: 12px; padding: 10px 0; border-bottom: 1px solid #e4ebe7; }
    .row:last-of-type { border-bottom: 0; }
    .label { color: #52606d; font-size: 14px; }
    .val { font-weight: 700; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 15px; word-break: break-all; }
    .foot { margin-top: 18px; font-size: 13px; color: #52606d; }
    @media print { body { padding: 0; } }
  </style>
</head>
<body>
  <div class="card">
    <h1>${escapeHtml(schoolName)}</h1>
    <p class="sub">TutorMina Schools · ${escapeHtml(credentials.full_name)} (${escapeHtml(credentials.roleLabel)})</p>
    <div class="row"><span class="label">Sign-in link</span><span class="val">${escapeHtml(loginUrl)}</span></div>
    <div class="row"><span class="label">Username</span><span class="val">${escapeHtml(credentials.username)}</span></div>
    <div class="row"><span class="label">Password</span><span class="val">${escapeHtml(credentials.password)}</span></div>
    <p class="foot">Sign in directly with the username and password above — no registration required.</p>
  </div>
  <script>window.onload = () => { window.print(); };</script>
</body>
</html>`);
    win.document.close();
  };

  const sendDirectEmail = async () => {
    if (!credentials.email) return;
    setSendingEmail(true);
    try {
      await sendCredentialsEmail({
        school_id: schoolId,
        to: credentials.email,
        full_name: credentials.full_name,
        role_label: credentials.roleLabel,
        username: credentials.username,
        password: credentials.password,
        login_url: loginUrl,
        is_reset: credentials.isReset,
      });
      setEmailSent(true);
      toast.success(`Login details emailed to ${credentials.email}.`);
    } catch (err) {
      toast.error(err);
    } finally {
      setSendingEmail(false);
    }
  };

  return (
    <Modal
      title={credentials.isReset ? 'New password ready' : 'Account created'}
      onClose={onClose}
      wide
      footer={<button className="sch-btn sch-btn-primary" onClick={onClose}>Done</button>}
    >
      <p>
        <strong>{credentials.full_name}</strong> can sign in immediately with these credentials — no registration needed.
      </p>

      <div className="sch-cred-box">
        <div className="sch-cred-row">
          <span>Sign-in link</span>
          <code>{loginUrl}</code>
          <button type="button" className="sch-btn sch-btn-ghost sch-btn-sm" onClick={() => copyText(loginUrl, 'Sign-in link')}><Copy size={16} /> Copy</button>
        </div>
        <div className="sch-cred-row">
          <span>Username</span>
          <code>{credentials.username}</code>
          <button type="button" className="sch-btn sch-btn-ghost sch-btn-sm" onClick={() => copyText(credentials.username, 'Username')}><Copy size={16} /> Copy</button>
        </div>
        <div className="sch-cred-row">
          <span>Password</span>
          <code>{credentials.password}</code>
          <button type="button" className="sch-btn sch-btn-ghost sch-btn-sm" onClick={() => copyText(credentials.password, 'Password')}><Copy size={16} /> Copy</button>
        </div>
      </div>

      <p className="sch-muted" style={{ marginTop: '.75rem' }}>
        Share or save these details now — the password won’t be displayed again after closing (you can always set a new one from their profile).
      </p>

      <div className="sch-share">
        <a className="sch-btn sch-btn-whatsapp" href={waHref} target="_blank" rel="noreferrer"><MessageSquare size={18} /> WhatsApp</a>
        <a className="sch-btn sch-btn-ghost" href={smsHref}><Smartphone size={18} /> SMS</a>
        <a className="sch-btn sch-btn-ghost" href={mailtoHref}><Mail size={18} /> Email app</a>
        {credentials.email && (
          <button type="button" className="sch-btn sch-btn-primary" onClick={sendDirectEmail} disabled={sendingEmail || emailSent}>
            <Send size={18} /> {emailSent ? 'Email sent' : sendingEmail ? 'Sending…' : 'Send email now'}
          </button>
        )}
        <button type="button" className="sch-btn sch-btn-ghost" onClick={() => copyText(message, 'Login message')}><Copy size={18} /> Copy message</button>
        <button type="button" className="sch-btn sch-btn-ghost" onClick={printSlip}><Printer size={18} /> Print card</button>
        <button type="button" className="sch-btn sch-btn-ghost" onClick={downloadSlip}><Download size={18} /> Download .txt</button>
      </div>
    </Modal>
  );
}

function LegacyInviteShare({ invite, schoolName, onClose }: { invite: { email: string; full_name: string; role: SchRole }; schoolName: string; onClose: () => void }) {
  const toast = useToast();
  const link = `${schoolsUrl('/join')}?email=${encodeURIComponent(invite.email)}&name=${encodeURIComponent(invite.full_name)}&school=${encodeURIComponent(schoolName)}`;
  const text = `Hi ${invite.full_name.split(' ')[0] || ''}, ${schoolName} has invited you to TutorMina Schools as a ${ROLE_LABELS[invite.role]}. Create your account here: ${link}`;
  return (
    <Modal title="Pending invite" onClose={onClose} footer={<button className="sch-btn sch-btn-primary" onClick={onClose}>Done</button>}>
      <p>Send <strong>{invite.full_name || invite.email}</strong> this link, or cancel it and create their account directly with a username and password.</p>
      <div className="sch-share">
        <a className="sch-btn sch-btn-whatsapp" href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer"><MessageSquare size={20} /> WhatsApp</a>
        <a className="sch-btn sch-btn-ghost" href={`mailto:${invite.email}?subject=${encodeURIComponent(`Your ${schoolName} invite`)}&body=${encodeURIComponent(text)}`}><Mail size={20} /> Email</a>
        <button className="sch-btn sch-btn-ghost" onClick={() => navigator.clipboard.writeText(link).then(() => toast.success('Link copied.'))}><Copy size={20} /> Copy link</button>
      </div>
    </Modal>
  );
}

export default function People() {
  const { user } = useAuth();
  const { school, cohorts, isSuperAdmin, refresh: refreshMe } = useSchool();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const [members, setMembers] = useState<Member[]>([]);
  const [roles, setRoles] = useState<RoleAssignment[]>([]);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [guardians, setGuardians] = useState<Guardian[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'all' | 'staff' | 'parents' | 'invites'>('all');
  const [query, setQuery] = useState('');
  const [adding, setAdding] = useState(params.get('add') === '1');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [sharedCreds, setSharedCreds] = useState<AccountCredentials | null>(null);
  const [sharedLegacyInvite, setSharedLegacyInvite] = useState<{ email: string; full_name: string; role: SchRole } | null>(null);

  const load = useCallback(async () => {
    if (!school) return;
    const [m, r, i, s, g] = await Promise.all([
      loadMembers(school.id),
      loadAssignments(school.id),
      supabase.from('sch_invites').select('*').eq('school_id', school.id).is('accepted_at', null).order('created_at', { ascending: false }),
      supabase.from('sch_students').select('*').eq('school_id', school.id).order('last_name'),
      supabase.from('sch_guardians').select('*').eq('school_id', school.id),
    ]);
    setMembers(m); setRoles(r);
    setInvites((i.data ?? []) as Invite[]);
    setStudents((s.data ?? []) as Student[]);
    setGuardians((g.data ?? []) as Guardian[]);
    setLoading(false);
  }, [school]);

  useEffect(() => { load(); }, [load]);

  const selected = useMemo(() => members.find(m => m.user_id === selectedId) ?? null, [members, selectedId]);
  const rolesOf = useCallback((userId: string) => roles.filter(r => r.user_id === userId), [roles]);

  const filtered = useMemo(() => members.filter(m => {
    const mine = rolesOf(m.user_id);
    if (tab === 'staff' && !mine.some(r => r.role !== 'parent')) return false;
    if (tab === 'parents' && !mine.some(r => r.role === 'parent')) return false;
    const q = query.trim().toLowerCase();
    return !q
      || m.full_name.toLowerCase().includes(q)
      || (m.username ?? '').toLowerCase().includes(q)
      || (m.email ?? '').toLowerCase().includes(q);
  }), [members, tab, query, rolesOf]);

  const closeAdd = () => { setAdding(false); if (params.get('add')) setParams({}, { replace: true }); };
  const visibleTabs: ('all' | 'staff' | 'parents' | 'invites')[] = invites.length > 0
    ? ['all', 'staff', 'parents', 'invites']
    : ['all', 'staff', 'parents'];

  return (
    <div className="sch-page">
      <PageHeader
        icon={<Users size={28} />}
        title="People & Accounts"
        subtitle="Create staff and parent accounts with a username and password, share their login details, and manage their roles."
        actions={<button className="sch-btn sch-btn-primary" onClick={() => setAdding(true)}><UserPlus size={20} /> Create account</button>}
      />

      <div className="sch-toolbar">
        <div className="sch-tabs" role="tablist">
          {visibleTabs.map(t => (
            <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? 'active' : ''} onClick={() => setTab(t)}>
              {t === 'all' ? 'Everyone' : t === 'staff' ? 'Staff' : t === 'parents' ? 'Parents' : `Pending invites (${invites.length})`}
            </button>
          ))}
        </div>
        {tab !== 'invites' && (
          <div className="sch-search">
            <Search size={18} />
            <input placeholder="Search by name, username or email" value={query} onChange={e => setQuery(e.target.value)} />
          </div>
        )}
      </div>

      {loading ? <Loading /> : tab === 'invites' ? (
        invites.length === 0 ? <Empty icon={<Clock size={36} />} title="No pending invites" /> : (
          <div className="sch-card"><ul className="sch-list">
            {invites.map(i => (
              <li key={i.id} className="sch-list-row">
                <span className="sch-avatar">{initials(i.full_name || i.email)}</span>
                <span className="sch-list-main"><strong>{i.full_name || i.email}</strong><small>{i.email} · {ROLE_LABELS[i.role]}{i.student_id ? ` of ${fullName(students.find(s => s.id === i.student_id) ?? { first_name: '', last_name: '' })}` : ''}</small></span>
                <button className="sch-btn sch-btn-ghost sch-btn-sm" onClick={() => setSharedLegacyInvite(i)}>Share</button>
                <button className="sch-icon-btn" aria-label="Cancel invite" onClick={async () => {
                  await supabase.from('sch_invites').delete().eq('id', i.id); toast.success('Invite cancelled.'); load();
                }}><Trash2 size={20} /></button>
              </li>
            ))}
          </ul></div>
        )
      ) : filtered.length === 0 ? <Empty icon={<Users size={36} />} title="Nobody here yet" text="Tap “Create account” to set up your first teacher, coach, or parent account." /> : (
        <div className="sch-card"><ul className="sch-list">
          {filtered.map(m => (
            <li key={m.id}>
              <button className="sch-list-row" onClick={() => setSelectedId(m.user_id)}>
                <span className="sch-avatar">{initials(m.full_name || m.username || m.email || '')}</span>
                <span className="sch-list-main">
                  <strong>{m.full_name || m.username || m.email}</strong>
                  {(m.username || m.email) && (
                    <small className="sch-muted">
                      {m.username ? `@${m.username}` : ''}{m.username && m.email ? ' · ' : ''}{m.email ?? ''}
                    </small>
                  )}
                  <span className="sch-chips">
                    {rolesOf(m.user_id).map(r => <Badge key={r.id} tone="role">{ROLE_LABELS[r.role]}{r.role !== 'parent' && r.role !== 'super_admin' ? ` · ${describeScope(r, cohorts)}` : ''}</Badge>)}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul></div>
      )}

      {adding && school && (
        <CreateAccountModal
          members={members}
          students={students}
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
          canGrantAdmin={isSuperAdmin}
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

      {sharedLegacyInvite && school && (
        <LegacyInviteShare
          invite={sharedLegacyInvite}
          schoolName={school.name}
          onClose={() => setSharedLegacyInvite(null)}
        />
      )}
    </div>
  );
}

function CreateAccountModal({ members, students, onClose, onDone }: {
  members: Member[];
  students: Student[];
  onClose: () => void;
  onDone: (creds: AccountCredentials | null) => void;
}) {
  const { school } = useSchool();
  const toast = useToast();
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [usernameEdited, setUsernameEdited] = useState(false);
  const [password, setPassword] = useState(() => generatePassword());
  const [showPassword, setShowPassword] = useState(true);
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [scope, setScope] = useState<Scope>(EMPTY_SCOPE);
  const [busy, setBusy] = useState(false);

  const handleNameChange = (value: string) => {
    setName(value);
    if (!usernameEdited) {
      setUsername(suggestUsername(value));
    }
  };

  const save = async () => {
    if (!school) return;
    const cleanName = name.trim();
    const cleanUsername = username.trim().toLowerCase().replace(/^@/, '');
    const cleanEmail = email.trim().toLowerCase();

    if (!cleanName) return toast.error('Enter their full name.');
    if (!/^[a-z0-9][a-z0-9._-]{2,31}$/.test(cleanUsername)) {
      return toast.error('Username must be 3–32 characters using lowercase letters, numbers, dots, underscores, or hyphens.');
    }
    if (password.length < 6) return toast.error('Password must be at least 6 characters.');
    const problem = scopeIsValid(scope);
    if (problem) return toast.error(problem);

    const existing = members.find(m =>
      (m.username && m.username.toLowerCase() === cleanUsername)
      || (cleanEmail && (m.email ?? '').toLowerCase() === cleanEmail),
    );
    if (existing) {
      return toast.error(`${existing.full_name || existing.username || existing.email} already has an account in this school. Click their name to add another role or reset their password.`);
    }

    setBusy(true);
    try {
      const created = await createSchoolAccount({
        school_id: school.id,
        full_name: cleanName,
        username: cleanUsername,
        password,
        email: cleanEmail || null,
        phone: phone.trim() || null,
        role: scope.role,
        cohort_id: scope.cohort_id || null,
        grade: scope.grade || null,
        sport: scope.sport || null,
        subject: scope.subject.trim() || null,
        student_id: scope.role === 'parent' ? scope.student_id : null,
        relationship: scope.role === 'parent' ? scope.relationship : null,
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
      <p className="sch-muted" style={{ marginTop: 0 }}>
        Set a username and password for this person. You’ll be able to share their login details straight away via WhatsApp, SMS, email, copy, or a printable card.
      </p>

      <div className="sch-grid-2">
        <Field label="Full name">
          <input value={name} onChange={e => handleNameChange(e.target.value)} placeholder="e.g. Mrs N. Dlamini" />
        </Field>
        <Field label="Username" hint="Used to sign in (lowercase, no spaces).">
          <input
            value={username}
            onChange={e => { setUsernameEdited(true); setUsername(e.target.value.toLowerCase().replace(/\s+/g, '')); }}
            placeholder="e.g. n.dlamini"
            autoComplete="off"
          />
        </Field>
      </div>

      <Field label="Password" hint="At least 6 characters. You can edit it or generate a new one.">
        <div className="sch-password-row">
          <input
            type={showPassword ? 'text' : 'password'}
            value={password}
            onChange={e => setPassword(e.target.value)}
            autoComplete="new-password"
          />
          <button
            type="button"
            className="sch-btn sch-btn-ghost sch-btn-sm"
            onClick={() => setShowPassword(s => !s)}
            aria-label={showPassword ? 'Hide password' : 'Show password'}
          >
            {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
          </button>
          <button
            type="button"
            className="sch-btn sch-btn-ghost sch-btn-sm"
            onClick={() => { setPassword(generatePassword()); setShowPassword(true); }}
          >
            <RefreshCw size={16} /> Generate
          </button>
        </div>
      </Field>

      <div className="sch-grid-2">
        <Field label="Email address (optional)" hint="For email sharing and optional email sign-in.">
          <input type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="name@example.com" />
        </Field>
        <Field label="Phone / WhatsApp (optional)" hint="Pre-fills WhatsApp and SMS sharing.">
          <input type="tel" value={phone} onChange={e => setPhone(e.target.value)} placeholder="e.g. 082 123 4567" />
        </Field>
      </div>

      <RoleScopeFields scope={scope} setScope={setScope} students={students} />
    </Modal>
  );
}

function PersonModal({ member, isSelf, roles, students, guardians, canGrantAdmin, onClose, onChanged, onPasswordReset }: {
  member: Member;
  isSelf: boolean;
  roles: RoleAssignment[];
  students: Student[];
  guardians: Guardian[];
  canGrantAdmin: boolean;
  onClose: () => void;
  onChanged: () => Promise<void>;
  onPasswordReset: (creds: AccountCredentials) => void;
}) {
  const { school, cohorts } = useSchool();
  const toast = useToast();
  const [addingRole, setAddingRole] = useState(false);
  const [scope, setScope] = useState<Scope>(EMPTY_SCOPE);
  const [editing, setEditing] = useState(false);
  const [editForm, setEditForm] = useState({
    full_name: member.full_name,
    username: member.username ?? '',
    email: member.email ?? '',
    phone: member.phone ?? '',
  });
  const [resetting, setResetting] = useState(false);
  const [newPassword, setNewPassword] = useState(() => generatePassword());
  const [showNewPassword, setShowNewPassword] = useState(true);
  const [busy, setBusy] = useState(false);

  const isTargetAdmin = roles.some(r => r.role === 'admin' || r.role === 'super_admin');
  const canManageAccount = canGrantAdmin || !isTargetAdmin;

  const removeRole = async (r: RoleAssignment) => {
    if (!confirm(`Remove the ${ROLE_LABELS[r.role]} role (${describeScope(r, cohorts)}) from ${member.full_name}?`)) return;
    try {
      must(await supabase.from('sch_role_assignments').delete().eq('id', r.id));
      toast.success('Role removed.');
      await onChanged();
    } catch (err) { toast.error(err); }
  };

  const addRole = async () => {
    if (!school) return;
    const problem = scopeIsValid(scope);
    if (problem) return toast.error(problem);
    try {
      await grantRole(school.id, member.user_id, scope);
      toast.success('Role added.');
      setAddingRole(false);
      setScope(EMPTY_SCOPE);
      await onChanged();
    } catch (err) { toast.error(err); }
  };

  const unlinkChild = async (g: Guardian) => {
    try {
      must(await supabase.from('sch_guardians').delete().eq('id', g.id));
      toast.success('Child unlinked.');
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
      toast.success('Password updated.');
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
    if (!confirm(`Remove ${member.full_name || member.username || member.email} from ${school.name}? They will lose access immediately.`)) return;
    setBusy(true);
    try {
      await removeSchoolAccount(school.id, member.user_id);
      toast.success('Person removed from school.');
      onClose();
      await onChanged();
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={member.full_name || member.username || member.email || 'Person'} onClose={onClose} wide>
      <div className="sch-person-meta">
        <p className="sch-muted" style={{ margin: 0 }}>
          {member.username ? <><strong>@{member.username}</strong></> : null}
          {member.username && member.email ? ' · ' : null}
          {member.email ?? (!member.username ? 'No email on file' : null)}
          {member.phone ? ` · ${member.phone}` : ''}
        </p>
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

      {editing && (
        <div className="sch-inset">
          <div className="sch-grid-2">
            <Field label="Full name">
              <input value={editForm.full_name} onChange={e => setEditForm(f => ({ ...f, full_name: e.target.value }))} />
            </Field>
            <Field label="Username">
              <input value={editForm.username} onChange={e => setEditForm(f => ({ ...f, username: e.target.value.toLowerCase().replace(/\s+/g, '') }))} placeholder="e.g. n.dlamini" />
            </Field>
            <Field label="Email (optional)">
              <input type="email" value={editForm.email} onChange={e => setEditForm(f => ({ ...f, email: e.target.value }))} />
            </Field>
            <Field label="Phone / WhatsApp (optional)">
              <input type="tel" value={editForm.phone} onChange={e => setEditForm(f => ({ ...f, phone: e.target.value }))} />
            </Field>
          </div>
          <div className="sch-row-end">
            <button type="button" className="sch-btn sch-btn-ghost" onClick={() => setEditing(false)}>Cancel</button>
            <button type="button" className="sch-btn sch-btn-primary" onClick={saveDetails} disabled={busy}>{busy ? 'Saving…' : 'Save details'}</button>
          </div>
        </div>
      )}

      {resetting && (
        <div className="sch-inset">
          <Field label="New password" hint="After saving, you can share the updated credentials via WhatsApp, SMS, email, copy, or print.">
            <div className="sch-password-row">
              <input
                type={showNewPassword ? 'text' : 'password'}
                value={newPassword}
                onChange={e => setNewPassword(e.target.value)}
                autoComplete="new-password"
              />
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

      <h3 className="sch-subhead">Roles</h3>
      <ul className="sch-list">
        {roles.map(r => (
          <li key={r.id} className="sch-list-row">
            <Badge tone="role">{ROLE_LABELS[r.role]}</Badge>
            <span className="sch-list-main">{describeScope(r, cohorts)}</span>
            {(canGrantAdmin || !['admin', 'super_admin'].includes(r.role)) && (
              <button className="sch-icon-btn" aria-label="Remove role" onClick={() => removeRole(r)}><Trash2 size={20} /></button>
            )}
          </li>
        ))}
      </ul>

      {guardians.length > 0 && (
        <>
          <h3 className="sch-subhead">Children</h3>
          <ul className="sch-list">
            {guardians.map(g => {
              const s = students.find(x => x.id === g.student_id);
              return (
                <li key={g.id} className="sch-list-row">
                  <span className="sch-list-main"><strong>{s ? fullName(s) : 'Learner'}</strong><small>{g.relationship} · {s?.grade}</small></span>
                  <button className="sch-icon-btn" aria-label="Unlink child" onClick={() => unlinkChild(g)}><Trash2 size={20} /></button>
                </li>
              );
            })}
          </ul>
        </>
      )}

      {addingRole ? (
        <div className="sch-inset">
          <RoleScopeFields scope={scope} setScope={setScope} students={students} />
          <div className="sch-row-end">
            <button className="sch-btn sch-btn-ghost" onClick={() => setAddingRole(false)}>Cancel</button>
            <button className="sch-btn sch-btn-primary" onClick={addRole}>Save role</button>
          </div>
        </div>
      ) : (
        <button className="sch-btn sch-btn-ghost sch-btn-block" onClick={() => setAddingRole(true)}><UserPlus size={20} /> Add another role or child</button>
      )}

      {canManageAccount && !isSelf && (
        <div style={{ marginTop: '1.25rem', paddingTop: '1rem', borderTop: '1px solid var(--sch-border)' }}>
          <button type="button" className="sch-btn sch-btn-ghost sch-danger" onClick={removeMember} disabled={busy}>
            <Trash2 size={18} /> Remove from school
          </button>
        </div>
      )}
    </Modal>
  );
}
