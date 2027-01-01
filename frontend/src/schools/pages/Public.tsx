import { useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle, ArrowLeft, ArrowRight, CheckCircle2, Clock,
  Eye, EyeOff, FileCheck2, KeyRound, LogOut, MailCheck, Upload, Users,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import IdleLogoutNotice from '../../components/shared/IdleLogoutNotice';
import { useSchool } from '../context/SchoolContext';
import {
  completeFirstLoginPasswordReset, loginWithIdentifier, resubmitSchoolRegistration,
  submitSchoolRegistration, supabase,
} from '../lib/api';
import { schoolsUrl } from '../lib/host';
import { LEGAL_LAST_UPDATED } from '../../lib/company';
import type { School, SchoolOwnership, SchoolPhase } from '../lib/types';
import { Field, useToast } from '../components/ui';
import { AuthLayout } from '../components/PublicShell';

export function SignIn() {
  const navigate = useNavigate();
  const toast = useToast();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [busy, setBusy] = useState(false);
  const [resetSent, setResetSent] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await loginWithIdentifier(identifier, password);
      navigate('/app');
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  };

  const forgot = async () => {
    const cleaned = identifier.trim();
    if (!cleaned) return toast.info('Type your school name, username, or email first, then tap “Forgot password”.');
    if (!cleaned.includes('@')) {
      return toast.info('Teachers, coaches, students, and parents can ask their school administrator or teacher to reset their password.');
    }
    const { error } = await supabase.auth.resetPasswordForEmail(cleaned, { redirectTo: schoolsUrl('/reset-password') });
    if (error) return toast.error(error);
    setResetSent(true);
  };

  return (
    <AuthLayout
      title="Welcome back"
      intro="One sign-in for your whole school: administrators, teachers, coaches, learners and parents."
      points={['Super Admins can sign in with the school name', 'Staff, learners and parents use the username the school gave them', 'First time? You’ll be asked to choose your own password']}
    >
      <form className="sch-card sch-auth" onSubmit={submit}>
        <h1>Sign in</h1>
        <IdleLogoutNotice />
        <p className="sch-muted">Sign in with your <strong>School Name</strong> (Super Admins), <strong>Username</strong>, or <strong>Email</strong>.</p>
        <Field label="School name, username, or email">
          <input
            type="text"
            autoComplete="username"
            autoCapitalize="none"
            required
            placeholder="e.g. Greenfield Primary or t.mokoena"
            value={identifier}
            onChange={e => setIdentifier(e.target.value)}
          />
        </Field>
        <Field label="Password">
          <div className="sch-password-row">
            <input
              type={showPw ? 'text' : 'password'}
              autoComplete="current-password"
              required
              value={password}
              onChange={e => setPassword(e.target.value)}
            />
            <button type="button" className="sch-btn sch-btn-ghost sch-btn-sm" onClick={() => setShowPw(v => !v)} aria-label={showPw ? 'Hide password' : 'Show password'}>
              {showPw ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          </div>
        </Field>
        <button className="sch-btn sch-btn-primary sch-btn-block sch-btn-lg" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
        <button type="button" className="sch-link-btn" onClick={forgot}>Forgot password?</button>
        {resetSent && <p className="sch-notice"><MailCheck size={20} /> We’ve emailed you a link to choose a new password.</p>}
        <hr />
        <p className="sch-muted">Registering a school on TutorMina? <Link to="/register">Apply to register your school</Link>.</p>
      </form>
    </AuthLayout>
  );
}

export function ResetPassword() {
  const navigate = useNavigate();
  const toast = useToast();
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const { error } = await supabase.auth.updateUser({ password });
    if (error) return toast.error(error);
    toast.success('Password updated.');
    navigate('/app');
  };
  return (
    <AuthLayout
      title="Secure your account"
      intro="Pick a password you don’t use anywhere else."
      points={['Use at least 8 characters', 'A short phrase is easier to remember than symbols']}
    >
      <form className="sch-card sch-auth" onSubmit={submit}>
        <h1>Choose a new password</h1>
        <Field label="New password" hint="At least 8 characters.">
          <div className="sch-password-row">
            <input type={showPw ? 'text' : 'password'} minLength={8} required value={password} onChange={e => setPassword(e.target.value)} />
            <button type="button" className="sch-btn sch-btn-ghost sch-btn-sm" onClick={() => setShowPw(v => !v)}>
              {showPw ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          </div>
        </Field>
        <button className="sch-btn sch-btn-primary sch-btn-block sch-btn-lg">Save password</button>
      </form>
    </AuthLayout>
  );
}

/** Prompted automatically on first login when an account was provisioned with a temporary password. */
export function ForcePasswordResetCard() {
  const { signOut } = useAuth();
  const { member, clearMustResetPassword, refresh } = useSchool();
  const toast = useToast();
  const [pw, setPw] = useState('');
  const [confirmPw, setConfirmPw] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (pw.length < 8) return toast.error('Please choose a password of at least 8 characters.');
    if (pw !== confirmPw) return toast.error('Your passwords do not match.');
    setBusy(true);
    try {
      await completeFirstLoginPasswordReset(pw);
      clearMustResetPassword();
      await refresh();
      toast.success('Your personal password has been saved. Welcome!');
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="sch-fullpage">
      <form className="sch-card sch-auth" onSubmit={submit}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '.6rem', color: 'var(--sch-accent)' }}>
          <KeyRound size={28} />
          <h1 style={{ margin: 0, fontSize: '1.45rem' }}>Create your password</h1>
        </div>
        <p className="sch-muted">
          Welcome{member?.full_name ? `, ${member.full_name}` : ''}! Because you signed in with a temporary password, please set your own personal password to continue.
        </p>
        <Field label="New password" hint="At least 8 characters.">
          <div className="sch-password-row">
            <input type={showPw ? 'text' : 'password'} minLength={8} required value={pw} onChange={e => setPw(e.target.value)} autoComplete="new-password" />
            <button type="button" className="sch-btn sch-btn-ghost sch-btn-sm" onClick={() => setShowPw(v => !v)} aria-label={showPw ? 'Hide' : 'Show'}>
              {showPw ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          </div>
        </Field>
        <Field label="Confirm new password">
          <div className="sch-password-row">
            <input type={showConfirm ? 'text' : 'password'} minLength={8} required value={confirmPw} onChange={e => setConfirmPw(e.target.value)} autoComplete="new-password" />
            <button type="button" className="sch-btn sch-btn-ghost sch-btn-sm" onClick={() => setShowConfirm(v => !v)} aria-label={showConfirm ? 'Hide' : 'Show'}>
              {showConfirm ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          </div>
        </Field>
        <button className="sch-btn sch-btn-primary sch-btn-block sch-btn-lg" disabled={busy}>
          {busy ? 'Saving password…' : 'Save & continue'}
        </button>
        <button type="button" className="sch-link-btn" onClick={() => signOut()}><LogOut size={16} /> Sign out</button>
      </form>
    </div>
  );
}

/** Displayed when a school application is still pending TutorMina Admin review or was declined. */
export function SchoolApplicationStatusCard({ school }: { school: School }) {
  const { signOut } = useAuth();
  const { refresh } = useSchool();
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [certFile, setCertFile] = useState<File | null>(null);
  const [form, setForm] = useState({
    registered_name: school.name,
    trading_name: school.trading_name ?? school.name,
    school_phase: school.school_phase ?? 'primary',
    ownership_type: school.ownership_type ?? 'public',
    emis_or_reg_number: school.emis_or_reg_number ?? '',
    office_phone: school.office_phone ?? school.phone ?? '',
    admin_phone: school.admin_phone ?? '',
    school_email: school.email ?? '',
    street: school.street_address?.street ?? '',
    suburb: school.street_address?.suburb ?? '',
    city: school.street_address?.city ?? '',
    code: school.street_address?.code ?? '',
    postal_same: school.postal_same_as_street ?? true,
    p_street: school.postal_address?.street ?? '',
    p_suburb: school.postal_address?.suburb ?? '',
    p_city: school.postal_address?.city ?? '',
    p_code: school.postal_address?.code ?? '',
  });

  const handleResubmit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('registered_name', form.registered_name);
      fd.append('trading_name', form.trading_name);
      fd.append('school_phase', form.school_phase);
      fd.append('ownership_type', form.ownership_type);
      fd.append('emis_or_reg_number', form.emis_or_reg_number);
      fd.append('office_phone', form.office_phone);
      fd.append('admin_phone', form.admin_phone);
      fd.append('school_email', form.school_email);
      fd.append('street_address_json', JSON.stringify({ street: form.street, suburb: form.suburb, city: form.city, code: form.code }));
      fd.append('postal_same_as_street', String(form.postal_same));
      fd.append('postal_address_json', JSON.stringify({ street: form.p_street, suburb: form.p_suburb, city: form.p_city, code: form.p_code }));
      if (certFile) fd.append('certificate', certFile);
      await resubmitSchoolRegistration(school.id, fd);
      toast.success('Application updated and resubmitted for approval.');
      setEditing(false);
      await refresh();
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  };

  if (editing) {
    return (
      <div className="sch-fullpage">
        <form className="sch-card sch-auth sch-auth-wide" onSubmit={handleResubmit}>
          <h1>Update &amp; resubmit application</h1>
          <div className="sch-grid-2">
            <Field label="School Registered Name"><input required value={form.registered_name} onChange={e => setForm(f => ({ ...f, registered_name: e.target.value }))} /></Field>
            <Field label="Trading As Name"><input required value={form.trading_name} onChange={e => setForm(f => ({ ...f, trading_name: e.target.value }))} /></Field>
            <Field label="School Phase">
              <select value={form.school_phase} onChange={e => setForm(f => ({ ...f, school_phase: e.target.value as SchoolPhase }))}>
                <option value="primary">Primary School (Grades 000 – 7)</option>
                <option value="high">High School (Grades 8 – 12)</option>
              </select>
            </Field>
            <Field label={form.ownership_type === 'public' ? 'DBE EMIS Number' : 'Registration Number'}>
              <input required value={form.emis_or_reg_number} onChange={e => setForm(f => ({ ...f, emis_or_reg_number: e.target.value }))} />
            </Field>
            <Field label="Office Number"><input required value={form.office_phone} onChange={e => setForm(f => ({ ...f, office_phone: e.target.value }))} /></Field>
            <Field label="Administrator’s Number"><input required value={form.admin_phone} onChange={e => setForm(f => ({ ...f, admin_phone: e.target.value }))} /></Field>
          </div>
          <Field label="School Email Address"><input type="email" required value={form.school_email} onChange={e => setForm(f => ({ ...f, school_email: e.target.value }))} /></Field>
          <Field label="Replacement Registration Certificate (optional)">
            <input type="file" accept=".pdf,image/*" onChange={e => setCertFile(e.target.files?.[0] ?? null)} />
          </Field>
          <div className="sch-row-end">
            <button type="button" className="sch-btn sch-btn-ghost" onClick={() => setEditing(false)}>Cancel</button>
            <button className="sch-btn sch-btn-primary" disabled={busy}>{busy ? 'Submitting…' : 'Resubmit application'}</button>
          </div>
        </form>
      </div>
    );
  }

  const isDeclined = school.approval_status === 'declined';
  return (
    <div className="sch-fullpage">
      <div className="sch-card sch-auth sch-center">
        {isDeclined ? <AlertTriangle size={48} className="sch-danger" /> : <Clock size={48} className="sch-accent" />}
        <h1>{isDeclined ? 'Your school application was declined' : 'Your school application is under review'}</h1>
        <p className="sch-muted">
          {isDeclined
            ? `Thank you for applying to register ${school.name}. Please review the feedback below — you can update your details and resubmit.`
            : `We’ve received the registration application and certificate for ${school.name}. Our TutorMina administration team will review your application and email you as soon as it’s approved.`}
        </p>
        {isDeclined && school.approval_reason && (
          <div className="sch-inset" style={{ textAlign: 'left', width: '100%' }}>
            <strong>Reason provided by reviewer:</strong>
            <p style={{ margin: '.35rem 0 0' }}>{school.approval_reason}</p>
          </div>
        )}
        <div style={{ display: 'flex', gap: '.6rem', width: '100%', flexDirection: 'column', marginTop: '.75rem' }}>
          {!isDeclined && (
            <button className="sch-btn sch-btn-primary sch-btn-block" onClick={() => refresh()}>Check approval status</button>
          )}
          {isDeclined && (
            <button className="sch-btn sch-btn-primary sch-btn-block" onClick={() => setEditing(true)}>Update &amp; resubmit application</button>
          )}
          <button className="sch-btn sch-btn-ghost sch-btn-block" onClick={() => signOut()}><LogOut size={18} /> Sign out</button>
        </div>
      </div>
    </div>
  );
}

