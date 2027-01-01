import { useState } from 'react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Menu, X } from 'lucide-react';
import '../public.css';

const SECTIONS = [
  { id: 'features', label: 'Features' },
  { id: 'roles', label: 'Who it’s for' },
  { id: 'getting-started', label: 'Getting started' },
  { id: 'security', label: 'Security' },
  { id: 'faq', label: 'FAQ' },
];

export function PublicShell({ children, sections = false }: { children: ReactNode; sections?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="sch-public sch-site">
      <header className="lp-header">
        <div className="lp-wrap lp-header-row">
          <Link to="/" className="lp-brand">
            <img src="/schools-logo.png" alt="" />
            <span>
              <strong>TutorMina <em>Schools</em></strong>
              <small>a TutorMina product</small>
            </span>
          </Link>
          {sections && (
            <nav className={`lp-nav ${open ? 'open' : ''}`} aria-label="Page sections">
              {SECTIONS.map(s => <a key={s.id} href={`#${s.id}`} onClick={() => setOpen(false)}>{s.label}</a>)}
            </nav>
          )}
          <div className="lp-header-actions">
            <Link to="/signin" className="lp-btn lp-btn-outline lp-btn-sm">Sign in</Link>
            <Link to="/register" className="lp-btn lp-btn-amber lp-btn-sm lp-hide-xs">Register a school</Link>
            {sections && (
              <button type="button" className="lp-menu" onClick={() => setOpen(v => !v)} aria-label="Menu" aria-expanded={open}>
                {open ? <X size={20} /> : <Menu size={20} />}
              </button>
            )}
          </div>
        </div>
      </header>
      <main>{children}</main>
      <footer className="lp-footer">
        <div className="lp-wrap lp-footer-grid">
          <div>
            <div className="lp-footer-brand"><span className="lp-tile"><img src="/schools-logo.png" alt="" /></span> TutorMina Schools</div>
            <p>School administration, coursework and academic growth for South African primary and high schools.</p>
          </div>
          <div>
            <h4>Get started</h4>
            <Link to="/register">Register your school</Link>
            <Link to="/signin">Admin &amp; staff sign-in</Link>
            <Link to="/signin">Learner &amp; parent sign-in</Link>
          </div>
          <div>
            <h4>TutorMina</h4>
            <a href="https://tutormina.africa">Tutors &amp; coaches at tutormina.africa</a>
          </div>
        </div>
        <div className="lp-wrap lp-footer-base">© {new Date().getFullYear()} TutorMina Schools · a TutorMina product</div>
      </footer>
    </div>
  );
}

/** Two-column frame for sign-in, registration and password pages: guidance on the left, form on the right. */
export function AuthLayout({ title, intro, points, children, wide = false }: {
  title: string; intro: string; points: string[]; children: ReactNode; wide?: boolean;
}) {
  return (
    <PublicShell>
      <div className={`lp-auth ${wide ? 'wide' : ''}`}>
        <aside className="lp-auth-aside">
          <span className="lp-tile lg"><img src="/schools-logo.png" alt="" /></span>
          <h2>{title}</h2>
          <p>{intro}</p>
          <ul>
            {points.map(p => <li key={p}><CheckCircle2 size={18} /> <span>{p}</span></li>)}
          </ul>
        </aside>
        <div className="lp-auth-main">{children}</div>
      </div>
    </PublicShell>
  );
}
