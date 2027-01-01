import { useMemo, useState } from 'react';
import {
  ArrowLeft, ArrowRight, Building2, CheckCircle2, Lightbulb, Palette, Plus, Shield,
  Sparkles, Trash2, Trophy, Upload, Users,
} from 'lucide-react';
import { useSchool } from '../context/SchoolContext';
import {
  ROLE_LABELS, createSchoolAccount, generatePassword, must, suggestUsername,
  supabase, uploadSchoolFile, uploadSchoolPhoto,
} from '../lib/api';
import { gradesForPhase } from '../lib/grades';
import { brandStyle } from '../lib/brand';
import {
  BUILT_IN_ROLES, EMPTY_PERSON, MAX_ADMIN_LOGINS, ROLE_PRESETS, newOrganogramRoleId,
} from '../lib/organogram';
import type {
  AccountCredentials, GenderPolicy, MixedClassPolicy, OrganogramPerson, OrganogramRole,
  School, SchoolOrganogram, TeamGender,
} from '../lib/types';
import CredentialsShareModal from '../components/CredentialsShareModal';
import Collapsible from '../components/Collapsible';
import { Field, useToast } from '../components/ui';

const FONT_OPTIONS = ['Inter', 'Poppins', 'Montserrat', 'Roboto', 'Open Sans', 'Georgia', 'Merriweather', 'Lora'];

function rgbToHex(rgb: string): string {
  const parts = rgb.split(',').map(n => Math.max(0, Math.min(255, parseInt(n.trim(), 10) || 0)));
  const [r = 47, g = 111, b = 79] = parts;
  return '#' + [r, g, b].map(x => x.toString(16).padStart(2, '0')).join('');
}

function hexToRgb(hex: string): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return '47, 111, 79';
  return `${parseInt(clean.slice(0, 2), 16)}, ${parseInt(clean.slice(2, 4), 16)}, ${parseInt(clean.slice(4, 6), 16)}`;
}

const RGB_OK = /^\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*$/;

interface DraftClass {
  id: string;
  class_name: string;
  teacher_first: string;
  teacher_last: string;
  teacher_email: string;
  teacher_phone: string;
}

interface DraftGradeBlock {
  grade: string;
  classes: DraftClass[];
}

interface DraftExtraMural {
  id: string;
  name: string;
  grade: string;
  gender: TeamGender;
  coach_first: string;
  coach_last: string;
  coach_phone: string;
  coach_email: string;
}

interface DraftAdminRole {
  id: string;
  role: 'super_admin' | 'admin';
  first_name: string;
  last_name: string;
  email: string;
  phone: string;
}

type OrgPersonKey = 'principal' | 'vice_principal' | 'school_manager' | 'finance_manager' | 'hr_manager';

const isFilled = (p?: OrganogramPerson | null) => !!(p && (p.first_name.trim() || p.last_name.trim()));

/** Contact fields for one organogram role. Optional: blank roles are simply not saved. */
function PersonFields({
  person,
  onChange,
  onRemove,
  allowLogin = true,
}: {
  person: OrganogramPerson;
  onChange: (next: OrganogramPerson) => void;
  onRemove?: () => void;
  allowLogin?: boolean;
}) {
  return (
    <>
      <div className="sch-grid-2">
        <Field label="Name"><input value={person.first_name} onChange={e => onChange({ ...person, first_name: e.target.value })} placeholder="First name" /></Field>
        <Field label="Surname"><input value={person.last_name} onChange={e => onChange({ ...person, last_name: e.target.value })} placeholder="Surname" /></Field>
        <Field label="Email"><input type="email" value={person.email} onChange={e => onChange({ ...person, email: e.target.value })} placeholder="name@school.edu.za" /></Field>
        <Field label="Phone number"><input type="tel" value={person.phone} onChange={e => onChange({ ...person, phone: e.target.value })} placeholder="082 000 0000" /></Field>
      </div>
      <div className="sch-role-foot">
        {allowLogin ? (
          <label className="sch-check-inline">
            <input type="checkbox" checked={!!person.admin_login} onChange={e => onChange({ ...person, admin_login: e.target.checked })} />
            Create an Admin login (manages classes, teachers and extra-murals)
          </label>
        ) : <span />}
        {onRemove && (
          <button type="button" className="sch-btn sch-btn-ghost sch-btn-sm sch-danger" onClick={onRemove}>
            <Trash2 size={16} /> Remove role
          </button>
        )}
      </div>
    </>
  );
}

function AddRoleBar({
  category,
  onAdd,
}: {
  category: OrganogramRole['category'];
  onAdd: (title: string) => void;
}) {
  const [choice, setChoice] = useState('');
  const [custom, setCustom] = useState('');
  const title = choice === '__custom__' ? custom.trim() : choice;
  return (
    <div className="sch-add-role">
      <select value={choice} onChange={e => setChoice(e.target.value)} aria-label="Choose a role to add">
        <option value="">Add another role…</option>
        {ROLE_PRESETS[category].map(t => <option key={t} value={t}>{t}</option>)}
        <option value="__custom__">Custom role…</option>
      </select>
      {choice === '__custom__' && (
        <input value={custom} onChange={e => setCustom(e.target.value)} placeholder="Type the role title" aria-label="Custom role title" />
      )}
      <button
        type="button"
        className="sch-btn sch-btn-ghost sch-btn-sm"
        disabled={!title}
        onClick={() => { onAdd(title); setChoice(''); setCustom(''); }}
      >
        <Plus size={16} /> Add role
      </button>
    </div>
  );
}

