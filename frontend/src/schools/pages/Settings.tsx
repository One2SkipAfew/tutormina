import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Copy, Database, Plus, School as SchoolIcon, Settings as SettingsIcon, Smartphone } from 'lucide-react';
import { useSchool } from '../context/SchoolContext';
import { must, supabase } from '../lib/api';
import { schoolsUrl } from '../lib/host';
import { Field, PageHeader, useToast } from '../components/ui';

export default function Settings() {
  const { school, isSuperAdmin, refresh, cohorts } = useSchool();
  const toast = useToast();
  const [form, setForm] = useState({
    name: school?.name ?? '', motto: school?.motto ?? '', email: school?.email ?? '', phone: school?.phone ?? '',
    address: school?.address ?? '', academic_year: school?.academic_year ?? new Date().getFullYear(),
  });
  const [seeding, setSeeding] = useState(false);
  if (!school) return null;
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm(f => ({ ...f, [k]: k === 'academic_year' ? Number(e.target.value) : e.target.value }));

  const save = async () => {
    try {
      must(await supabase.from('sch_schools').update({ ...form, motto: form.motto || null, email: form.email || null, phone: form.phone || null, address: form.address || null }).eq('id', school.id));
      await refresh();
      toast.success('School details saved.');
    } catch (err) { toast.error(err); }
  };

  const seed = async () => {
    if (cohorts.length && !confirm('Demo data will be added alongside your existing classes. Continue?')) return;
    setSeeding(true);
    try {
      must(await supabase.rpc('sch_seed_demo', { p_school: school.id }));
      await refresh();
      toast.success('Demo data loaded. Switch to the Parent view from the top-right to see the parent experience.');
    } catch (err) { toast.error(err); } finally { setSeeding(false); }
  };

  const link = schoolsUrl('/');

  return (
    <div className="sch-page">
      <PageHeader icon={<SettingsIcon size={28} />} title="School Settings" />
      <section className="sch-card">
        <h2 className="sch-card-title">School details</h2>
        <fieldset disabled={!isSuperAdmin} className="sch-fieldset">
          <Field label="School name"><input value={form.name} onChange={set('name')} /></Field>
          <Field label="Motto (optional)"><input value={form.motto} onChange={set('motto')} /></Field>
          <div className="sch-grid-2">
            <Field label="Office email"><input type="email" value={form.email} onChange={set('email')} /></Field>
            <Field label="Office phone"><input type="tel" value={form.phone} onChange={set('phone')} /></Field>
            <Field label="Address"><input value={form.address} onChange={set('address')} /></Field>
            <Field label="Academic year" hint="Report cards use this year."><input type="number" value={form.academic_year} onChange={set('academic_year')} /></Field>
          </div>
          {isSuperAdmin && <button className="sch-btn sch-btn-primary" onClick={save}>Save details</button>}
        </fieldset>
        {!isSuperAdmin && <p className="sch-muted">Only the Super Admin can change these details.</p>}
      </section>

      <section className="sch-card">
        <h2 className="sch-card-title"><Smartphone size={22} /> Getting parents onto their phones</h2>
        <p>Share this address with parents. Once they’ve signed in, they can add it to their home screen so it opens like an app:</p>
        <div className="sch-copy-row">
          <code>{link}</code>
          <button className="sch-btn sch-btn-ghost sch-btn-sm" onClick={() => navigator.clipboard.writeText(link).then(() => toast.success('Link copied.'))}><Copy size={18} /> Copy</button>
        </div>
        <ul className="sch-steps">
          <li><strong>Android (Chrome):</strong> tap the ⋮ menu → <em>Add to Home screen</em>.</li>
          <li><strong>iPhone (Safari):</strong> tap the Share button → <em>Add to Home Screen</em>.</li>
        </ul>
      </section>

      {isSuperAdmin && (
        <section className="sch-card">
          <h2 className="sch-card-title"><SchoolIcon size={22} /> Register another school</h2>
          <p className="sch-muted">Manage multiple schools under your Super Admin account and switch between them from the top-right menu.</p>
          <Link to="/register" className="sch-btn sch-btn-ghost"><Plus size={18} /> Register another school</Link>
        </section>
      )}

      {isSuperAdmin && (
        <section className="sch-card">
          <h2 className="sch-card-title"><Database size={22} /> Demo data</h2>
          <p className="sch-muted">Adds 3 classes, 3 sports teams, 24 learners, subjects, course plans, marks, notices and a live class — and links you as a parent of one learner so you can demonstrate the Parent view.</p>
          <button className="sch-btn sch-btn-ghost" onClick={seed} disabled={seeding}>{seeding ? 'Loading…' : 'Load demo data'}</button>
        </section>
      )}
    </div>
  );
}