export function RegisterSchool() {
  const toast = useToast();
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [busy, setBusy] = useState(false);
  const [submittedSchool, setSubmittedSchool] = useState<{ name: string; contactEmail: string } | null>(null);

  const [schoolPhase, setSchoolPhase] = useState<SchoolPhase>('primary');
  const [ownershipType, setOwnershipType] = useState<SchoolOwnership>('public');
  const [registeredName, setRegisteredName] = useState('');
  const [tradingName, setTradingName] = useState('');
  const [emisOrReg, setEmisOrReg] = useState('');
  const [officePhone, setOfficePhone] = useState('');
  const [adminPhone, setAdminPhone] = useState('');
  const [schoolEmail, setSchoolEmail] = useState('');

  const [street, setStreet] = useState({ street: '', suburb: '', city: '', code: '' });
  const [postalSame, setPostalSame] = useState(true);
  const [postal, setPostal] = useState({ street: '', suburb: '', city: '', code: '' });
  const [certFile, setCertFile] = useState<File | null>(null);

  const [contactFirst, setContactFirst] = useState('');
  const [contactLast, setContactLast] = useState('');
  const [contactIdPassport, setContactIdPassport] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [adminPhoto, setAdminPhoto] = useState<File | null>(null);
  const [adminPhotoPreview, setAdminPhotoPreview] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [showConfirmPw, setShowConfirmPw] = useState(false);
  const [agreed, setAgreed] = useState(false);

  const validateStep1 = (): string | null => {
    if (!registeredName.trim()) return 'Enter the School Registered Name.';
    if (!tradingName.trim()) return 'Enter the Trading As Name.';
    if (!emisOrReg.trim()) return ownershipType === 'public' ? 'Enter the DBE EMIS Number.' : 'Enter the School Registration Number.';
    if (!officePhone.trim()) return 'Enter the school Office Number.';
    if (!adminPhone.trim()) return 'Enter the Administrator’s Number.';
    if (!schoolEmail.trim() || !schoolEmail.includes('@')) return 'Enter a valid School Email Address.';
    return null;
  };

  const validateStep2 = (): string | null => {
    if (!street.street.trim() || !street.suburb.trim() || !street.city.trim() || !street.code.trim()) {
      return 'Complete all 4 lines of the Street Address (Street, Suburb, City, Code).';
    }
    if (!postalSame && (!postal.street.trim() || !postal.suburb.trim() || !postal.city.trim() || !postal.code.trim())) {
      return 'Complete all 4 lines of the Postal Address, or tick “Same as street address”.';
    }
    if (!certFile) return 'Please upload the School Registration Certificate.';
    return null;
  };

  const goNext = () => {
    const err = step === 1 ? validateStep1() : validateStep2();
    if (err) return toast.error(err);
    setStep(s => (s === 1 ? 2 : 3));
  };

  const handlePhotoPick = (file: File | null) => {
    setAdminPhoto(file);
    if (adminPhotoPreview) URL.revokeObjectURL(adminPhotoPreview);
    setAdminPhotoPreview(file ? URL.createObjectURL(file) : null);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const s1 = validateStep1();
    if (s1) { setStep(1); return toast.error(s1); }
    const s2 = validateStep2();
    if (s2) { setStep(2); return toast.error(s2); }

    if (!contactFirst.trim() || !contactLast.trim()) return toast.error('Enter the administrator’s Name and Surname.');
    if (!contactIdPassport.trim()) return toast.error('Enter the administrator’s ID or Passport Number.');
    if (!contactEmail.trim() || !contactEmail.includes('@')) return toast.error('Enter a valid personal/administrator email address.');
    if (contactEmail.trim().toLowerCase() === schoolEmail.trim().toLowerCase()) {
      return toast.error('The administrator’s email address cannot be the same as the school’s email address.');
    }
    if (!adminPhoto) return toast.error('Please upload a picture/headshot of the administrator.');
    if (password.length < 8) return toast.error('Password must be at least 8 characters.');
    if (password !== confirmPassword) return toast.error('Password and Confirm Password do not match.');

    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('registered_name', registeredName.trim());
      fd.append('trading_name', tradingName.trim());
      fd.append('school_phase', schoolPhase);
      fd.append('ownership_type', ownershipType);
      fd.append('emis_or_reg_number', emisOrReg.trim());
      fd.append('office_phone', officePhone.trim());
      fd.append('admin_phone', adminPhone.trim());
      fd.append('school_email', schoolEmail.trim());
      fd.append('street_address_json', JSON.stringify(street));
      fd.append('postal_same_as_street', String(postalSame));
      fd.append('postal_address_json', JSON.stringify(postalSame ? street : postal));
      fd.append('contact_first_name', contactFirst.trim());
      fd.append('contact_last_name', contactLast.trim());
      fd.append('contact_id_passport', contactIdPassport.trim());
      fd.append('contact_email', contactEmail.trim());
      fd.append('password', password);
      fd.append('certificate', certFile!);
      fd.append('admin_photo', adminPhoto);

      await submitSchoolRegistration(fd);
      setSubmittedSchool({ name: registeredName.trim(), contactEmail: contactEmail.trim() });
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  };

  if (submittedSchool) {
    return (
      <AuthLayout
        title="You’re on your way"
        intro="Here’s what happens next."
        points={['Our team reviews your application', 'You’ll receive an email with the outcome', 'Sign in and set up your school’s identity, organogram and classes']}
      >
        <div className="sch-card sch-auth sch-center" style={{ maxWidth: '540px' }}>
          <CheckCircle2 size={52} className="sch-accent" />
          <h1>School application submitted!</h1>
          <p>
            Thank you for registering <strong>{submittedSchool.name}</strong>. We’ve sent a confirmation email to <strong>{submittedSchool.contactEmail}</strong>, and your application is now with our vetting team for review.
          </p>
          <p className="sch-muted">
            Once approved, sign in using your school name (<strong>{submittedSchool.name}</strong>) and password to complete your initial school profile setup.
          </p>
          <Link to="/signin" className="sch-btn sch-btn-primary sch-btn-block sch-btn-lg">Go to Sign in</Link>
        </div>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      wide
      title="Bring your school on board"
      intro="Three short steps. Have these ready:"
      points={['EMIS or registration number', 'School registration certificate (PDF or image)', 'Office email and contact numbers', 'ID or passport number and a photo of your primary administrator']}
    >
      <form className="sch-card sch-auth sch-auth-wide" onSubmit={handleSubmit} style={{ maxWidth: '680px' }}>
        <h1>Register your school</h1>
        <p className="sch-muted">
          Complete the 3 short steps below to submit your school for verification. Once approved, you’ll sign in with your school name and password as <strong>Super Admin</strong>.
        </p>

        {/* Stepper */}
        <div className="sch-stepper">
          {[
            { n: 1 as const, label: '1. School Details' },
            { n: 2 as const, label: '2. Address & Certificate' },
            { n: 3 as const, label: '3. Primary Administrator' },
          ].map(item => (
            <button
              type="button"
              key={item.n}
              className={`sch-step-pill ${step === item.n ? 'active' : step > item.n ? 'done' : ''}`}
              onClick={() => { if (item.n < step) setStep(item.n); }}
            >
              {item.label}
            </button>
          ))}
        </div>

        {step === 1 && (
          <>
            <Field label="School Phase (MVP Rollout)">
              <div className="sch-choice-grid" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }}>
                <button type="button" className={`sch-choice ${schoolPhase === 'primary' ? 'active' : ''}`} onClick={() => setSchoolPhase('primary')}>
                  <strong>Primary School</strong>
                  <small>Grades 000 to Grade 7</small>
                </button>
                <button type="button" className={`sch-choice ${schoolPhase === 'high' ? 'active' : ''}`} onClick={() => setSchoolPhase('high')}>
                  <strong>High School</strong>
                  <small>Grade 8 to Grade 12</small>
                </button>
              </div>
            </Field>

            <div className="sch-grid-2">
              <Field label="School Registered Name">
                <input required value={registeredName} onChange={e => {
                  const v = e.target.value;
                  setRegisteredName(v);
                  if (!tradingName || tradingName === registeredName) setTradingName(v);
                }} placeholder="e.g. Greenfield Primary School" />
              </Field>
              <Field label="Trading As Name">
                <input required value={tradingName} onChange={e => setTradingName(e.target.value)} placeholder="e.g. Greenfield Primary" />
              </Field>
            </div>

            <div className="sch-grid-2">
              <Field label="School Sector">
                <select value={ownershipType} onChange={e => setOwnershipType(e.target.value as SchoolOwnership)}>
                  <option value="public">Public School (DBE)</option>
                  <option value="private">Private / Independent School</option>
                </select>
              </Field>
              <Field label={ownershipType === 'public' ? 'DBE EMIS Number' : 'Registration Number'}>
                <input
                  required
                  value={emisOrReg}
                  onChange={e => setEmisOrReg(e.target.value)}
                  placeholder={ownershipType === 'public' ? 'e.g. 700123456' : 'e.g. REG-2024-0981'}
                />
              </Field>
            </div>

            <div className="sch-grid-2">
              <Field label="Office Number">
                <input type="tel" required value={officePhone} onChange={e => setOfficePhone(e.target.value)} placeholder="e.g. 011 555 0100" />
              </Field>
              <Field label="Administrator’s Number">
                <input type="tel" required value={adminPhone} onChange={e => setAdminPhone(e.target.value)} placeholder="e.g. 082 555 0199" />
              </Field>
            </div>

            <Field label="School Email Address" hint="Official school office email address.">
              <input type="email" required value={schoolEmail} onChange={e => setSchoolEmail(e.target.value)} placeholder="office@greenfield.edu.za" />
            </Field>

            <div className="sch-row-end">
              <button type="button" className="sch-btn sch-btn-primary" onClick={goNext}>
                Next: Address &amp; Certificate <ArrowRight size={18} />
              </button>
            </div>
          </>
        )}

        {step === 2 && (
          <>
            <h3 className="sch-subhead" style={{ marginTop: 0 }}>Street Address</h3>
            <Field label="Line 1 — Street address">
              <input required value={street.street} onChange={e => setStreet(s => ({ ...s, street: e.target.value }))} placeholder="e.g. 42 Jacaranda Avenue" />
            </Field>
            <div className="sch-grid-3">
              <Field label="Line 2 — Suburb">
                <input required value={street.suburb} onChange={e => setStreet(s => ({ ...s, suburb: e.target.value }))} placeholder="Parkhurst" />
              </Field>
              <Field label="Line 3 — City">
                <input required value={street.city} onChange={e => setStreet(s => ({ ...s, city: e.target.value }))} placeholder="Johannesburg" />
              </Field>
              <Field label="Line 4 — Postal Code">
                <input required value={street.code} onChange={e => setStreet(s => ({ ...s, code: e.target.value }))} placeholder="2193" />
              </Field>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: '.75rem', marginBottom: '.4rem' }}>
              <h3 className="sch-subhead" style={{ margin: 0 }}>Postal Address</h3>
              <label className="sch-check-inline">
                <input type="checkbox" checked={postalSame} onChange={e => setPostalSame(e.target.checked)} />
                <span>Same as street address</span>
              </label>
            </div>

            {!postalSame && (
              <>
                <Field label="Line 1 — Postal Box / Street">
                  <input required value={postal.street} onChange={e => setPostal(p => ({ ...p, street: e.target.value }))} placeholder="e.g. P.O. Box 1420" />
                </Field>
                <div className="sch-grid-3">
                  <Field label="Line 2 — Suburb">
                    <input required value={postal.suburb} onChange={e => setPostal(p => ({ ...p, suburb: e.target.value }))} />
                  </Field>
                  <Field label="Line 3 — City">
                    <input required value={postal.city} onChange={e => setPostal(p => ({ ...p, city: e.target.value }))} />
                  </Field>
                  <Field label="Line 4 — Postal Code">
                    <input required value={postal.code} onChange={e => setPostal(p => ({ ...p, code: e.target.value }))} />
                  </Field>
                </div>
              </>
            )}

            <Field label="School Registration Certificate" hint="Upload your official DBE / Provincial registration certificate (PDF or image).">
              <label className="sch-upload-box">
                {certFile ? <FileCheck2 size={24} className="sch-accent" /> : <Upload size={24} />}
                <div>
                  <strong>{certFile ? certFile.name : 'Click to upload registration certificate'}</strong>
                  <small>{certFile ? `${(certFile.size / 1024).toFixed(0)} KB · Click to replace` : 'PDF, PNG, or JPG up to 25 MB'}</small>
                </div>
                <input type="file" accept=".pdf,image/*" hidden onChange={e => setCertFile(e.target.files?.[0] ?? null)} />
              </label>
            </Field>

            <div style={{ display: 'flex', justifyContent: 'space-between', gap: '.75rem', marginTop: '1rem' }}>
              <button type="button" className="sch-btn sch-btn-ghost" onClick={() => setStep(1)}>
                <ArrowLeft size={18} /> Back
              </button>
              <button type="button" className="sch-btn sch-btn-primary" onClick={goNext}>
                Next: Primary Administrator <ArrowRight size={18} />
              </button>
            </div>
          </>
        )}

        {step === 3 && (
          <>
            <p className="sch-muted" style={{ marginTop: 0 }}>
              Primary contact person for verification updates, platform communications, and Super Admin backup.
            </p>

            <div className="sch-photo-picker">
              <div className="sch-photo-circle">
                {adminPhotoPreview ? <img src={adminPhotoPreview} alt="Administrator" /> : <Users size={28} />}
              </div>
              <div>
                <label className="sch-btn sch-btn-ghost sch-btn-sm" style={{ cursor: 'pointer' }}>
                  <Upload size={16} /> {adminPhoto ? 'Change picture' : 'Upload picture of yourself'}
                  <input type="file" accept="image/*" hidden onChange={e => handlePhotoPick(e.target.files?.[0] ?? null)} />
                </label>
                <small className="sch-muted" style={{ display: 'block', marginTop: '.25rem' }}>Clear headshot photo (PNG or JPG)</small>
              </div>
            </div>

            <div className="sch-grid-2">
              <Field label="Name">
                <input required value={contactFirst} onChange={e => setContactFirst(e.target.value)} placeholder="e.g. Thabo" />
              </Field>
              <Field label="Surname">
                <input required value={contactLast} onChange={e => setContactLast(e.target.value)} placeholder="e.g. Mokoena" />
              </Field>
            </div>

            <div className="sch-grid-2">
              <Field label="ID / Passport Number">
                <input required value={contactIdPassport} onChange={e => setContactIdPassport(e.target.value)} placeholder="SA ID or Passport No." />
              </Field>
              <Field label="Administrator Email Address" hint={`Must differ from ${schoolEmail || 'the school email'}.`}>
                <input
                  type="email"
                  required
                  value={contactEmail}
                  onChange={e => setContactEmail(e.target.value)}
                  placeholder="t.mokoena@greenfield.edu.za"
                />
              </Field>
            </div>

            {contactEmail.trim() && contactEmail.trim().toLowerCase() === schoolEmail.trim().toLowerCase() && (
              <p className="sch-danger" style={{ fontSize: '.88rem', marginTop: '-.35rem' }}>
                Administrator email cannot be the same as the school’s email address.
              </p>
            )}

            <div className="sch-grid-2">
              <Field label="Create password" hint="At least 8 characters.">
                <div className="sch-password-row">
                  <input
                    type={showPw ? 'text' : 'password'}
                    minLength={8}
                    required
                    value={password}
                    onChange={e => setPassword(e.target.value)}
                    autoComplete="new-password"
                  />
                  <button type="button" className="sch-btn sch-btn-ghost sch-btn-sm" onClick={() => setShowPw(v => !v)} aria-label={showPw ? 'Hide password' : 'Show password'}>
                    {showPw ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
              </Field>
              <Field label="Confirm password">
                <div className="sch-password-row">
                  <input
                    type={showConfirmPw ? 'text' : 'password'}
                    minLength={8}
                    required
                    value={confirmPassword}
                    onChange={e => setConfirmPassword(e.target.value)}
                    autoComplete="new-password"
                  />
                  <button type="button" className="sch-btn sch-btn-ghost sch-btn-sm" onClick={() => setShowConfirmPw(v => !v)} aria-label={showConfirmPw ? 'Hide password' : 'Show password'}>
                    {showConfirmPw ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
              </Field>
            </div>

            <label className="sch-check-inline" style={{ alignItems: 'flex-start', margin: '.75rem 0', lineHeight: 1.5 }}>
              <input type="checkbox" required checked={agreed} onChange={e => setAgreed(e.target.checked)} />
              <span>I am authorised to act for this school. On its behalf I agree to the <Link to="/terms" target="_blank">Terms and Conditions</Link>, including the limits on TutorMina’s liability, and have read the <Link to="/privacy" target="_blank">Privacy Policy</Link>. The school will get the consent it needs from a parent or guardian before it adds a learner under 18.</span>
            </label>

            <div style={{ display: 'flex', justifyContent: 'space-between', gap: '.75rem', marginTop: '1rem' }}>
              <button type="button" className="sch-btn sch-btn-ghost" onClick={() => setStep(2)}>
                <ArrowLeft size={18} /> Back
              </button>
              <button className="sch-btn sch-btn-primary sch-btn-lg" disabled={busy}>
                {busy ? 'Submitting application…' : 'Create account & submit application'}
              </button>
            </div>
          </>
        )}
      </form>
    </AuthLayout>
  );
}

