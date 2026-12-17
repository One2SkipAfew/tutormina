import { useState } from 'react';
import {
  ArrowLeft, ArrowRight, Building2, CheckCircle2, Palette, Plus, Shield,
  Trash2, Trophy, Upload, Users,
} from 'lucide-react';
import { useSchool } from '../context/SchoolContext';
import {
  ROLE_LABELS, createSchoolAccount, generatePassword, must, suggestUsername,
  supabase, uploadSchoolFile, uploadSchoolPhoto,
} from '../lib/api';
import { gradesForPhase } from '../lib/grades';
import type {
  AccountCredentials, GenderPolicy, MixedClassPolicy, OrganogramPerson,
  School, SchoolOrganogram, TeamGender,
} from '../lib/types';
import CredentialsShareModal from '../components/CredentialsShareModal';
import { Field, useToast } from '../components/ui';

const EMPTY_PERSON: OrganogramPerson = { first_name: '', last_name: '', email: '', phone: '' };

const FONT_OPTIONS = [
  'Inter',
  'Poppins',
  'Montserrat',
  'Roboto',
  'Open Sans',
  'Georgia',
  'Merriweather',
  'Lora',
];

function rgbToHex(rgb: string): string {
  const parts = rgb.split(',').map(n => Math.max(0, Math.min(255, parseInt(n.trim(), 10) || 0)));
  const [r = 47, g = 111, b = 79] = parts;
  return '#' + [r, g, b].map(x => x.toString(16).padStart(2, '0')).join('');
}

function hexToRgb(hex: string): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return '47, 111, 79';
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `${r}, ${g}, ${b}`;
}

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

function OrganogramCard({
  title,
  person,
  onChange,
}: {
  title: string;
  person: OrganogramPerson;
  onChange: (next: OrganogramPerson) => void;
}) {
  return (
    <div className="sch-inset" style={{ marginTop: '.65rem' }}>
      <strong style={{ display: 'block', marginBottom: '.5rem', color: 'var(--sch-accent)' }}>{title}</strong>
      <div className="sch-grid-2">
        <Field label="Name"><input value={person.first_name} onChange={e => onChange({ ...person, first_name: e.target.value })} placeholder="First name" /></Field>
        <Field label="Surname"><input value={person.last_name} onChange={e => onChange({ ...person, last_name: e.target.value })} placeholder="Surname" /></Field>
        <Field label="Email"><input type="email" value={person.email} onChange={e => onChange({ ...person, email: e.target.value })} placeholder="name@school.edu.za" /></Field>
        <Field label="Phone number"><input type="tel" value={person.phone} onChange={e => onChange({ ...person, phone: e.target.value })} placeholder="082 000 0000" /></Field>
      </div>
    </div>
  );
}

