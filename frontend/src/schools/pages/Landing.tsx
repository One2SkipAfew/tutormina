import { useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import {
  ArrowRight, Award, BookOpen, Building2, CalendarCheck, CheckCircle2, ChevronDown,
  FileText, FolderOpen, GraduationCap, HeartHandshake, LibraryBig, Lock, MessagesSquare,
  Palette, Presentation, ShieldCheck, Sparkles, Target, TrendingUp, Users,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useSchool } from '../context/SchoolContext';
import { PublicShell } from '../components/PublicShell';

type Tone = 'navy' | 'amber' | 'green';

const FEATURES: { icon: LucideIcon; tone: Tone; title: string; text: string }[] = [
  { icon: ShieldCheck, tone: 'navy', title: 'Verified onboarding', text: 'Register with your DBE EMIS or registration number and certificate, then roll out grade by grade.' },
  { icon: Users, tone: 'amber', title: 'Clear role hierarchy', text: 'Up to 2 Super Admins and 5 Admin logins oversee classes, extra-murals, teachers and coaches.' },
  { icon: Sparkles, tone: 'navy', title: 'Teacher’s Room AI', text: 'Stage PDFs, Word documents, spreadsheets, scans and audio transcripts before anything reaches learners.' },
  { icon: Target, tone: 'amber', title: 'Syllabus landmarks', text: 'Weekly, monthly, term and annual landmarks, with opt-in reminders for classes.' },
  { icon: Award, tone: 'green', title: 'Results & report cards', text: 'Capture marks, release them when ready and give families a clear view of progress.' },
  { icon: LibraryBig, tone: 'navy', title: 'Student library', text: 'Keep one list of learners and place them into classes without retyping their details.' },
  { icon: MessagesSquare, tone: 'amber', title: 'Class messaging', text: 'Teachers, coaches and Class Representatives keep conversations inside the school.' },
  { icon: Palette, tone: 'green', title: 'Your school’s brand', text: 'Your emblem, colours and font carry through the workspace once you register.' },
];

const ROLES: { id: string; label: string; icon: LucideIcon; title: string; text: string; points: string[]; rows: { name: string; note: string; tag: string }[] }[] = [
  {
    id: 'admin', label: 'Administrators', icon: Building2,
    title: 'Run the school from one hub',
    text: 'Principals and admin staff see the whole rollout at a glance and keep access tidy.',
    points: ['Set up grades, classes and extra-murals', 'Record your organogram and assign roles', 'Invite staff and learners with ready-to-share logins', 'Follow syllabus progress and shared resources'],
    rows: [{ name: 'Grade 1A', note: 'Teacher assigned', tag: 'Active' }, { name: 'Grade 1B', note: 'Awaiting a teacher', tag: 'To do' }, { name: 'Soccer', note: 'Coach assigned', tag: 'Active' }],
  },
  {
    id: 'teacher', label: 'Teachers & coaches', icon: Presentation,
    title: 'Prepare once, publish when ready',
    text: 'Your material stays yours until you decide to share it with a class.',
    points: ['Draft and check work in the Teacher’s Room', 'Plan syllabus landmarks and due dates', 'Manage your class list and Class Representative', 'Capture results and release them when you choose'],
    rows: [{ name: 'Number bonds worksheet', note: 'Mathematics', tag: 'Draft' }, { name: 'Reading assessment', note: 'English', tag: 'Shared' }, { name: 'Term 1 project', note: 'Life Skills', tag: 'Shared' }],
  },
  {
    id: 'learner', label: 'Learners', icon: GraduationCap,
    title: 'Know what’s due and how you’re doing',
    text: 'A focused home page with only what your teacher has shared with your class.',
    points: ['Open class resources and past papers', 'See coursework and upcoming landmarks', 'View released results', 'Works on a phone, tablet or computer'],
    rows: [{ name: 'Coursework due', note: 'This week', tag: 'To do' }, { name: 'Class resources', note: 'Notes and past papers', tag: 'Open' }, { name: 'Maths quiz', note: 'Result released', tag: 'Ready' }],
  },
  {
    id: 'parent', label: 'Parents', icon: HeartHandshake,
    title: 'Stay close to your child’s progress',
    text: 'Parents get their own login linked to their learner, with no chasing for updates.',
    points: ['Follow released results', 'See what’s coming up in the syllabus', 'Read resources shared with the class', 'Your view is limited to your own child'],
    rows: [{ name: 'Term results', note: 'Released by the teacher', tag: 'Ready' }, { name: 'Upcoming landmarks', note: 'Next two weeks', tag: 'Open' }, { name: 'Class notes', note: 'Shared resources', tag: 'Open' }],
  },
];

const STEPS = [
  { title: 'Apply online', text: 'School details, address, registration certificate and your primary administrator.' },
  { title: 'Get verified', text: 'Our team reviews the application and emails you the outcome.' },
  { title: 'Set up your school', text: 'Add your emblem and colours, organogram, first grade and extra-murals.' },
  { title: 'Invite your people', text: 'Share logins with staff, learners and parents. Each chooses their own password.' },
];

const PALETTES = [
  { name: 'Forest & gold', primary: '#2f6f4f', secondary: '#d9a441' },
  { name: 'Maroon & sand', primary: '#7a223a', secondary: '#e9b85a' },
  { name: 'Royal & sky', primary: '#2447a6', secondary: '#7cc4f0' },
  { name: 'Charcoal & red', primary: '#2b2f36', secondary: '#f08a80' },
];

const FAQS = [
  { q: 'What do we need to register?', a: 'Your registered school name, EMIS or registration number, contact numbers and email, street address, the registration certificate, and the details and photo of your primary administrator.' },
  { q: 'Can we start with one grade?', a: 'Yes. Add one grade or class first and bring in the rest when your staff are ready.' },
  { q: 'How do learners and parents sign in?', a: 'When a learner is placed in a class, the school receives their login details to share. They choose their own password the first time they sign in.' },
  { q: 'Can administrators see a teacher’s drafts?', a: 'No. The Teacher’s Room is private to teaching staff. Administrators see what has been shared with a class.' },
  { q: 'Will it look like our school?', a: 'Yes. The emblem, official colours and font you give at setup are used across your school’s workspace and welcome messages.' },
];

function SectionHead({ eyebrow, title, text }: { eyebrow: string; title: string; text: string }) {
  return (
    <div className="lp-section-head">
      <span className="lp-eyebrow">{eyebrow}</span>
      <h2>{title}</h2>
      <p>{text}</p>
    </div>
  );
}

function Snapshot() {
  const rows = [
    { icon: CheckCircle2, name: 'Grades 1A & 1B', note: 'Classes, syllabus and resources in place', tag: 'Ready', tone: 'green' },
    { icon: Sparkles, name: 'Teacher’s Room', note: 'Drafts reviewed before publishing', tag: 'Staged', tone: 'amber' },
    { icon: FileText, name: 'Term coursework & results', note: 'Visible to the right learners and parents', tag: 'Published', tone: 'navy' },
  ];
  return (
    <div className="lp-visual">
      <div className="lp-snapshot" aria-label="Example school workspace">
        <div className="lp-snapshot-head">
          <span><TrendingUp size={18} /> School rollout snapshot</span>
          <span className="lp-chip amber">Example</span>
        </div>
        <div className="lp-snapshot-body">
          <div className="lp-snapshot-stats">
            <div><small>Admin hierarchy</small><strong>2 Super · 5 Admins</strong></div>
            <div><small>Learner progress</small><strong className="amber">Term results shared</strong></div>
          </div>
          {rows.map(r => (
            <div key={r.name} className="lp-snapshot-row">
              <span className={`lp-icon sm ${r.tone}`}><r.icon size={17} /></span>
              <span className="lp-grow"><strong>{r.name}</strong><small>{r.note}</small></span>
              <span className={`lp-chip soft ${r.tone}`}>{r.tag}</span>
            </div>
          ))}
        </div>
      </div>
      <div className="lp-float top"><CalendarCheck size={18} /> Landmark reminders on</div>
      <div className="lp-float bottom"><FolderOpen size={18} /> Shared with Grade 1A only</div>
    </div>
  );
}

function RoleExplorer() {
  const [active, setActive] = useState(ROLES[0].id);
  const role = ROLES.find(r => r.id === active) ?? ROLES[0];
  return (
    <>
      <div className="lp-tabs" role="tablist" aria-label="Choose a role">
        {ROLES.map(r => (
          <button key={r.id} type="button" role="tab" aria-selected={r.id === active} className={r.id === active ? 'active' : ''} onClick={() => setActive(r.id)}>
            <r.icon size={18} /> {r.label}
          </button>
        ))}
      </div>
      <div className="lp-role" role="tabpanel">
        <div>
          <h3>{role.title}</h3>
          <p>{role.text}</p>
          <ul className="lp-checks">
            {role.points.map(p => <li key={p}><CheckCircle2 size={18} /> <span>{p}</span></li>)}
          </ul>
          <Link to={role.id === 'admin' ? '/register' : '/signin'} className="lp-btn lp-btn-navy">
            {role.id === 'admin' ? 'Register your school' : 'Sign in'} <ArrowRight size={17} />
          </Link>
        </div>
        <div className="lp-preview" aria-hidden="true">
          <div className="lp-preview-bar"><i /><i /><i /><span>{role.label}</span></div>
          {role.rows.map(row => (
            <div key={row.name} className="lp-preview-row">
              <span className="lp-icon sm"><role.icon size={16} /></span>
              <span className="lp-grow"><strong>{row.name}</strong><small>{row.note}</small></span>
              <span className="lp-chip soft amber">{row.tag}</span>
            </div>
          ))}
          <small className="lp-preview-note">Illustration with sample data</small>
        </div>
      </div>
    </>
  );
}

function BrandDemo() {
  const [palette, setPalette] = useState(PALETTES[0]);
  return (
    <div className="lp-brand-demo">
      <div>
        <span className="lp-eyebrow">Your identity</span>
        <h2>It looks like your school</h2>
        <p>Choose your official colours and add your emblem during setup. Menus, buttons and welcome messages follow. Try a palette:</p>
        <div className="lp-swatches">
          {PALETTES.map(p => (
            <button key={p.name} type="button" className={p.name === palette.name ? 'active' : ''} onClick={() => setPalette(p)} aria-pressed={p.name === palette.name}>
              <i style={{ background: `linear-gradient(135deg, ${p.primary} 50%, ${p.secondary} 50%)` }} /> {p.name}
            </button>
          ))}
        </div>
      </div>
      <div className="lp-mock" aria-hidden="true">
        <div className="lp-mock-side" style={{ background: `color-mix(in srgb, ${palette.primary} 82%, #000)` }}>
          <b>Your School</b>
          <span className="on" style={{ background: palette.secondary }}>Overview</span>
          <span>Classes</span>
          <span>Learning Zone</span>
          <span>Resources</span>
        </div>
        <div className="lp-mock-main">
          <strong>Welcome back</strong>
          <div className="lp-mock-cards">
            <i style={{ borderTopColor: palette.primary }}><small>Learners</small><b>64</b></i>
            <i style={{ borderTopColor: palette.secondary }}><small>Staff</small><b>6</b></i>
          </div>
          <div className="lp-mock-line" />
          <div className="lp-mock-line short" />
          <span className="lp-mock-btn" style={{ background: palette.primary }}>Add Grade or Class</span>
        </div>
      </div>
    </div>
  );
}

export default function Landing() {
  const { session } = useAuth();
  const { school } = useSchool();
  if (session && school) return <Navigate to="/app" replace />;

  return (
    <PublicShell sections>
      <section className="lp-hero">
        <div className="lp-wrap lp-hero-grid">
          <div>
            <div className="lp-kicker">
              <span className="lp-tile"><img src="/schools-logo.png" alt="" /></span>
              <span><small>Primary &amp; High School Edition</small>TutorMina Schools</span>
            </div>
            <h1>School <span className="navy">Administration,</span> Coursework &amp; <span className="amber">Academic Growth</span></h1>
            <p className="lp-lede">
              Roll out TutorMina Schools grade by grade for your Primary (Grades 000–7) or High School (Grades 8–12).
              Manage staff roles, classes and extra-murals while learners and parents get clear access to coursework,
              syllabus landmarks and results.
            </p>
            <div className="lp-actions">
              <Link to="/register" className="lp-btn lp-btn-navy lp-btn-lg"><Building2 size={19} /> Register Your School</Link>
              <Link to="/signin" className="lp-btn lp-btn-tint-navy lp-btn-lg"><ShieldCheck size={19} /> Admin Portal</Link>
              <Link to="/signin" className="lp-btn lp-btn-tint-amber lp-btn-lg"><GraduationCap size={19} /> Student Portal</Link>
            </div>
            <ul className="lp-hero-points">
              <li><CheckCircle2 size={17} /> Verified schools only</li>
              <li><CheckCircle2 size={17} /> Your emblem and colours</li>
              <li><CheckCircle2 size={17} /> Works on any phone</li>
            </ul>
          </div>
          <Snapshot />
        </div>
      </section>

      <section className="lp-strip">
        <div className="lp-wrap lp-strip-grid">
          <div><strong>000–12</strong><span>Grades supported</span></div>
          <div><strong>4</strong><span>Tailored role views</span></div>
          <div><strong>2 + 5</strong><span>Super Admin and Admin logins</span></div>
          <div><strong>1</strong><span>Workspace for the whole school</span></div>
        </div>
      </section>

      <section className="lp-section white" id="features">
        <div className="lp-wrap">
          <SectionHead eyebrow="Features" title="Built for School Leadership & Learners" text="Structured, school-wide governance for administrators, with instant coursework and grade clarity for learners." />
          <div className="lp-cards">
            {FEATURES.map(f => (
              <article key={f.title} className={`lp-card ${f.tone}`}>
                <span className={`lp-icon ${f.tone}`}><f.icon size={22} /></span>
                <h3>{f.title}</h3>
                <p>{f.text}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="lp-section tint" id="roles">
        <div className="lp-wrap">
          <SectionHead eyebrow="Who it’s for" title="Everyone sees what they need" text="Each person gets a view shaped around their role. Pick one to take a look." />
          <RoleExplorer />
        </div>
      </section>

      <section className="lp-section white" id="getting-started">
        <div className="lp-wrap">
          <SectionHead eyebrow="Getting started" title="From application to first class in four steps" text="Short forms with guidance beside them, so you can finish in your own time." />
          <ol className="lp-steps">
            {STEPS.map((s, i) => (
              <li key={s.title}>
                <span>{i + 1}</span>
                <h3>{s.title}</h3>
                <p>{s.text}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="lp-section tint">
        <div className="lp-wrap"><BrandDemo /></div>
      </section>

      <section className="lp-section white" id="security">
        <div className="lp-wrap lp-split">
          <div className="lp-panel">
            <div className="lp-panel-head">
              <span className="lp-icon"><BookOpen size={22} /></span>
              <h3>Student &amp; Parent Portal</h3>
              <span className="lp-chip soft navy">Learners</span>
            </div>
            <p>Clean, immediate access to shared class materials, coursework deadlines, syllabus milestones and released term grades.</p>
            <div className="lp-pills">
              <span><CheckCircle2 size={16} /> Coursework &amp; past papers</span>
              <span><CheckCircle2 size={16} /> Released results &amp; grades</span>
            </div>
            <Link to="/signin" className="lp-btn lp-btn-navy">Sign in to the portal <ArrowRight size={17} /></Link>
          </div>
          <div className="lp-panel dark">
            <div className="lp-panel-head">
              <span className="lp-icon dark"><Lock size={22} /></span>
              <h3>Row-Level Security</h3>
              <span className="lp-chip amber">Built in</span>
            </div>
            <p>Database-level rules keep admin roles, Teacher’s Room drafts, Class Representative chats and learner records with the people entitled to see them.</p>
            <div className="lp-pills">
              <span><Lock size={16} /> Scoped class resources</span>
              <span><MessagesSquare size={16} /> Class Rep messaging</span>
            </div>
            <Link to="/register" className="lp-btn lp-btn-amber">Register your school <ArrowRight size={17} /></Link>
          </div>
        </div>
      </section>

      <section className="lp-section tint" id="faq">
        <div className="lp-wrap lp-faq">
          <SectionHead eyebrow="FAQ" title="Questions schools ask" text="The essentials before you apply." />
          <div>
            {FAQS.map(f => (
              <details key={f.q}>
                <summary>{f.q}<ChevronDown size={19} /></summary>
                <p>{f.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      <section className="lp-section white">
        <div className="lp-wrap">
          <div className="lp-cta">
            <div>
              <h2>Ready to bring your school on board?</h2>
              <p>Apply today and start with a single grade.</p>
            </div>
            <div className="lp-actions">
              <Link to="/register" className="lp-btn lp-btn-amber lp-btn-lg">Register Your School <ArrowRight size={18} /></Link>
              <Link to="/signin" className="lp-btn lp-btn-ghost-light lp-btn-lg">Sign in</Link>
            </div>
          </div>
        </div>
      </section>
    </PublicShell>
  );
}