export function Join() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const toast = useToast();
  const [form, setForm] = useState({ name: params.get('name') ?? '', email: params.get('email') ?? '', password: '' });
  const [busy, setBusy] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const school = params.get('school');

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const [first, ...rest] = form.name.trim().split(/\s+/);
    const { data, error } = await supabase.auth.signUp({
      email: form.email.trim(),
      password: form.password,
      options: { emailRedirectTo: schoolsUrl('/signin'), data: { full_name: form.name.trim(), first_name: first, last_name: rest.join(' '), app: 'schools', terms_accepted_at: new Date().toISOString(), terms_version: LEGAL_LAST_UPDATED } },
    });
    setBusy(false);
    if (error) {
      if (/already registered/i.test(error.message)) {
        toast.info('You already have an account — just sign in.');
        return navigate('/signin');
      }
      return toast.error(error);
    }
    if (data.session) navigate('/app');
  };

  return (
    <AuthLayout
      title="You’ve been invited"
      intro="Create your account to join your school’s workspace."
      points={['Use the email address your invite was sent to', 'Already have a username and password? Just sign in']}
    >
      <form className="sch-card sch-auth" onSubmit={submit}>
        <h1>Accept your invite</h1>
        <p className="sch-muted">{school ? <>You’ve been invited to <strong>{school}</strong>. </> : null}Sign in if your school already sent you a username and password.</p>
        <Field label="Your full name"><input required value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} /></Field>
        <Field label="Email address"><input type="email" required value={form.email} onChange={e => setForm(f => ({ ...f, email: e.target.value }))} autoComplete="email" /></Field>
        <Field label="Choose a password" hint="At least 8 characters."><input type="password" minLength={8} required value={form.password} onChange={e => setForm(f => ({ ...f, password: e.target.value }))} autoComplete="new-password" /></Field>
        <label className="sch-check-inline" style={{ alignItems: 'flex-start', margin: '.75rem 0', lineHeight: 1.5 }}>
          <input type="checkbox" required checked={agreed} onChange={e => setAgreed(e.target.checked)} />
          <span>I agree to the <Link to="/terms" target="_blank">Terms and Conditions</Link>, including the limits on TutorMina’s liability, and have read the <Link to="/privacy" target="_blank">Privacy Policy</Link>.</span>
        </label>
        <button className="sch-btn sch-btn-primary sch-btn-block sch-btn-lg" disabled={busy}>{busy ? 'Creating account…' : 'Create my account'}</button>
      </form>
    </AuthLayout>
  );
}