export default function OnboardingWizard({ school }: { school: School }) {
  const { refresh } = useSchool();
  const toast = useToast();
  const [step, setStep] = useState<1 | 2 | 3 | 4 | 5>(1);
  const [busy, setBusy] = useState(false);
  const [createdCredentials, setCreatedCredentials] = useState<AccountCredentials[] | null>(null);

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

  // Step 2: Organogram
  const [organogram, setOrganogram] = useState<SchoolOrganogram>({
    principal: school.organogram?.principal ?? { ...EMPTY_PERSON },
    vice_principal: school.organogram?.vice_principal ?? { ...EMPTY_PERSON },
    school_manager: school.organogram?.school_manager ?? { ...EMPTY_PERSON },
    finance_manager: school.organogram?.finance_manager ?? { ...EMPTY_PERSON },
    hr_manager: school.organogram?.hr_manager ?? { ...EMPTY_PERSON },
  });

  // Step 3: Grades & Classes Nesting Table (start small — e.g. 1 grade, expand anytime)
  const [gradeBlocks, setGradeBlocks] = useState<DraftGradeBlock[]>([]);
  const [gradeToAdd, setGradeToAdd] = useState(availableGrades[0] ?? 'Grade 1');

  // Step 4: Extra-Murals
  const [extraMurals, setExtraMurals] = useState<DraftExtraMural[]>([]);

  // Step 5: User Role Management (up to 1 extra Super Admin -> total 2, and up to 5 Admins)
  const [adminDrafts, setAdminDrafts] = useState<DraftAdminRole[]>([]);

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
        classes: [
          {
            id: crypto.randomUUID(),
            class_name: `${gradeToAdd}A`,
            teacher_first: '',
            teacher_last: '',
            teacher_email: '',
            teacher_phone: '',
          },
        ],
      },
    ]);
  };

  const addClassToGrade = (grade: string) => {
    setGradeBlocks(prev => prev.map(g => {
      if (g.grade !== grade) return g;
      const letter = String.fromCharCode(65 + (g.classes.length % 26));
      return {
        ...g,
        classes: [
          ...g.classes,
          {
            id: crypto.randomUUID(),
            class_name: `${grade}${letter}`,
            teacher_first: '',
            teacher_last: '',
            teacher_email: '',
            teacher_phone: '',
          },
        ],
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
      {
        id: crypto.randomUUID(),
        name: '',
        grade: availableGrades[0] ?? 'All Grades',
        gender: defaultGender,
        coach_first: '',
        coach_last: '',
        coach_phone: '',
        coach_email: '',
      },
    ]);
  };

  const extraSuperCount = adminDrafts.filter(a => a.role === 'super_admin').length;
  const extraAdminCount = adminDrafts.filter(a => a.role === 'admin').length;

  const addAdminDraft = (role: 'super_admin' | 'admin') => {
    if (role === 'super_admin' && extraSuperCount >= 1) {
      return toast.info('A school can have at most 2 Super Admins (including you).');
    }
    if (role === 'admin' && extraAdminCount >= 5) {
      return toast.info('A school can have at most 5 Admin accounts.');
    }
    setAdminDrafts(prev => [
      ...prev,
      { id: crypto.randomUUID(), role, first_name: '', last_name: '', email: '', phone: '' },
    ]);
  };

  const completeOnboarding = async () => {
    setBusy(true);
    const provisioned: AccountCredentials[] = [];
    // Track accounts provisioned by email/name within this batch so one teacher assigned to 2 classes reuses their new user_id
    const provisionedByKey = new Map<string, string>();

    try {
      let identityDocPath = school.identity_doc_path;
      if (identityDocFile) {
        identityDocPath = await uploadSchoolFile(school.id, identityDocFile);
      }

      // 1. Update school profile & mark onboarding_completed = true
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

      // 2. Provision Super Admin (#2) and Admin roles (up to 5)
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
          username: '', // backend auto-picks unique username
          password: pw,
          email: adm.email.trim() || null,
          phone: adm.phone.trim() || null,
          role: adm.role,
          member_title: adm.role,
          must_reset_password: true,
        });
        provisionedByKey.set((adm.email.trim() || uname).toLowerCase(), created.user_id);
        provisioned.push({
          full_name: created.full_name,
          username: created.username,
          password: pw,
          email: created.email,
          phone: created.phone,
          roleLabel: ROLE_LABELS[adm.role],
        });
      }

      // 3. Create Grades & Classes + provision Teachers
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
              provisioned.push({
                full_name: created.full_name,
                username: created.username,
                password: pw,
                email: created.email,
                phone: created.phone,
                roleLabel: `Teacher (${cls.class_name.trim()})`,
              });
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
            await supabase.from('sch_role_assignments').insert({
              school_id: school.id,
              user_id: teacherUid,
              role: 'teacher',
              cohort_id: cohortRows[0].id,
              grade: block.grade,
            });
          }
        }
      }

      // 4. Create Extra-Murals + provision Coaches
      for (const em of extraMurals) {
        if (!em.name.trim()) continue;
        let coachUid: string | null = null;
        const hasCoach = !!(em.coach_first.trim() || em.coach_last.trim());
        if (hasCoach) {
          const cFull = `${em.coach_first.trim()} ${em.coach_last.trim()}`.trim();
          const dedupeKey = `coach:${(em.coach_email.trim() || em.coach_phone.trim() || cFull).toLowerCase()}`;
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
            provisioned.push({
              full_name: created.full_name,
              username: created.username,
              password: pw,
              email: created.email,
              phone: created.phone,
              roleLabel: `Coach (${em.name.trim()})`,
            });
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
          await supabase.from('sch_role_assignments').insert({
            school_id: school.id,
            user_id: coachUid,
            role: 'coach',
            cohort_id: teamRows[0].id,
            sport: em.name.trim(),
          });
        }
      }

      if (provisioned.length > 0) {
        setCreatedCredentials(provisioned);
        toast.success('School setup saved! Share the generated staff credentials below.');
      } else {
        toast.success('Initial school setup complete! Welcome to your dashboard.');
        await refresh();
      }
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  };

  if (createdCredentials && createdCredentials.length > 0) {
    return (
      <div className="sch-fullpage">
        <CredentialsShareModal
          credentials={createdCredentials[0]}
          extraAccounts={createdCredentials.slice(1)}
          schoolId={school.id}
          schoolName={school.name}
          onClose={async () => {
            setCreatedCredentials(null);
            await refresh();
          }}
        />
      </div>
    );
  }

  return (
    <div className="sch-public" style={{ minHeight: '100vh' }}>
      <header className="sch-public-nav">
        <div className="sch-public-brand">
          <img src={logoUrl || '/logo.png'} alt="" />
          {school.name} <span>Initial School Setup</span>
        </div>
        <span className="sch-muted">
          {school.school_phase === 'high' ? 'High School (Grades 8–12)' : 'Primary School (Grades 000–7)'}
        </span>
      </header>

      <main style={{ maxWidth: '860px', margin: '1.5rem auto 3rem', padding: '0 1rem', width: '100%' }}>
        <div className="sch-card">
          <div className="sch-stepper">
            {[
              { n: 1 as const, label: '1. Identity & Structure' },
              { n: 2 as const, label: '2. Organogram' },
              { n: 3 as const, label: '3. Grades & Classes' },
              { n: 4 as const, label: '4. Extra-Murals' },
              { n: 5 as const, label: '5. User Roles' },
            ].map(s => (
              <button
                key={s.n}
                type="button"
                className={`sch-step-pill ${step === s.n ? 'active' : step > s.n ? 'done' : ''}`}
                onClick={() => setStep(s.n)}
              >
                {s.label}
              </button>
            ))}
          </div>

          {step === 1 && (
            <>
              <h2 className="sch-card-title"><Palette size={22} /> School Emblem, Identity &amp; Gender Structure</h2>
              <p className="sch-muted">Upload your school emblem, capture your official RGB colours and font, and confirm learner structure.</p>

              <div className="sch-photo-picker">
                <div className="sch-photo-circle" style={{ borderRadius: '14px' }}>
                  {logoUrl ? <img src={logoUrl} alt="School emblem" /> : <Building2 size={28} />}
                </div>
                <div>
                  <label className="sch-btn sch-btn-ghost sch-btn-sm" style={{ cursor: 'pointer' }}>
                    <Upload size={16} /> {uploadingLogo ? 'Uploading…' : logoUrl ? 'Change school image / emblem' : 'Upload school image or emblem'}
                    <input type="file" accept="image/*" hidden disabled={uploadingLogo} onChange={e => handleLogoUpload(e.target.files?.[0] ?? null)} />
                  </label>
                  <small className="sch-muted" style={{ display: 'block', marginTop: '.25rem' }}>Shown in your school’s top bar and report headers.</small>
                </div>
              </div>

              <div className="sch-grid-2">
                <Field label="Official Primary Colour (RGB)" hint="Format: R, G, B (e.g. 47, 111, 79)">
                  <div style={{ display: 'flex', gap: '.5rem', alignItems: 'center' }}>
                    <input type="color" value={rgbToHex(primaryRgb)} onChange={e => setPrimaryRgb(hexToRgb(e.target.value))} style={{ width: '48px', height: '44px', padding: '2px', cursor: 'pointer' }} />
                    <input value={primaryRgb} onChange={e => setPrimaryRgb(e.target.value)} placeholder="47, 111, 79" />
                  </div>
                </Field>
                <Field label="Official Secondary Colour (RGB)" hint="Format: R, G, B (e.g. 217, 164, 65)">
                  <div style={{ display: 'flex', gap: '.5rem', alignItems: 'center' }}>
                    <input type="color" value={rgbToHex(secondaryRgb)} onChange={e => setSecondaryRgb(hexToRgb(e.target.value))} style={{ width: '48px', height: '44px', padding: '2px', cursor: 'pointer' }} />
                    <input value={secondaryRgb} onChange={e => setSecondaryRgb(e.target.value)} placeholder="217, 164, 65" />
                  </div>
                </Field>
              </div>

              <div className="sch-grid-2">
                <Field label="Official Font Type">
                  <select value={fontFamily} onChange={e => setFontFamily(e.target.value)}>
                    {FONT_OPTIONS.map(f => <option key={f} value={f}>{f}</option>)}
                  </select>
                </Field>
                <Field label="Supporting Brand / Identity Guide (optional)">
                  <input type="file" accept=".pdf,.docx,image/*" onChange={e => setIdentityDocFile(e.target.files?.[0] ?? null)} />
                </Field>
              </div>

              <Field label="Identity & Crest Notes (optional)">
                <input value={identityNotes} onChange={e => setIdentityNotes(e.target.value)} placeholder="Motto, house colours, or typography usage notes…" />
              </Field>

              <Field label="School Gender Policy">
                <div className="sch-choice-grid">
                  <button type="button" className={`sch-choice ${genderPolicy === 'boys_only' ? 'active' : ''}`} onClick={() => setGenderPolicy('boys_only')}>
                    <strong>Boys’ school only</strong>
                    <small>Single-sex boys’ enrolment</small>
                  </button>
                  <button type="button" className={`sch-choice ${genderPolicy === 'girls_only' ? 'active' : ''}`} onClick={() => setGenderPolicy('girls_only')}>
                    <strong>Girls’ school only</strong>
                    <small>Single-sex girls’ enrolment</small>
                  </button>
                  <button type="button" className={`sch-choice ${genderPolicy === 'mixed' ? 'active' : ''}`} onClick={() => setGenderPolicy('mixed')}>
                    <strong>Mixed (Co-ed)</strong>
                    <small>Both boys and girls enrolled</small>
                  </button>
                </div>
              </Field>

              {genderPolicy === 'mixed' && (
                <Field label="How are classes arranged in your mixed school?">
                  <div className="sch-choice-grid" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }}>
                    <button type="button" className={`sch-choice ${mixedClassPolicy === 'mixed_classes' ? 'active' : ''}`} onClick={() => setMixedClassPolicy('mixed_classes')}>
                      <strong>Mixed classes</strong>
                      <small>Girls and boys learn together in the same classes</small>
                    </button>
                    <button type="button" className={`sch-choice ${mixedClassPolicy === 'separate_classes' ? 'active' : ''}`} onClick={() => setMixedClassPolicy('separate_classes')}>
                      <strong>Separate classes</strong>
                      <small>Same school, separate boys’ and girls’ classes</small>
                    </button>
                  </div>
                </Field>
              )}

              <div className="sch-row-end">
                <button type="button" className="sch-btn sch-btn-primary" onClick={() => setStep(2)}>
                  Next: Organogram <ArrowRight size={18} />
                </button>
              </div>
            </>
          )}

          {step === 2 && (
            <>
              <h2 className="sch-card-title"><Users size={22} /> School Organogram</h2>
              <p className="sch-muted">Record leadership and administration contact details. You can update or complete any blank fields later in School Settings.</p>

              <OrganogramCard title="Principal" person={organogram.principal ?? EMPTY_PERSON} onChange={p => setOrganogram(o => ({ ...o, principal: p }))} />
              <OrganogramCard title="Vice Principal" person={organogram.vice_principal ?? EMPTY_PERSON} onChange={p => setOrganogram(o => ({ ...o, vice_principal: p }))} />
              <h3 className="sch-subhead">Admin Team</h3>
              <OrganogramCard title="School Manager" person={organogram.school_manager ?? EMPTY_PERSON} onChange={p => setOrganogram(o => ({ ...o, school_manager: p }))} />
              <OrganogramCard title="Finance Manager" person={organogram.finance_manager ?? EMPTY_PERSON} onChange={p => setOrganogram(o => ({ ...o, finance_manager: p }))} />
              <OrganogramCard title="HR Manager" person={organogram.hr_manager ?? EMPTY_PERSON} onChange={p => setOrganogram(o => ({ ...o, hr_manager: p }))} />

              <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '1.25rem' }}>
                <button type="button" className="sch-btn sch-btn-ghost" onClick={() => setStep(1)}><ArrowLeft size={18} /> Back</button>
                <button type="button" className="sch-btn sch-btn-primary" onClick={() => setStep(3)}>Next: Grades &amp; Classes <ArrowRight size={18} /></button>
              </div>
            </>
          )}

          {step === 3 && (
            <>
              <h2 className="sch-card-title"><Building2 size={22} /> Grades &amp; Classes Rollout</h2>
              <p className="sch-muted">
                Roll out at your own pace — start with just one grade or class now, and add more grades whenever you’re ready. Teachers added here automatically receive login accounts.
              </p>

              <div style={{ display: 'flex', gap: '.5rem', alignItems: 'center', flexWrap: 'wrap', marginBottom: '1rem' }}>
                <select value={gradeToAdd} onChange={e => setGradeToAdd(e.target.value)} style={{ maxWidth: '220px' }}>
                  {availableGrades.map(g => <option key={g} value={g}>{g}</option>)}
                </select>
                <button type="button" className="sch-btn sch-btn-primary sch-btn-sm" onClick={addGradeBlock}>
                  <Plus size={18} /> Add grade to rollout
                </button>
              </div>

              {gradeBlocks.length === 0 ? (
                <div className="sch-inset">
                  <p className="sch-muted" style={{ margin: 0 }}>
                    No grades added yet. Pick a grade above to add your first class, or continue and let your Admin users set up classes later.
                  </p>
                </div>
              ) : (
                gradeBlocks.map(block => (
                  <div key={block.grade} className="sch-inset" style={{ marginBottom: '.85rem' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '.65rem' }}>
                      <strong style={{ fontSize: '1.05rem', color: 'var(--sch-accent)' }}>{block.grade} ({block.classes.length} {block.classes.length === 1 ? 'class' : 'classes'})</strong>
                      <button type="button" className="sch-btn sch-btn-ghost sch-btn-sm" onClick={() => addClassToGrade(block.grade)}>
                        <Plus size={16} /> Add class in {block.grade}
                      </button>
                    </div>

                    {block.classes.map(cls => (
                      <div key={cls.id} className="sch-card" style={{ padding: '.85rem', marginBottom: '.6rem' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '.5rem', marginBottom: '.5rem' }}>
                          <Field label="Class Name (by section or subject, e.g. Grade 1A or Grade 1 Geography)">
                            <input value={cls.class_name} onChange={e => updateClassInGrade(block.grade, cls.id, { class_name: e.target.value })} placeholder="e.g. Grade 1A or Grade 1 Geography" />
                          </Field>
                          <button type="button" className="sch-icon-btn sch-danger" aria-label="Remove class" onClick={() => removeClassFromGrade(block.grade, cls.id)}>
                            <Trash2 size={18} />
                          </button>
                        </div>
                        <div className="sch-grid-2">
                          <Field label="Teacher Name"><input value={cls.teacher_first} onChange={e => updateClassInGrade(block.grade, cls.id, { teacher_first: e.target.value })} placeholder="First name" /></Field>
                          <Field label="Teacher Surname"><input value={cls.teacher_last} onChange={e => updateClassInGrade(block.grade, cls.id, { teacher_last: e.target.value })} placeholder="Surname" /></Field>
                          <Field label="Teacher School Email"><input type="email" value={cls.teacher_email} onChange={e => updateClassInGrade(block.grade, cls.id, { teacher_email: e.target.value })} placeholder="teacher@school.edu.za" /></Field>
                          <Field label="Teacher Phone"><input type="tel" value={cls.teacher_phone} onChange={e => updateClassInGrade(block.grade, cls.id, { teacher_phone: e.target.value })} placeholder="082 000 0000" /></Field>
                        </div>
                      </div>
                    ))}
                  </div>
                ))
              )}

              <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '1.25rem' }}>
                <button type="button" className="sch-btn sch-btn-ghost" onClick={() => setStep(2)}><ArrowLeft size={18} /> Back</button>
                <button type="button" className="sch-btn sch-btn-primary" onClick={() => setStep(4)}>Next: Extra-Murals <ArrowRight size={18} /></button>
              </div>
            </>
          )}

          {step === 4 && (
            <>
              <h2 className="sch-card-title"><Trophy size={22} /> Extra-Mural Activities (Optional)</h2>
              <p className="sch-muted">Add sports, clubs, or cultural activities along with their assigned coach, grade, and gender. Coaches added here automatically receive login accounts.</p>

              <button type="button" className="sch-btn sch-btn-ghost sch-btn-sm" onClick={addExtraMural}>
                <Plus size={18} /> Add extra-mural activity
              </button>

              {extraMurals.map(em => (
                <div key={em.id} className="sch-inset" style={{ marginTop: '.75rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '.5rem' }}>
                    <strong>Extra-Mural Activity</strong>
                    <button type="button" className="sch-icon-btn sch-danger" onClick={() => setExtraMurals(prev => prev.filter(x => x.id !== em.id))}>
                      <Trash2 size={18} />
                    </button>
                  </div>
                  <div className="sch-grid-3">
                    <Field label="Activity Name">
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
                    <Field label="Coach Name"><input value={em.coach_first} onChange={e => setExtraMurals(prev => prev.map(x => x.id === em.id ? { ...x, coach_first: e.target.value } : x))} /></Field>
                    <Field label="Coach Surname"><input value={em.coach_last} onChange={e => setExtraMurals(prev => prev.map(x => x.id === em.id ? { ...x, coach_last: e.target.value } : x))} /></Field>
                    <Field label="Coach Phone Number"><input type="tel" value={em.coach_phone} onChange={e => setExtraMurals(prev => prev.map(x => x.id === em.id ? { ...x, coach_phone: e.target.value } : x))} /></Field>
                  </div>
                </div>
              ))}

              <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '1.25rem' }}>
                <button type="button" className="sch-btn sch-btn-ghost" onClick={() => setStep(3)}><ArrowLeft size={18} /> Back</button>
                <button type="button" className="sch-btn sch-btn-primary" onClick={() => setStep(5)}>Next: User Role Management <ArrowRight size={18} /></button>
              </div>
            </>
          )}

          {step === 5 && (
            <>
              <h2 className="sch-card-title"><Shield size={22} /> User Role Management</h2>
              <p className="sch-muted">
                You are registered as <strong>Super Admin (1 of max 2)</strong>. You may optionally appoint a 2nd Super Admin and up to <strong>5 Admin users</strong> now (or anytime later under People &amp; Accounts).
              </p>

              <div style={{ display: 'flex', gap: '.6rem', flexWrap: 'wrap', marginBottom: '.85rem' }}>
                <button type="button" className="sch-btn sch-btn-ghost sch-btn-sm" onClick={() => addAdminDraft('super_admin')} disabled={extraSuperCount >= 1}>
                  <Plus size={16} /> Add 2nd Super Admin ({1 + extraSuperCount}/2)
                </button>
                <button type="button" className="sch-btn sch-btn-ghost sch-btn-sm" onClick={() => addAdminDraft('admin')} disabled={extraAdminCount >= 5}>
                  <Plus size={16} /> Add Admin ({extraAdminCount}/5)
                </button>
              </div>

              {adminDrafts.map(adm => (
                <div key={adm.id} className="sch-inset" style={{ marginBottom: '.75rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '.5rem' }}>
                    <strong>{adm.role === 'super_admin' ? '2nd Super Admin (Full Control)' : 'Admin (Manages Classes, Extra-Murals, Teachers & Coaches)'}</strong>
                    <button type="button" className="sch-icon-btn sch-danger" onClick={() => setAdminDrafts(prev => prev.filter(x => x.id !== adm.id))}>
                      <Trash2 size={18} />
                    </button>
                  </div>
                  <div className="sch-grid-2">
                    <Field label="Name"><input value={adm.first_name} onChange={e => setAdminDrafts(prev => prev.map(x => x.id === adm.id ? { ...x, first_name: e.target.value } : x))} /></Field>
                    <Field label="Surname"><input value={adm.last_name} onChange={e => setAdminDrafts(prev => prev.map(x => x.id === adm.id ? { ...x, last_name: e.target.value } : x))} /></Field>
                    <Field label="Email"><input type="email" value={adm.email} onChange={e => setAdminDrafts(prev => prev.map(x => x.id === adm.id ? { ...x, email: e.target.value } : x))} /></Field>
                    <Field label="Phone"><input type="tel" value={adm.phone} onChange={e => setAdminDrafts(prev => prev.map(x => x.id === adm.id ? { ...x, phone: e.target.value } : x))} /></Field>
                  </div>
                </div>
              ))}

              <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '1.5rem' }}>
                <button type="button" className="sch-btn sch-btn-ghost" onClick={() => setStep(4)}><ArrowLeft size={18} /> Back</button>
                <button type="button" className="sch-btn sch-btn-primary sch-btn-lg" onClick={completeOnboarding} disabled={busy}>
                  <CheckCircle2 size={20} /> {busy ? 'Finishing setup…' : 'Complete school setup'}
                </button>
              </div>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
