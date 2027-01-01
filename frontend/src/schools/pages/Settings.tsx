import { useState } from 'react';
import { Building2, Copy, Database, Palette, Settings as SettingsIcon, Smartphone, Upload, Users } from 'lucide-react';
import { useSchool } from '../context/SchoolContext';
import { must, supabase, uploadSchoolPhoto } from '../lib/api';
import { schoolsUrl } from '../lib/host';
import type { GenderPolicy, MixedClassPolicy, OrganogramPerson, SchoolOrganogram } from '../lib/types';
import { Field, PageHeader, useToast } from '../components/ui';

const EMPTY_PERSON: OrganogramPerson = { first_name: '', last_name: '', email: '', phone: '' };
const FONTS = ['Inter', 'Poppins', 'Montserrat', 'Roboto', 'Open Sans', 'Georgia', 'Merriweather', 'Lora'];

export default function Settings() {
  const { school, isSuperAdmin, refresh, cohorts } = useSchool();
  const toast = useToast();

  const [form, setForm] = useState({
    name: school?.name ?? '',
    trading_name: school?.trading_name ?? '',
    motto: school?.motto ?? '',
    email: school?.email ?? '',
    office_phone: school?.office_phone ?? school?.phone ?? '',
    admin_phone: school?.admin_phone ?? '',
    academic_year: school?.academic_year ?? new Date().getFullYear(),
    primary_color_rgb: school?.primary_color_rgb ?? '47, 111, 79',
    secondary_color_rgb: school?.secondary_color_rgb ?? '217, 164, 65',
    font_family: school?.font_family ?? 'Inter',
    gender_policy: (school?.gender_policy ?? 'mixed') as GenderPolicy,
    mixed_class_policy: (school?.mixed_class_policy ?? 'mixed_classes') as MixedClassPolicy,
  });
  const [logoUrl, setLogoUrl] = useState<string | null>(school?.logo_url ?? null);
  const [organogram, setOrganogram] = useState<SchoolOrganogram>({
    principal: school?.organogram?.principal ?? { ...EMPTY_PERSON },
    vice_principal: school?.organogram?.vice_principal ?? { ...EMPTY_PERSON },
    school_manager: school?.organogram?.school_manager ?? { ...EMPTY_PERSON },
    finance_manager: school?.organogram?.finance_manager ?? { ...EMPTY_PERSON },
    hr_manager: school?.organogram?.hr_manager ?? { ...EMPTY_PERSON },
    extra_roles: school?.organogram?.extra_roles ?? [],
  });
  const [seeding, setSeeding] = useState(false);

  if (!school) return null;
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm(f => ({ ...f, [k]: k === 'academic_year' ? Number(e.target.value) : e.target.value }));

  const save = async () => {
    try {
      must(await supabase.from('sch_schools').update({
        name: form.name.trim(),
        trading_name: form.trading_name.trim() || form.name.trim(),
        motto: form.motto || null,
        email: form.email || null,
        phone: form.office_phone || null,
        office_phone: form.office_phone || null,
        admin_phone: form.admin_phone || null,
        academic_year: form.academic_year,
        logo_url: logoUrl,
        primary_color_rgb: form.primary_color_rgb || null,
        secondary_color_rgb: form.secondary_color_rgb || null,
        font_family: form.font_family || 'Inter',
        gender_policy: form.gender_policy,
        mixed_class_policy: form.gender_policy === 'mixed' ? form.mixed_class_policy : null,
        organogram,
      }).eq('id', school.id));
      await refresh();
      toast.success('School profile & organogram saved.');
    } catch (err) { toast.error(err); }
  };

  const seed = async () => {
    if (cohorts.length && !confirm('Demo data will be added alongside your existing classes. Continue?')) return;
    setSeeding(true);
    try {
      must(await supabase.rpc('sch_seed_demo', { p_school: school.id }));
      await refresh();
      toast.success('Demo data loaded.');
    } catch (err) { toast.error(err); } finally { setSeeding(false); }
  };

  const updatePerson = (key: keyof SchoolOrganogram, field: keyof OrganogramPerson, value: string) => {
    setOrganogram(prev => ({
      ...prev,
      [key]: { ...(prev[key] ?? EMPTY_PERSON), [field]: value },
    }));
  };

  const link = schoolsUrl('/');

  return (
    <div className="sch-page">
      <PageHeader icon={<SettingsIcon size={28} />} title="School Profile & Settings" />

      <section className="sch-card">
        <h2 className="sch-card-title"><Building2 size={22} /> School Identity &amp; Structure</h2>
        <fieldset disabled={!isSuperAdmin} className="sch-fieldset">
          <div className="sch-photo-picker" style={{ marginBottom: '.85rem' }}>
            <div className="sch-photo-circle" style={{ borderRadius: '14px' }}>
              {logoUrl ? <img src={logoUrl} alt="" /> : <Building2 size={26} />}
            </div>
            {isSuperAdmin && (
              <label className="sch-btn sch-btn-ghost sch-btn-sm" style={{ cursor: 'pointer' }}>
                <Upload size={16} /> Change school emblem
                <input
                  type="file"
                  accept="image/*"
                  hidden
                  onChange={async e => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    try {
                      const url = await uploadSchoolPhoto(school.id, file);
                      setLogoUrl(url);
                      toast.success('Emblem uploaded — click Save below.');
                    } catch (err) { toast.error(err); }
                  }}
                />
              </label>
            )}
          </div>

          <div className="sch-grid-2">
            <Field label="Registered Name"><input value={form.name} onChange={set('name')} /></Field>
            <Field label="Trading As Name"><input value={form.trading_name} onChange={set('trading_name')} /></Field>
            <Field label="Office Email"><input type="email" value={form.email} onChange={set('email')} /></Field>
            <Field label="Office Number"><input type="tel" value={form.office_phone} onChange={set('office_phone')} /></Field>
            <Field label="Administrator’s Number"><input type="tel" value={form.admin_phone} onChange={set('admin_phone')} /></Field>
            <Field label="Academic Year"><input type="number" value={form.academic_year} onChange={set('academic_year')} /></Field>
          </div>

          <h3 className="sch-subhead"><Palette size={18} /> Colour Scheme, Font &amp; Gender Policy</h3>
          <div className="sch-grid-3">
            <Field label="Primary Colour (RGB)"><input value={form.primary_color_rgb} onChange={set('primary_color_rgb')} placeholder="47, 111, 79" /></Field>
            <Field label="Secondary Colour (RGB)"><input value={form.secondary_color_rgb} onChange={set('secondary_color_rgb')} placeholder="217, 164, 65" /></Field>
            <Field label="Official Font">
              <select value={form.font_family} onChange={set('font_family')}>
                {FONTS.map(f => <option key={f} value={f}>{f}</option>)}
              </select>
            </Field>
          </div>
          <div className="sch-grid-2">
            <Field label="School Gender Structure">
              <select value={form.gender_policy} onChange={set('gender_policy')}>
                <option value="boys_only">Boys’ school only</option>
                <option value="girls_only">Girls’ school only</option>
                <option value="mixed">Mixed (Co-ed)</option>
              </select>
            </Field>
            {form.gender_policy === 'mixed' && (
              <Field label="Mixed Class Structure">
                <select value={form.mixed_class_policy} onChange={set('mixed_class_policy')}>
                  <option value="mixed_classes">Mixed classes</option>
                  <option value="separate_classes">Separate boys’ &amp; girls’ classes</option>
                </select>
              </Field>
            )}
          </div>

          <h3 className="sch-subhead"><Users size={18} /> School Organogram</h3>
          {([
            ['principal', 'Principal'],
            ['vice_principal', 'Vice Principal'],
            ['school_manager', 'School Manager (Admin Team)'],
            ['finance_manager', 'Finance Manager (Admin Team)'],
            ['hr_manager', 'HR Manager (Admin Team)'],
          ] as const).map(([key, label]) => {
            const p = organogram[key] ?? EMPTY_PERSON;
            return (
              <div key={key} className="sch-inset" style={{ marginTop: '.6rem' }}>
                <strong style={{ display: 'block', marginBottom: '.4rem' }}>{label}</strong>
                <div className="sch-grid-4">
                  <Field label="Name"><input value={p.first_name} onChange={e => updatePerson(key, 'first_name', e.target.value)} /></Field>
                  <Field label="Surname"><input value={p.last_name} onChange={e => updatePerson(key, 'last_name', e.target.value)} /></Field>
                  <Field label="Email"><input type="email" value={p.email} onChange={e => updatePerson(key, 'email', e.target.value)} /></Field>
                  <Field label="Phone"><input type="tel" value={p.phone} onChange={e => updatePerson(key, 'phone', e.target.value)} /></Field>
                </div>
              </div>
            );
          })}

          {isSuperAdmin && (
            <button className="sch-btn sch-btn-primary" style={{ marginTop: '1rem' }} onClick={save}>
              Save school profile
            </button>
          )}
        </fieldset>
        {!isSuperAdmin && <p className="sch-muted">Only a Super Admin can modify school identity and organogram settings.</p>}
      </section>

      <section className="sch-card">
        <h2 className="sch-card-title"><Smartphone size={22} /> School Sign-In Link</h2>
        <p className="sch-muted">Share this link with teachers, coaches, students, and parents:</p>
        <div className="sch-copy-row">
          <code>{link}</code>
          <button className="sch-btn sch-btn-ghost sch-btn-sm" onClick={() => navigator.clipboard.writeText(link).then(() => toast.success('Link copied.'))}><Copy size={18} /> Copy</button>
        </div>
      </section>

      {isSuperAdmin && (
        <section className="sch-card">
          <h2 className="sch-card-title"><Database size={22} /> Sample Data</h2>
          <p className="sch-muted">Load sample classes, extra-murals, and learners for testing.</p>
          <button className="sch-btn sch-btn-ghost" onClick={seed} disabled={seeding}>{seeding ? 'Loading…' : 'Load demo data'}</button>
        </section>
      )}
    </div>
  );
}
