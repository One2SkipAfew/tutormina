import { useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { BookOpen, FileText, MessageCircle, ShieldCheck, Smartphone, Sparkles, Users, Video, MailCheck } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import IdleLogoutNotice from '../../components/shared/IdleLogoutNotice';
import { useSchool } from '../context/SchoolContext';
import { loginWithIdentifier, supabase } from '../lib/api';
import { schoolsUrl } from '../lib/host';
import { Field, useToast } from '../components/ui';

function PublicShell({ children }: { children: ReactNode }) {
  return (
    <div className="sch-public">
      <header className="sch-public-nav">
        <Link to="/" className="sch-public-brand"><img src="/logo.png?v=2" alt="" /> TutorMina <span>Schools</span></Link>
        <nav>
          <Link to="/signin" className="sch-btn sch-btn-ghost">Sign in</Link>
          <Link to="/register" className="sch-btn sch-btn-primary">Register a school</Link>
        </nav>
      </header>
      <main>{children}</main>
      <footer className="sch-public-foot">
        © {new Date().getFullYear()} TutorMina Schools · a <a href="https://tutormina.africa">TutorMina</a> product by From B 2 C
      </footer>
    </div>
  );
}

const FEATURES = [
  { icon: Users, title: 'Roles that match your school', text: 'Super Admin, Admin, Teacher, Coach and Parent — assigned per grade, class, sport, age group and boys / girls team.' },
  { icon: BookOpen, title: 'Plan & mark in one place', text: 'Teachers set weekly, monthly, term, mid-year and annual plans, then capture test and assignment marks in a simple list.' },
  { icon: FileText, title: 'Report cards, automatically', text: 'Marks roll up into term, mid-year and final report cards. Add a comment, press Publish, and parents see it.' },
  { icon: Smartphone, title: 'Built for parents’ phones', text: 'Big buttons, one child at a time, and only their own child’s results. Add it to the home screen like an app.' },
  { icon: MessageCircle, title: 'Messages to teachers & coaches', text: 'Parents leave a message in a teacher’s or coach’s inbox — no personal phone numbers needed.' },
  { icon: Video, title: 'Live classes', text: 'Host lessons, revision sessions and assemblies on video, straight from the browser.' },
  { icon: Sparkles, title: 'AI Insights', text: 'See where a class is struggling and get suggestions on what to revisit, from the marks you already capture.' },
  { icon: ShieldCheck, title: 'Private by design', text: 'Each family sees only their child. Marks stay hidden until the teacher releases them.' },
];

export function Landing() {
  const { session } = useAuth();
  const { school } = useSchool();
  if (session && school) return <Navigate to="/app" replace />;
  return (
    <PublicShell>
      <section className="sch-hero">
        <div>
          <h1>Your school’s classes, marks and parents — in one easy place.</h1>
          <p>TutorMina Schools helps teachers upload work and track progress, and gives parents a simple way to see how their child is doing, from any phone.</p>
          <div className="sch-hero-actions">
            <Link to="/register" className="sch-btn sch-btn-primary sch-btn-lg">Register your school</Link>
            <Link to="/signin" className="sch-btn sch-btn-ghost sch-btn-lg">Sign in</Link>
          </div>
          <p className="sch-muted">Given a username and password by your school? <Link to="/signin">Sign in straight away</Link> — no registration needed.</p>
        </div>
      </section>
      <section className="sch-features">
        {FEATURES.map(f => (
          <div key={f.title} className="sch-card sch-feature">
            <f.icon size={30} />
            <h3>{f.title}</h3>
            <p>{f.text}</p>
          </div>
        ))}
      </section>
    </PublicShell>
  );
}

export function SignIn() {
  const navigate = useNavigate();
  const toast = useToast();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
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
    if (!cleaned) return toast.info('Type your username or email first, then tap “Forgot password”.');
    if (!cleaned.includes('@')) {
      return toast.info('Ask your school administrator to reset your password and share a new one with you.');
    }
    const { error } = await supabase.auth.resetPasswordForEmail(cleaned, { redirectTo: schoolsUrl('/reset-password') });
    if (error) return toast.error(error);
    setResetSent(true);
  };

  return (
    <PublicShell>
      <form className="sch-card sch-auth" onSubmit={submit}>
        <h1>Sign in</h1>
        <IdleLogoutNotice />
        <p className="sch-muted">Enter the username (or email) and password your school gave you.</p>
        <Field label="Username or email">
          <input
            type="text"
            autoComplete="username"
            autoCapitalize="none"
            required
            placeholder="e.g. n.dlamini or name@school.co.za"
            value={identifier}
            onChange={e => setIdentifier(e.target.value)}
          />
        </Field>
        <Field label="Password"><input type="password" autoComplete="current-password" required value={password} onChange={e => setPassword(e.target.value)} /></Field>
        <button className="sch-btn sch-btn-primary sch-btn-block sch-btn-lg" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
        <button type="button" className="sch-link-btn" onClick={forgot}>Forgot password?</button>
        {resetSent && <p className="sch-notice"><MailCheck size={20} /> We’ve emailed you a link to choose a new password.</p>}
        <hr />
        <p className="sch-muted">Need login details? Ask your school administrator. Setting up a school? <Link to="/register">Register a school</Link>.</p>
      </form>
    </PublicShell>
  );
}