export default function OnboardingWizard({ school }: { school: School }) {
  const { refresh } = useSchool();
  const toast = useToast();
  const [step, setStep] = useState<1 | 2 | 3 | 4 | 5>(1);
  const [busy, setBusy] = useState(false);
  const [createdCredentials, setCreatedCredentials] = useState<AccountCredentials[] | null>(null);
  const [finished, setFinished] = useState(false);

  const availableGrades = gradesForPhase(school.school_phase);

  // Step 1: Identity & Structure
  const [logoUrl, setLogoUrl] = useState<string | null>(school.logo_url);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [primaryRgb, setPrimaryRgb] = useState(school.primary_color_rgb || '47, 111, 79');
  const [secondaryRgb, setSecondaryRgb] = useState(school.secondary_color_rgb || '217, 164, 65');
  const [fontFamily, setFontFamily] = useState(school.font_family || 'Inter');
  const [identityNotes, setIdentityNotes] = useState(school.identity_notes || '');
  const [identityDocFile, setIdentityDocFile] = useState<File | null>(null);
  const [genderPolicy, setGenderPolicy] = useState<GenderPolicy>(school.gender_policy || 'mixed');
  const [mixedClassPolicy, setMixedClassPolicy] = useState<MixedClassPolicy>(school.mixed_class_policy || 'mixed_classes');

  // Step 2: Organogram (built-in roles plus any roles the Super Admin adds)
  const [organogram, setOrganogram] = useState<SchoolOrganogram>({
    principal: school.organogram?.principal ?? { ...EMPTY_PERSON },
    vice_principal: school.organogram?.vice_principal ?? { ...EMPTY_PERSON },
    school_manager: school.organogram?.school_manager ?? { ...EMPTY_PERSON },
    finance_manager: school.organogram?.finance_manager ?? { ...EMPTY_PERSON },
    hr_manager: school.organogram?.hr_manager ?? { ...EMPTY_PERSON },
    extra_roles: school.organogram?.extra_roles ?? [],
  });

  // Step 3: Grades & Classes
  const [gradeBlocks, setGradeBlocks] = useState<DraftGradeBlock[]>([]);
  const [gradeToAdd, setGradeToAdd] = useState(availableGrades[0] ?? 'Grade 1');

  // Step 4: Extra-Murals
  const [extraMurals, setExtraMurals] = useState<DraftExtraMural[]>([]);

  // Step 5: Super Admin #2 and Admin drafts
  const [adminDrafts, setAdminDrafts] = useState<DraftAdminRole[]>([]);

  const extraRoles = organogram.extra_roles ?? [];
  const orgPeople = useMemo(() => {
    return [
      ...(['principal', 'vice_principal', 'school_manager', 'finance_manager', 'hr_manager'] as OrgPersonKey[])
        .map(k => ({ key: k as string, title: '', person: organogram[k] ?? EMPTY_PERSON })),
      ...extraRoles.map(r => ({ key: r.id, title: r.title, person: r })),
    ];
  }, [organogram, extraRoles]);

  const orgAdminLogins = orgPeople.filter(p => p.person.admin_login).length;
  const adminLoginsUsed = adminDrafts.filter(a => a.role === 'admin').length + orgAdminLogins;

  const setFixed = (key: OrgPersonKey, next: OrganogramPerson) =>
    setOrganogram(o => ({ ...o, [key]: next }));

  const setExtra = (id: string, patch: Partial<OrganogramRole>) =>
    setOrganogram(o => ({ ...o, extra_roles: (o.extra_roles ?? []).map(r => r.id === id ? { ...r, ...patch } : r) }));

  const addExtra = (category: OrganogramRole['category'], title: string) =>
    setOrganogram(o => ({
      ...o,
      extra_roles: [...(o.extra_roles ?? []), { id: newOrganogramRoleId(), title, category, ...EMPTY_PERSON }],
    }));

  const removeExtra = (id: string) =>
    setOrganogram(o => ({ ...o, extra_roles: (o.extra_roles ?? []).filter(r => r.id !== id) }));

  // Progress for the checklist in the tips panel
  const progress = {
    brand: RGB_OK.test(primaryRgb) && (!!logoUrl || RGB_OK.test(secondaryRgb)),
    leadership: isFilled(organogram.principal),
    grades: gradeBlocks.length > 0,
    extraMurals: extraMurals.some(e => e.name.trim()),
  };

  const handleLogoUpload = async (file: File | null) => {
    if (!file) return;
    setUploadingLogo(true);
    try {
      const url = await uploadSchoolPhoto(school.id, file);
      setLogoUrl(url);
      toast.success('School emblem uploaded.');
    } catch (err) {
      toast.error(err);
    } finally {
      setUploadingLogo(false);
    }
  };

  const addGradeBlock = () => {
    if (!gradeToAdd) return;
    if (gradeBlocks.some(g => g.grade === gradeToAdd)) {
      return toast.info(`${gradeToAdd} is already in your rollout list below.`);
    }
    setGradeBlocks(prev => [
      ...prev,
      {
        grade: gradeToAdd,
        classes: [{ id: crypto.randomUUID(), class_name: `${gradeToAdd}A`, teacher_first: '', teacher_last: '', teacher_email: '', teacher_phone: '' }],
      },
    ]);
  };

  const addClassToGrade = (grade: string) => {
    setGradeBlocks(prev => prev.map(g => {
      if (g.grade !== grade) return g;
      const letter = String.fromCharCode(65 + (g.classes.length % 26));
      return {
        ...g,
        classes: [...g.classes, { id: crypto.randomUUID(), class_name: `${grade}${letter}`, teacher_first: '', teacher_last: '', teacher_email: '', teacher_phone: '' }],
      };
    }));
  };

  const updateClassInGrade = (grade: string, classId: string, patch: Partial<DraftClass>) => {
    setGradeBlocks(prev => prev.map(g => g.grade !== grade ? g : {
      ...g,
      classes: g.classes.map(c => c.id === classId ? { ...c, ...patch } : c),
    }));
  };

  const removeClassFromGrade = (grade: string, classId: string) => {
    setGradeBlocks(prev => prev
      .map(g => g.grade !== grade ? g : { ...g, classes: g.classes.filter(c => c.id !== classId) })
      .filter(g => g.classes.length > 0));
  };

  const addExtraMural = () => {
    const defaultGender: TeamGender = genderPolicy === 'boys_only' ? 'boys' : genderPolicy === 'girls_only' ? 'girls' : 'mixed';
    setExtraMurals(prev => [
      ...prev,
      { id: crypto.randomUUID(), name: '', grade: availableGrades[0] ?? 'All Grades', gender: defaultGender, coach_first: '', coach_last: '', coach_phone: '', coach_email: '' },
    ]);
  };

  const extraSuperCount = adminDrafts.filter(a => a.role === 'super_admin').length;

  const addAdminDraft = (role: 'super_admin' | 'admin') => {
    if (role === 'super_admin' && extraSuperCount >= 1) {
      return toast.info('A school can have at most 2 Super Admins (including you).');
    }
    if (role === 'admin' && adminLoginsUsed >= MAX_ADMIN_LOGINS) {
      return toast.info(`A school can have at most ${MAX_ADMIN_LOGINS} Admin logins.`);
    }
    setAdminDrafts(prev => [...prev, { id: crypto.randomUUID(), role, first_name: '', last_name: '', email: '', phone: '' }]);
  };

  const completeOnboarding = async () => {
    // Check the admin cap and required emails before anything is saved.
    if (adminLoginsUsed > MAX_ADMIN_LOGINS) {
      return toast.error(`You have ${adminLoginsUsed} Admin logins. The maximum is ${MAX_ADMIN_LOGINS}; untick some before finishing.`);
    }
    const missingEmail = orgPeople.find(p => p.person.admin_login && !p.person.email.trim());
    if (missingEmail) {
      return toast.error(`Add an email for ${missingEmail.person.first_name || 'the person'} before creating their Admin login, or untick it.`);
    }

    setBusy(true);
    const provisioned: AccountCredentials[] = [];
    const provisionedByKey = new Map<string, string>();

    try {
      let identityDocPath = school.identity_doc_path;
      if (identityDocFile) {
        identityDocPath = await uploadSchoolFile(school.id, identityDocFile);
      }

      // 1. Save the school profile and mark onboarding complete
      must(await supabase.from('sch_schools').update({
        logo_url: logoUrl,
        primary_color_rgb: primaryRgb.trim(),
        secondary_color_rgb: secondaryRgb.trim(),
        font_family: fontFamily,
        identity_notes: identityNotes.trim() || null,
        identity_doc_path: identityDocPath,
        gender_policy: genderPolicy,
        mixed_class_policy: genderPolicy === 'mixed' ? mixedClassPolicy : null,
        organogram,
        onboarding_completed: true,
      }).eq('id', school.id));

      // 2. Super Admin #2 and Admin drafts
      for (const adm of adminDrafts) {
        if (!adm.first_name.trim() && !adm.last_name.trim()) continue;
        const fullName = `${adm.first_name.trim()} ${adm.last_name.trim()}`.trim();
        const pw = generatePassword();
        const uname = suggestUsername(fullName) || `admin.${provisioned.length + 1}`;
        const created = await createSchoolAccount({
          school_id: school.id,
          full_name: fullName,
          first_name: adm.first_name.trim(),
          last_name: adm.last_name.trim(),
          username: '',
          password: pw,
          email: adm.email.trim() || null,
          phone: adm.phone.trim() || null,
          role: adm.role,
          member_title: adm.role,
          must_reset_password: true,
        });
        provisionedByKey.set((adm.email.trim() || uname).toLowerCase(), created.user_id);
        provisioned.push({ full_name: created.full_name, username: created.username, password: pw, email: created.email, phone: created.phone, roleLabel: ROLE_LABELS[adm.role] });
      }

      // 2b. Organogram roles that were given an Admin login
      for (const { title, person } of orgPeople) {
        if (!person.admin_login || !isFilled(person)) continue;
        const fullName = `${person.first_name.trim()} ${person.last_name.trim()}`.trim();
        const pw = generatePassword();
        const created = await createSchoolAccount({
          school_id: school.id,
          full_name: fullName,
          first_name: person.first_name.trim(),
          last_name: person.last_name.trim(),
          username: '',
          password: pw,
          email: person.email.trim() || null,
          phone: person.phone.trim() || null,
          role: 'admin',
          member_title: 'admin',
          must_reset_password: true,
        });
        provisioned.push({
          full_name: created.full_name,
          username: created.username,
          password: pw,
          email: created.email,
          phone: created.phone,
          roleLabel: title ? `${title} (Admin)` : ROLE_LABELS.admin,
        });
      }

      // 3. Grades & Classes + Teachers
      for (const block of gradeBlocks) {
        for (const cls of block.classes) {
          if (!cls.class_name.trim()) continue;
          let teacherUid: string | null = null;
          const hasTeacher = !!(cls.teacher_first.trim() || cls.teacher_last.trim());
          if (hasTeacher) {
            const tFull = `${cls.teacher_first.trim()} ${cls.teacher_last.trim()}`.trim();
            const dedupeKey = (cls.teacher_email.trim() || tFull).toLowerCase();
            if (provisionedByKey.has(dedupeKey)) {
              teacherUid = provisionedByKey.get(dedupeKey)!;
            } else {
              const pw = generatePassword();
              const created = await createSchoolAccount({
                school_id: school.id,
                full_name: tFull,
                first_name: cls.teacher_first.trim(),
                last_name: cls.teacher_last.trim(),
                username: '',
                password: pw,
                email: cls.teacher_email.trim() || null,
                phone: cls.teacher_phone.trim() || null,
                role: 'teacher',
                member_title: 'teacher',
                must_reset_password: true,
                grade: block.grade,
              });
              teacherUid = created.user_id;
              provisionedByKey.set(dedupeKey, teacherUid);
              provisioned.push({ full_name: created.full_name, username: created.username, password: pw, email: created.email, phone: created.phone, roleLabel: `Teacher (${cls.class_name.trim()})` });
            }
          }

          const cohortRows = must(await supabase.from('sch_cohorts').insert({
            school_id: school.id,
            kind: 'class',
            name: cls.class_name.trim(),
            grade: block.grade,
            class_label: cls.class_name.trim(),
            teacher_id: teacherUid,
          }).select('*')) as { id: string }[];

          if (teacherUid && cohortRows[0]?.id) {
            await supabase.from('sch_role_assignments').insert({ school_id: school.id, user_id: teacherUid, role: 'teacher', cohort_id: cohortRows[0].id, grade: block.grade });
          }
        }
      }

      // 4. Extra-Murals + Coaches
      for (const em of extraMurals) {
        if (!em.name.trim()) continue;
        let coachUid: string | null = null;
        const hasCoach = !!(em.coach_first.trim() || em.coach_last.trim());
        if (hasCoach) {
          const cFull = `${em.coach_first.trim()} ${em.coach_last.trim()}`.trim();
          const dedupeKey = `coach:${(em.coach_phone.trim() || cFull).toLowerCase()}`;
          if (provisionedByKey.has(dedupeKey)) {
            coachUid = provisionedByKey.get(dedupeKey)!;
          } else {
            const pw = generatePassword();
            const created = await createSchoolAccount({
              school_id: school.id,
              full_name: cFull,
              first_name: em.coach_first.trim(),
              last_name: em.coach_last.trim(),
              username: '',
              password: pw,
              email: em.coach_email.trim() || null,
              phone: em.coach_phone.trim() || null,
              role: 'coach',
              member_title: 'coach',
              must_reset_password: true,
              sport: em.name.trim(),
            });
            coachUid = created.user_id;
            provisionedByKey.set(dedupeKey, coachUid);
            provisioned.push({ full_name: created.full_name, username: created.username, password: pw, email: created.email, phone: created.phone, roleLabel: `Coach (${em.name.trim()})` });
          }
        }

        const teamRows = must(await supabase.from('sch_cohorts').insert({
          school_id: school.id,
          kind: 'team',
          name: em.name.trim(),
          sport: em.name.trim(),
          grade: em.grade === 'All Grades' ? null : em.grade,
          age_group: em.grade,
          gender: em.gender,
          teacher_id: coachUid,
        }).select('*')) as { id: string }[];

        if (coachUid && teamRows[0]?.id) {
          await supabase.from('sch_role_assignments').insert({ school_id: school.id, user_id: coachUid, role: 'coach', cohort_id: teamRows[0].id, sport: em.name.trim() });
        }
      }

      if (provisioned.length > 0) {
        setCreatedCredentials(provisioned);
      } else {
        setFinished(true);
      }
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  };

  const brand = { primary_color_rgb: primaryRgb, secondary_color_rgb: secondaryRgb, font_family: fontFamily, logo_url: logoUrl };
  const schoolLevel = school.school_phase === 'high' ? 'High School (Grades 8–12)' : 'Primary School (Grades 000–7)';
  const stepNames = ['Identity & Structure', 'Organogram', 'Grades & Classes', 'Extra-Murals', 'User Roles'];

  // After the welcome card, go to the dashboard
  if (createdCredentials && createdCredentials.length > 0) {
    return (
      <div className="sch-fullpage" style={brandStyle(brand)}>
        <CredentialsShareModal
          credentials={createdCredentials[0]}
          extraAccounts={createdCredentials.slice(1)}
          schoolId={school.id}
          schoolName={school.name}
          brand={brand}
          celebrate
          onClose={async () => {
            setCreatedCredentials(null);
            await refresh();
          }}
        />
      </div>
    );
  }

  if (finished) {
    return (
      <div className="sch-public sch-welcome-page" style={brandStyle(brand)}>
        <div className="sch-welcome">
          <div className="sch-welcome-emblem">
            {logoUrl ? <img src={logoUrl} alt={`${school.name} emblem`} /> : <Trophy size={44} />}
          </div>
          <span className="sch-welcome-kicker">Setup complete</span>
          <h1>Welcome to {school.name}!</h1>
          <p>Your school is live on TutorMina Schools. Your dashboard is ready, and everything you set up is saved.</p>
          <div className="sch-welcome-tips">
            <div><CheckCircle2 size={18} /> Invite staff and learners from People &amp; Accounts</div>
            <div><CheckCircle2 size={18} /> Publish your first syllabus landmark in the Learning Zone</div>
            <div><CheckCircle2 size={18} /> Add more grades whenever you are ready</div>
          </div>
          <button type="button" className="sch-btn sch-btn-primary sch-btn-lg" onClick={() => refresh()}>
            Go to my dashboard <ArrowRight size={18} />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="sch-public" style={{ minHeight: '100vh', ...brandStyle(brand) }}>
      <header className="sch-public-nav">
        <div className="sch-public-brand">
          <img src={logoUrl || '/schools-logo.png'} alt="" />
          {school.name} <span>Initial School Setup</span>
        </div>
        <span className="sch-muted">{schoolLevel}</span>
      </header>

      <main className="sch-onb-main">
        <div className="sch-stepper sch-stepper-wide">
          {stepNames.map((label, i) => {
            const n = (i + 1) as 1 | 2 | 3 | 4 | 5;
            return (
              <button
                key={label}
                type="button"
                className={`sch-step-pill ${step === n ? 'active' : step > n ? 'done' : ''}`}
                onClick={() => setStep(n)}
              >
                <span className="sch-step-num">{step > n ? <CheckCircle2 size={14} /> : n}</span> {label}
              </button>
            );
          })}
        </div>

        <div className="sch-onb-layout">
          <div className="sch-card sch-onb-form">
            {step === 1 && (
              <>
                <h2 className="sch-card-title"><Palette size={22} /> Your school’s identity</h2>
                <p className="sch-muted">Add your emblem and colours. Everything after this step, including your dashboard, uses them.</p>

                <Collapsible title="Emblem" defaultOpen>
                  <div className="sch-photo-picker">
                    <div className="sch-photo-circle" style={{ borderRadius: '14px' }}>
                      {logoUrl ? <img src={logoUrl} alt="School emblem" /> : <Building2 size={28} />}
                    </div>
                    <div>
                      <label className="sch-btn sch-btn-ghost sch-btn-sm" style={{ cursor: 'pointer' }}>
                        <Upload size={16} /> {uploadingLogo ? 'Uploading…' : logoUrl ? 'Change emblem' : 'Upload emblem'}
                        <input type="file" accept="image/*" hidden disabled={uploadingLogo} onChange={e => handleLogoUpload(e.target.files?.[0] ?? null)} />
                      </label>
                      <small className="sch-muted" style={{ display: 'block', marginTop: '.25rem' }}>Square images work best. Shown in your top bar, reports and welcome messages.</small>
                    </div>
                  </div>
                </Collapsible>

                <Collapsible title="Colours & typography" defaultOpen>
                  <div className="sch-grid-2">
                    <Field label="Primary colour (RGB)" hint="R, G, B — e.g. 47, 111, 79">
                      <div style={{ display: 'flex', gap: '.5rem', alignItems: 'center' }}>
                        <input type="color" value={rgbToHex(primaryRgb)} onChange={e => setPrimaryRgb(hexToRgb(e.target.value))} style={{ width: '48px', height: '44px', padding: '2px', cursor: 'pointer' }} aria-label="Pick primary colour" />
                        <input value={primaryRgb} onChange={e => setPrimaryRgb(e.target.value)} placeholder="47, 111, 79" />
                      </div>
                    </Field>
                    <Field label="Secondary colour (RGB)" hint="R, G, B — e.g. 217, 164, 65">
                      <div style={{ display: 'flex', gap: '.5rem', alignItems: 'center' }}>
                        <input type="color" value={rgbToHex(secondaryRgb)} onChange={e => setSecondaryRgb(hexToRgb(e.target.value))} style={{ width: '48px', height: '44px', padding: '2px', cursor: 'pointer' }} aria-label="Pick secondary colour" />
                        <input value={secondaryRgb} onChange={e => setSecondaryRgb(e.target.value)} placeholder="217, 164, 65" />
                      </div>
                    </Field>
                  </div>
                  <div className="sch-grid-2">
                    <Field label="Official font">
                      <select value={fontFamily} onChange={e => setFontFamily(e.target.value)}>
                        {FONT_OPTIONS.map(f => <option key={f} value={f}>{f}</option>)}
                      </select>
                    </Field>
                    <Field label="Brand guide (optional)">
                      <input type="file" accept=".pdf,.docx,image/*" onChange={e => setIdentityDocFile(e.target.files?.[0] ?? null)} />
                    </Field>
                  </div>
                  <div className="sch-brand-preview" style={brandStyle(brand)}>
                    <div className="sch-brand-preview-bar">
                      {logoUrl ? <img src={logoUrl} alt="" /> : <span className="sch-brand-preview-mark" />}
                      <strong>{school.name}</strong>
                    </div>
                    <div className="sch-brand-preview-body">
                      <span className="sch-brand-preview-heading">Learning Zone</span>
                      <span className="sch-brand-preview-btn">Open class</span>
                      <span className="sch-brand-preview-chip">Term 1 results</span>
                    </div>
                  </div>
                  <small className="sch-muted">Preview of your dashboard colours.</small>
                </Collapsible>

                <Collapsible title="Learner structure" defaultOpen>
                  <Field label="School gender policy">
                    <div className="sch-choice-grid">
                      <button type="button" className={`sch-choice ${genderPolicy === 'boys_only' ? 'active' : ''}`} onClick={() => setGenderPolicy('boys_only')}>
                        <strong>Boys’ school only</strong><small>Single-sex boys’ enrolment</small>
                      </button>
                      <button type="button" className={`sch-choice ${genderPolicy === 'girls_only' ? 'active' : ''}`} onClick={() => setGenderPolicy('girls_only')}>
                        <strong>Girls’ school only</strong><small>Single-sex girls’ enrolment</small>
                      </button>
                      <button type="button" className={`sch-choice ${genderPolicy === 'mixed' ? 'active' : ''}`} onClick={() => setGenderPolicy('mixed')}>
                        <strong>Mixed (Co-ed)</strong><small>Both boys and girls enrolled</small>
                      </button>
                    </div>
                  </Field>
                  {genderPolicy === 'mixed' && (
                    <Field label="How are classes arranged?">
                      <div className="sch-choice-grid" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }}>
                        <button type="button" className={`sch-choice ${mixedClassPolicy === 'mixed_classes' ? 'active' : ''}`} onClick={() => setMixedClassPolicy('mixed_classes')}>
                          <strong>Mixed classes</strong><small>Girls and boys learn together</small>
                        </button>
                        <button type="button" className={`sch-choice ${mixedClassPolicy === 'separate_classes' ? 'active' : ''}`} onClick={() => setMixedClassPolicy('separate_classes')}>
                          <strong>Separate classes</strong><small>Separate boys’ and girls’ classes</small>
                        </button>
                      </div>
                    </Field>
                  )}
                </Collapsible>

                <Collapsible title="Identity notes (optional)" defaultOpen={false}>
                  <Field label="Motto, house colours or typography notes">
                    <input value={identityNotes} onChange={e => setIdentityNotes(e.target.value)} placeholder="e.g. Motto: Strive and Shine" />
                  </Field>
                </Collapsible>

                <div className="sch-row-end">
                  <button type="button" className="sch-btn sch-btn-primary" onClick={() => setStep(2)}>Next: Organogram <ArrowRight size={18} /></button>
                </div>
              </>
            )}

            {step === 2 && (
              <>
                <h2 className="sch-card-title"><Users size={22} /> School organogram</h2>
                <p className="sch-muted">Record who leads and runs the school. Add any role you need, and choose which of them should get an Admin login. Anything left blank can be filled in later.</p>

                <Collapsible title="Leadership" defaultOpen icon={<Shield size={18} />} badge={progress.leadership ? 'Principal added' : 'Principal needed'}>
                  <Collapsible title="Principal" defaultOpen={!isFilled(organogram.principal)} badge={isFilled(organogram.principal) ? '✓' : 'Required'}>
                    <PersonFields person={organogram.principal ?? EMPTY_PERSON} onChange={p => setFixed('principal', p)} />
                  </Collapsible>
                  <Collapsible title="Vice Principal" defaultOpen={false} badge={isFilled(organogram.vice_principal) ? '✓' : 'Optional'}>
                    <PersonFields person={organogram.vice_principal ?? EMPTY_PERSON} onChange={p => setFixed('vice_principal', p)} />
                  </Collapsible>
                  {extraRoles.filter(r => r.category === 'leadership').map(r => (
                    <Collapsible key={r.id} title={r.title} defaultOpen={!isFilled(r)} badge={isFilled(r) ? '✓' : 'Optional'}>
                      <PersonFields person={r} onChange={p => setExtra(r.id, p)} onRemove={() => removeExtra(r.id)} />
                    </Collapsible>
                  ))}
                  <AddRoleBar category="leadership" onAdd={t => addExtra('leadership', t)} />
                </Collapsible>

                <Collapsible title="Admin team" defaultOpen={false} icon={<Building2 size={18} />}>
                  {(['school_manager', 'finance_manager', 'hr_manager'] as OrgPersonKey[]).map(key => {
                    const title = BUILT_IN_ROLES.admin.find(r => r.key === key)?.title ?? key;
                    return (
                      <Collapsible key={key} title={title} defaultOpen={false} badge={isFilled(organogram[key]) ? '✓' : 'Optional'}>
                        <PersonFields person={organogram[key] ?? EMPTY_PERSON} onChange={p => setFixed(key, p)} />
                      </Collapsible>
                    );
                  })}
                  {extraRoles.filter(r => r.category === 'admin').map(r => (
                    <Collapsible key={r.id} title={r.title} defaultOpen={!isFilled(r)} badge={isFilled(r) ? '✓' : 'Optional'}>
                      <PersonFields person={r} onChange={p => setExtra(r.id, p)} onRemove={() => removeExtra(r.id)} />
                    </Collapsible>
                  ))}
                  <AddRoleBar category="admin" onAdd={t => addExtra('admin', t)} />
                </Collapsible>

                <p className="sch-muted" style={{ marginTop: '.5rem' }}>
                  Admin logins in use: <strong>{adminLoginsUsed}</strong> of {MAX_ADMIN_LOGINS}.
                </p>

                <div className="sch-row-between">
                  <button type="button" className="sch-btn sch-btn-ghost" onClick={() => setStep(1)}><ArrowLeft size={18} /> Back</button>
                  <button type="button" className="sch-btn sch-btn-primary" onClick={() => setStep(3)}>Next: Grades &amp; Classes <ArrowRight size={18} /></button>
                </div>
              </>
            )}

            {step === 3 && (
              <>
                <h2 className="sch-card-title"><Building2 size={22} /> Grades &amp; classes rollout</h2>
                <p className="sch-muted">Start with one grade and expand whenever you are ready. Teachers added here get their logins automatically.</p>

                <div className="sch-inline-add">
                  <select value={gradeToAdd} onChange={e => setGradeToAdd(e.target.value)}>
                    {availableGrades.map(g => <option key={g} value={g}>{g}</option>)}
                  </select>
                  <button type="button" className="sch-btn sch-btn-primary sch-btn-sm" onClick={addGradeBlock}>
                    <Plus size={18} /> Add grade
                  </button>
                </div>

                {gradeBlocks.length === 0 ? (
                  <div className="sch-inset">
                    <p className="sch-muted" style={{ margin: 0 }}>No grades yet. Pick one above to add your first class, or continue and let your Admins set up classes later.</p>
                  </div>
                ) : gradeBlocks.map(block => (
                  <Collapsible
                    key={block.grade}
                    title={block.grade}
                    defaultOpen
                    badge={`${block.classes.length} ${block.classes.length === 1 ? 'class' : 'classes'}`}
                    icon={<Building2 size={18} />}
                  >
                    {block.classes.map(cls => (
                      <div key={cls.id} className="sch-inset" style={{ marginBottom: '.6rem' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '.5rem', marginBottom: '.5rem' }}>
                          <Field label="Class name (section or subject)">
                            <input value={cls.class_name} onChange={e => updateClassInGrade(block.grade, cls.id, { class_name: e.target.value })} placeholder="e.g. Grade 1A or Grade 1 Geography" />
                          </Field>
                          <button type="button" className="sch-icon-btn sch-danger" aria-label="Remove class" onClick={() => removeClassFromGrade(block.grade, cls.id)}>
                            <Trash2 size={18} />
                          </button>
                        </div>
                        <div className="sch-grid-2">
                          <Field label="Teacher name"><input value={cls.teacher_first} onChange={e => updateClassInGrade(block.grade, cls.id, { teacher_first: e.target.value })} placeholder="First name" /></Field>
                          <Field label="Teacher surname"><input value={cls.teacher_last} onChange={e => updateClassInGrade(block.grade, cls.id, { teacher_last: e.target.value })} placeholder="Surname" /></Field>
                          <Field label="Teacher school email"><input type="email" value={cls.teacher_email} onChange={e => updateClassInGrade(block.grade, cls.id, { teacher_email: e.target.value })} placeholder="teacher@school.edu.za" /></Field>
                          <Field label="Teacher phone"><input type="tel" value={cls.teacher_phone} onChange={e => updateClassInGrade(block.grade, cls.id, { teacher_phone: e.target.value })} placeholder="082 000 0000" /></Field>
                        </div>
                      </div>
                    ))}
                    <button type="button" className="sch-btn sch-btn-ghost sch-btn-sm" onClick={() => addClassToGrade(block.grade)}>
                      <Plus size={16} /> Add class in {block.grade}
                    </button>
                  </Collapsible>
                ))}

                <div className="sch-row-between">
                  <button type="button" className="sch-btn sch-btn-ghost" onClick={() => setStep(2)}><ArrowLeft size={18} /> Back</button>
                  <button type="button" className="sch-btn sch-btn-primary" onClick={() => setStep(4)}>Next: Extra-murals <ArrowRight size={18} /></button>
                </div>
              </>
            )}

            {step === 4 && (
              <>
                <h2 className="sch-card-title"><Trophy size={22} /> Extra-murals <span className="sch-optional">(optional)</span></h2>
                <p className="sch-muted">Sports, clubs and cultural activities, with a coach, grade and gender. Coaches with a contact get a login.</p>

                <button type="button" className="sch-btn sch-btn-ghost sch-btn-sm" onClick={addExtraMural}>
                  <Plus size={18} /> Add extra-mural
                </button>

                {extraMurals.map(em => (
                  <Collapsible key={em.id} title={em.name.trim() || 'New extra-mural'} defaultOpen badge={em.grade} icon={<Trophy size={18} />}>
                    <div className="sch-grid-3">
                      <Field label="Activity name">
                        <input value={em.name} onChange={e => setExtraMurals(prev => prev.map(x => x.id === em.id ? { ...x, name: e.target.value } : x))} placeholder="e.g. U13 Netball or Chess" />
                      </Field>
                      <Field label="Grade">
                        <select value={em.grade} onChange={e => setExtraMurals(prev => prev.map(x => x.id === em.id ? { ...x, grade: e.target.value } : x))}>
                          <option value="All Grades">All Grades</option>
                          {availableGrades.map(g => <option key={g} value={g}>{g}</option>)}
                        </select>
                      </Field>
                      <Field label="Gender">
                        <select value={em.gender} onChange={e => setExtraMurals(prev => prev.map(x => x.id === em.id ? { ...x, gender: e.target.value as TeamGender } : x))}>
                          <option value="mixed">Mixed</option>
                          <option value="boys">Boys</option>
                          <option value="girls">Girls</option>
                        </select>
                      </Field>
                    </div>
                    <div className="sch-grid-3">
                      <Field label="Coach name"><input value={em.coach_first} onChange={e => setExtraMurals(prev => prev.map(x => x.id === em.id ? { ...x, coach_first: e.target.value } : x))} /></Field>
                      <Field label="Coach surname"><input value={em.coach_last} onChange={e => setExtraMurals(prev => prev.map(x => x.id === em.id ? { ...x, coach_last: e.target.value } : x))} /></Field>
                      <Field label="Coach phone"><input type="tel" value={em.coach_phone} onChange={e => setExtraMurals(prev => prev.map(x => x.id === em.id ? { ...x, coach_phone: e.target.value } : x))} /></Field>
                    </div>
                    <div className="sch-role-foot">
                      <span />
                      <button type="button" className="sch-btn sch-btn-ghost sch-btn-sm sch-danger" onClick={() => setExtraMurals(prev => prev.filter(x => x.id !== em.id))}>
                        <Trash2 size={16} /> Remove
                      </button>
                    </div>
                  </Collapsible>
                ))}

                <div className="sch-row-between">
                  <button type="button" className="sch-btn sch-btn-ghost" onClick={() => setStep(3)}><ArrowLeft size={18} /> Back</button>
                  <button type="button" className="sch-btn sch-btn-primary" onClick={() => setStep(5)}>Next: User roles <ArrowRight size={18} /></button>
                </div>
              </>
            )}

            {step === 5 && (
              <>
                <h2 className="sch-card-title"><Shield size={22} /> User roles</h2>
                <p className="sch-muted">
                  You are the <strong>Super Admin</strong> (up to 2). You can add a second Super Admin now, and Admin logins for anyone not already in the organogram. Up to <strong>{MAX_ADMIN_LOGINS} Admin logins</strong> in total.
                </p>

                <div className="sch-inline-add">
                  <button type="button" className="sch-btn sch-btn-ghost sch-btn-sm" onClick={() => addAdminDraft('super_admin')} disabled={extraSuperCount >= 1}>
                    <Plus size={16} /> 2nd Super Admin ({1 + extraSuperCount}/2)
                  </button>
                  <button type="button" className="sch-btn sch-btn-ghost sch-btn-sm" onClick={() => addAdminDraft('admin')} disabled={adminLoginsUsed >= MAX_ADMIN_LOGINS}>
                    <Plus size={16} /> Admin login ({adminLoginsUsed}/{MAX_ADMIN_LOGINS})
                  </button>
                </div>

                {adminDrafts.map(adm => (
                  <Collapsible
                    key={adm.id}
                    title={adm.role === 'super_admin' ? '2nd Super Admin' : 'Admin'}
                    defaultOpen
                    icon={<Shield size={18} />}
                    badge={adm.first_name.trim() ? adm.first_name : 'New'}
                  >
                    <div className="sch-grid-2">
                      <Field label="Name"><input value={adm.first_name} onChange={e => setAdminDrafts(prev => prev.map(x => x.id === adm.id ? { ...x, first_name: e.target.value } : x))} /></Field>
                      <Field label="Surname"><input value={adm.last_name} onChange={e => setAdminDrafts(prev => prev.map(x => x.id === adm.id ? { ...x, last_name: e.target.value } : x))} /></Field>
                      <Field label="Email"><input type="email" value={adm.email} onChange={e => setAdminDrafts(prev => prev.map(x => x.id === adm.id ? { ...x, email: e.target.value } : x))} /></Field>
                      <Field label="Phone"><input type="tel" value={adm.phone} onChange={e => setAdminDrafts(prev => prev.map(x => x.id === adm.id ? { ...x, phone: e.target.value } : x))} /></Field>
                    </div>
                    <div className="sch-role-foot">
                      <span />
                      <button type="button" className="sch-btn sch-btn-ghost sch-btn-sm sch-danger" onClick={() => setAdminDrafts(prev => prev.filter(x => x.id !== adm.id))}>
                        <Trash2 size={16} /> Remove
                      </button>
                    </div>
                  </Collapsible>
                ))}

                <div className="sch-row-between" style={{ marginTop: '1.25rem' }}>
                  <button type="button" className="sch-btn sch-btn-ghost" onClick={() => setStep(4)}><ArrowLeft size={18} /> Back</button>
                  <button type="button" className="sch-btn sch-btn-primary sch-btn-lg" onClick={completeOnboarding} disabled={busy}>
                    <CheckCircle2 size={20} /> {busy ? 'Setting up your school…' : 'Finish school setup'}
                  </button>
                </div>
              </>
            )}
          </div>

          <aside className="sch-onb-aside" aria-label="Guidance">
            <div className="sch-tip-card">
              <h3><Lightbulb size={18} /> Tips for this step</h3>
              <ul>
                {step === 1 && <>
                  <li>Use the exact RGB values from your crest or brand guide. Not sure? Pick the nearest colour.</li>
                  <li>A square PNG with a transparent background looks best in the top bar.</li>
                  <li>Your brand shows on every screen after setup, and on the welcome message staff receive.</li>
                </>}
                {step === 2 && <>
                  <li>Only the Principal is needed to finish. Fill in the rest now, or later in School Settings.</li>
                  <li>Tick <strong>Admin login</strong> for people who will run classes, teachers or extra-murals. Email is required for a login.</li>
                  <li>Roles without a login are kept as contacts, so parents and staff can reach the right person.</li>
                </>}
                {step === 3 && <>
                  <li>Start with one grade. You can add the rest later without losing anything.</li>
                  <li>Each teacher needs a school email to get a login. Reuse the same email to link one teacher to several classes.</li>
                  <li>Class names by section (1A, 1B) or subject (Grade 1 Geography).</li>
                </>}
                {step === 4 && <>
                  <li>This step is optional. Skip it and add activities later from Classes &amp; Extra-Murals.</li>
                  <li>Choose the gender group carefully. It controls who can join the team.</li>
                </>}
                {step === 5 && <>
                  <li>You will be shown every login once. Share each one with its owner before you close the window.</li>
                  <li>New users must choose their own password the first time they sign in.</li>
                  <li>Limits: 2 Super Admins and {MAX_ADMIN_LOGINS} Admin logins in total.</li>
                </>}
              </ul>
            </div>

            <div className="sch-tip-card sch-progress-card">
              <h3><Sparkles size={18} /> Your setup so far</h3>
              <ul className="sch-checklist">
                <li className={progress.brand ? 'done' : ''}><CheckCircle2 size={16} /> Identity &amp; colours</li>
                <li className={progress.leadership ? 'done' : ''}><CheckCircle2 size={16} /> Principal recorded</li>
                <li className={progress.grades ? 'done' : ''}><CheckCircle2 size={16} /> First grade added</li>
                <li className={progress.extraMurals ? 'done' : ''}><CheckCircle2 size={16} /> Extra-murals (optional)</li>
              </ul>
              <small className="sch-muted">You can finish with some sections empty.</small>
            </div>

            <div className="sch-tip-card sch-tip-muted">
              <small>{school.name} · {schoolLevel} · Step {step} of 5: {stepNames[step - 1]}</small>
            </div>
          </aside>
        </div>
      </main>
    </div>
  );
}