export function ResetPassword() {
  const navigate = useNavigate();
  const toast = useToast();
  const [password, setPassword] = useState('');
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const { error } = await supabase.auth.updateUser({ password });
    if (error) return toast.error(error);
    toast.success('Password updated.');
    navigate('/app');
  };
  return (
    <PublicShell>
      <form className="sch-card sch-auth" onSubmit={submit}>
        <h1>Choose a new password</h1>
        <Field label="New password" hint="At least 8 characters."><input type="password" minLength={8} required value={password} onChange={e => setPassword(e.target.value)} /></Field>
        <button className="sch-btn sch-btn-primary sch-btn-block sch-btn-lg">Save password</button>
      </form>
    </PublicShell>
  );
}

function CheckEmail({ email }: { email: string }) {
  return (
    <div className="sch-card sch-auth sch-center">
      <MailCheck size={48} className="sch-accent" />
      <h1>Check your email</h1>
      <p>We’ve sent a confirmation link to <strong>{email}</strong>. Tap it, then sign in — everything will be ready for you.</p>
      <Link to="/signin" className="sch-btn sch-btn-primary sch-btn-block">Go to sign in</Link>
    </div>
  );
}

export function RegisterSchool() {
  const { session, user } = useAuth();
  const { refresh, switchSchool, school: activeSchool, member } = useSchool();
  const navigate = useNavigate();
  const toast = useToast();
  const [form, setForm] = useState({ school: '', phone: '', address: '', name: member?.full_name ?? '', email: '', password: '' });
  const [busy, setBusy] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm(f => ({ ...f, [k]: e.target.value }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      if (session) {
        // Already signed in (e.g. an existing TutorMina account) — just create the school.
        const fallbackName = `${user?.user_metadata?.first_name ?? ''} ${user?.user_metadata?.last_name ?? ''}`.trim();
        const { data, error } = await supabase.rpc('sch_register_school', {
          p_name: form.school, p_full_name: form.name || fallbackName, p_email: user?.email, p_phone: form.phone || null, p_address: form.address || null,
        });
        if (error) throw new Error(error.message);
        switchSchool(data as string);
        await refresh();
        toast.success(`${form.school} is registered. Welcome!`);
        navigate('/app');
        return;
      }
      const [first, ...rest] = form.name.trim().split(/\s+/);
      const { data, error } = await supabase.auth.signUp({
        email: form.email.trim(),
        password: form.password,
        options: {
          emailRedirectTo: schoolsUrl('/signin'),
          data: {
            full_name: form.name.trim(), first_name: first, last_name: rest.join(' '), app: 'schools',
            pending_school: { name: form.school.trim(), phone: form.phone, address: form.address },
          },
        },
      });
      if (error) throw new Error(error.message);
      if (data.session) {
        toast.success(`${form.school} is registered. Welcome!`);
        navigate('/app');
      } else {
        setSentTo(form.email.trim());
      }
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  };

  if (sentTo) return <PublicShell><CheckEmail email={sentTo} /></PublicShell>;

  return (
    <PublicShell>
      <form className="sch-card sch-auth sch-auth-wide" onSubmit={submit}>
        <h1>{session && activeSchool ? 'Register another school' : 'Register your school'}</h1>
        <p className="sch-muted">You’ll be the school’s <strong>Super Admin</strong>, and you can create and manage accounts for admins, teachers, coaches and parents afterwards.</p>
        <h3 className="sch-subhead">About the school</h3>
        <Field label="School name"><input required value={form.school} onChange={set('school')} placeholder="e.g. Greenfield Primary School" /></Field>
        <div className="sch-grid-2">
          <Field label="Office phone (optional)"><input type="tel" value={form.phone} onChange={set('phone')} /></Field>
          <Field label="Town / suburb (optional)"><input value={form.address} onChange={set('address')} /></Field>
        </div>
        <h3 className="sch-subhead">About you</h3>
        <Field label="Your full name"><input required={!session} value={form.name} onChange={set('name')} placeholder={member?.full_name || undefined} /></Field>
        {!session && (
          <div className="sch-grid-2">
            <Field label="Email address"><input type="email" required value={form.email} onChange={set('email')} autoComplete="email" /></Field>
            <Field label="Password" hint="At least 8 characters."><input type="password" minLength={8} required value={form.password} onChange={set('password')} autoComplete="new-password" /></Field>
          </div>
        )}
        <button className="sch-btn sch-btn-primary sch-btn-block sch-btn-lg" disabled={busy}>{busy ? 'Registering…' : 'Register school'}</button>
        {session && activeSchool && (
          <Link to="/app" className="sch-btn sch-btn-ghost sch-btn-block" style={{ marginTop: '.5rem' }}>Back to {activeSchool.name}</Link>
        )}
      </form>
    </PublicShell>
  );
}

export function Join() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const toast = useToast();
  const [form, setForm] = useState({ name: params.get('name') ?? '', email: params.get('email') ?? '', password: '' });
  const [busy, setBusy] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const school = params.get('school');

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const [first, ...rest] = form.name.trim().split(/\s+/);
    const { data, error } = await supabase.auth.signUp({
      email: form.email.trim(),
      password: form.password,
      options: { emailRedirectTo: schoolsUrl('/signin'), data: { full_name: form.name.trim(), first_name: first, last_name: rest.join(' '), app: 'schools' } },
    });
    setBusy(false);
    if (error) {
      if (/already registered/i.test(error.message)) {
        toast.info('You already have an account — just sign in and your invite will be added.');
        return navigate('/signin');
      }
      return toast.error(error);
    }
    if (data.session) navigate('/app');
    else setSentTo(form.email.trim());
  };

  if (sentTo) return <PublicShell><CheckEmail email={sentTo} /></PublicShell>;

  return (
    <PublicShell>
      <form className="sch-card sch-auth" onSubmit={submit}>
        <h1>Accept your invite</h1>
        <p className="sch-muted">{school ? <>You’ve been invited to <strong>{school}</strong>. </> : null}Create your account with the <strong>same email address</strong> the school used to invite you.</p>
        <Field label="Your full name"><input required value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} /></Field>
        <Field label="Email address"><input type="email" required value={form.email} onChange={e => setForm(f => ({ ...f, email: e.target.value }))} autoComplete="email" /></Field>
        <Field label="Choose a password" hint="At least 8 characters."><input type="password" minLength={8} required value={form.password} onChange={e => setForm(f => ({ ...f, password: e.target.value }))} autoComplete="new-password" /></Field>
        <button className="sch-btn sch-btn-primary sch-btn-block sch-btn-lg" disabled={busy}>{busy ? 'Creating account…' : 'Create my account'}</button>
        <p className="sch-muted">Already have a TutorMina account? <Link to="/signin">Sign in</Link> — your invite is added automatically.</p>
      </form>
    </PublicShell>
  );
}
