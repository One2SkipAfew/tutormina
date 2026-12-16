import { Link, Navigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { GraduationCap, Briefcase, Video, FolderOpen, Sparkles, Headphones, Search, CheckCircle2, ArrowRight } from 'lucide-react';

export default function Home() {
  const { session } = useAuth();

  if (session) {
    return <Navigate to="/dashboard" replace />;
  }

  return (
    <div className="animate-fade-in">
      {/* Section 1: Centered Hero */}
      <section
        className="section hero-section"
        style={{
          paddingTop: '4.5rem',
          paddingBottom: '4.5rem',
          borderBottom: '1px solid var(--color-outline-variant)',
        }}
      >
        <div className="container" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center' }}>
          <div className="hero-logo-frame">
            <img src="/logo.png?v=2" alt="TutorMina Logo" />
          </div>

          <h1 className="hero-title">
            Master Your Goals with{' '}
            <span style={{ color: 'var(--color-primary)' }}>Expert Tutors</span> &amp;{' '}
            <span style={{ color: 'var(--color-secondary)' }}>Coaches</span>
          </h1>

          <p className="hero-subtitle">
            TutorMina brings 1-on-1 live sessions, shared Resources, syllabus milestones, and AI-powered OCR, Speech-to-Text, and summaries into one calm workspace.
          </p>

          <div className="hero-cta-row">
            <Link to="/directory" className="btn btn-primary" style={{ padding: '0.85rem 1.75rem', fontSize: '0.95rem' }}>
              <Search size={18} /> Find an Expert
            </Link>
            <Link to="/register?role=learner" className="btn btn-primary-soft" style={{ padding: '0.85rem 1.5rem', fontSize: '0.95rem' }}>
              <GraduationCap size={18} /> Register as Student / Client
            </Link>
            <Link to="/register?role=professional" className="btn btn-secondary-soft" style={{ padding: '0.85rem 1.5rem', fontSize: '0.95rem' }}>
              <Briefcase size={18} /> Join as Coach or Tutor
            </Link>
          </div>
        </div>
      </section>

      {/* Section 2: Our Offerings */}
      <section id="offerings" className="section section-alt" style={{ borderBottom: '1px solid var(--color-outline-variant)' }}>
        <div className="container">
          <div style={{ textAlign: 'center', maxWidth: '640px', margin: '0 auto 3rem' }}>
            <h2 style={{ fontSize: '2.15rem', color: 'var(--color-text-main)', marginBottom: '0.5rem' }}>
              Tailored Support for Every Stage
            </h2>
            <p style={{ color: 'var(--color-text-muted)', fontSize: '1.05rem', margin: 0 }}>
              Whether you enter as a Student in the Student Zone or register as a coaching Client.
            </p>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '2rem', alignItems: 'stretch' }}>
            {/* Expert Tutoring */}
            <article
              className="glass-card"
              style={{
                borderTop: '4px solid var(--brand-green)',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                gap: '1.5rem',
              }}
            >
              <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
                <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '1rem', flexWrap: 'wrap' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.9rem' }}>
                    <div style={{ width: '48px', height: '48px', borderRadius: '12px', background: 'var(--color-primary-light)', color: 'var(--color-on-primary-container)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                      <GraduationCap size={24} />
                    </div>
                    <div>
                      <h3 style={{ fontSize: '1.35rem', margin: 0 }}>Expert Tutoring</h3>
                      <p style={{ fontSize: '0.82rem', color: 'var(--color-text-muted)', margin: 0 }}>Academic mastery · Grades 0–12 &amp; Varsity</p>
                    </div>
                  </div>
                  <span style={{ borderRadius: '9999px', background: 'var(--color-primary-light)', color: 'var(--color-on-primary-container)', padding: '0.25rem 0.75rem', fontSize: '0.78rem', fontWeight: 600 }}>
                    Student Zone
                  </span>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '0.85rem', paddingTop: '1rem', borderTop: '1px solid var(--color-outline-variant)' }}>
                  {[
                    { title: 'Super Revision', body: 'High-impact summaries & past paper walk-throughs.' },
                    { title: 'All Graders', body: 'Tailored support from Grade 0 through Varsity.' },
                    { title: 'Diverse Needs', body: 'Specialised care for ADHD & varied learning styles.' },
                    { title: 'Total Confidence', body: 'Equipping students with skills to smash their goals.' },
                  ].map((item) => (
                    <div key={item.title} style={{ background: 'var(--color-background)', borderRadius: '10px', padding: '0.9rem' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', color: 'var(--color-primary)', fontWeight: 600, fontSize: '0.92rem', marginBottom: '0.25rem' }}>
                        <CheckCircle2 size={16} />
                        <span style={{ color: 'var(--color-text-main)' }}>{item.title}</span>
                      </div>
                      <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--color-text-muted)', lineHeight: 1.45 }}>{item.body}</p>
                    </div>
                  ))}
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.75rem', paddingTop: '1rem', borderTop: '1px solid var(--color-outline-variant)' }}>
                <span style={{ fontSize: '0.82rem', color: 'var(--color-text-muted)' }}>
                  Virtual &amp; In-Person · <strong style={{ color: 'var(--color-primary)' }}>Vetted Tutors</strong>
                </span>
                <Link to="/directory?type=tutor" className="btn btn-primary" style={{ padding: '0.6rem 1.25rem', fontSize: '0.88rem' }}>
                  Browse Tutors <ArrowRight size={16} />
                </Link>
              </div>
            </article>

            {/* Professional Coaching */}
            <article
              className="glass-card"
              style={{
                borderTop: '4px solid var(--brand-orange)',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                gap: '1.5rem',
              }}
            >
              <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
                <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '1rem', flexWrap: 'wrap' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.9rem' }}>
                    <div style={{ width: '48px', height: '48px', borderRadius: '12px', background: 'var(--color-secondary-light)', color: 'var(--color-on-secondary-container)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                      <Briefcase size={24} />
                    </div>
                    <div>
                      <h3 style={{ fontSize: '1.35rem', margin: 0 }}>Professional Coaching</h3>
                      <p style={{ fontSize: '0.82rem', color: 'var(--color-text-muted)', margin: 0 }}>Career growth &amp; executive leadership</p>
                    </div>
                  </div>
                  <span style={{ borderRadius: '9999px', background: 'var(--color-secondary-light)', color: 'var(--color-on-secondary-container)', padding: '0.25rem 0.75rem', fontSize: '0.78rem', fontWeight: 600 }}>
                    Client Experience
                  </span>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem', paddingTop: '1rem', borderTop: '1px solid var(--color-outline-variant)' }}>
                  <div style={{ background: 'var(--color-background)', borderRadius: '10px', padding: '1rem', display: 'flex', gap: '0.65rem', alignItems: 'flex-start' }}>
                    <CheckCircle2 size={18} style={{ color: 'var(--color-secondary)', flexShrink: 0, marginTop: '2px' }} />
                    <div>
                      <div style={{ fontWeight: 600, fontSize: '0.95rem', marginBottom: '0.2rem' }}>Behavioural Coaches</div>
                      <p style={{ margin: 0, fontSize: '0.86rem', color: 'var(--color-text-muted)', lineHeight: 1.5 }}>
                        Holistic life coaches dedicated to personal growth, career clarity, and unlocking your core strengths.
                      </p>
                    </div>
                  </div>

                  <div style={{ background: 'var(--color-background)', borderRadius: '10px', padding: '1rem', display: 'flex', gap: '0.65rem', alignItems: 'flex-start' }}>
                    <CheckCircle2 size={18} style={{ color: 'var(--color-secondary)', flexShrink: 0, marginTop: '2px' }} />
                    <div>
                      <div style={{ fontWeight: 600, fontSize: '0.95rem', marginBottom: '0.2rem' }}>Executive Coaches</div>
                      <p style={{ margin: 0, fontSize: '0.86rem', color: 'var(--color-text-muted)', lineHeight: 1.5 }}>
                        Former executives coaching clients on leadership transitions and MBB management consulting interviews.
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.75rem', paddingTop: '1rem', borderTop: '1px solid var(--color-outline-variant)' }}>
                <span style={{ fontSize: '0.82rem', color: 'var(--color-text-muted)' }}>
                  ICF / COMENSA Certified · <strong style={{ color: 'var(--color-secondary)' }}>1-on-1</strong>
                </span>
                <Link to="/directory?type=coach" className="btn btn-secondary" style={{ padding: '0.6rem 1.25rem', fontSize: '0.88rem' }}>
                  Browse Coaches <ArrowRight size={16} />
                </Link>
              </div>
            </article>
          </div>
        </div>
      </section>

      {/* Section 3: More Than a Directory */}
      <section id="platform" className="section" style={{ borderBottom: '1px solid var(--color-outline-variant)' }}>
        <div className="container">
          <div style={{ maxWidth: '640px', marginBottom: '2.5rem' }}>
            <h2 style={{ fontSize: '2.15rem', color: 'var(--color-text-main)', marginBottom: '0.4rem' }}>
              More Than a Directory
            </h2>
            <p style={{ fontSize: '1.05rem', color: 'var(--color-text-muted)', margin: 0 }}>
              Built around every session you have — before, during, and after.
            </p>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))', gap: '1.5rem' }}>
            {[
              {
                icon: <Video size={22} />,
                title: 'Private 1-on-1 Sessions',
                body: 'Book and host secure video sessions directly on TutorMina — no extra apps or setup needed.',
                tone: 'primary' as const,
              },
              {
                icon: <FolderOpen size={22} />,
                title: 'Resources Library',
                body: 'Your tutor or coach shares past papers, worksheets, and recordings straight to your Resources folder.',
                tone: 'secondary' as const,
              },
              {
                icon: <Sparkles size={22} />,
                title: 'AI Summaries, OCR & SST',
                body: 'Scan handwritten notes with OCR, transcribe audio via SST, and generate instant topic insights.',
                tone: 'primary' as const,
              },
              {
                icon: <Headphones size={22} />,
                title: 'Chommie, Your AI Buddy',
                body: 'Chommie tracks your Learning Zone milestones and turns every session into actionable study notes.',
                tone: 'secondary' as const,
              },
            ].map((tile) => {
              const isPrimary = tile.tone === 'primary';
              return (
                <article
                  key={tile.title}
                  className="glass-card"
                  style={{
                    padding: '1.5rem',
                    borderTop: `4px solid ${isPrimary ? 'var(--brand-green)' : 'var(--brand-orange)'}`,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '0.65rem',
                  }}
                >
                  <div style={{
                    width: '44px',
                    height: '44px',
                    borderRadius: '10px',
                    background: isPrimary ? 'var(--color-primary-light)' : 'var(--color-secondary-light)',
                    color: isPrimary ? 'var(--color-on-primary-container)' : 'var(--color-on-secondary-container)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}>
                    {tile.icon}
                  </div>
                  <h3 style={{ fontSize: '1.1rem', margin: 0, color: isPrimary ? 'var(--color-primary)' : 'var(--color-secondary)' }}>
                    {tile.title}
                  </h3>
                  <p style={{ color: 'var(--color-text-muted)', fontSize: '0.9rem', margin: 0, lineHeight: 1.55 }}>
                    {tile.body}
                  </p>
                </article>
              );
            })}
          </div>
        </div>
      </section>

      {/* Section 4: Dark Forest Conversion Band */}
      <section className="section" style={{ background: 'var(--brand-pine)', color: 'var(--on-sidebar)' }}>
        <div className="container">
          <div style={{ textAlign: 'center', maxWidth: '640px', margin: '0 auto 2.75rem' }}>
            <h2 style={{ fontSize: '2.15rem', color: 'var(--on-sidebar)', marginBottom: '0.5rem' }}>
              Your Journey Starts Here
            </h2>
            <p style={{ color: 'var(--on-sidebar-muted)', fontSize: '1.05rem', margin: 0 }}>
              Whether you're here to learn, grow your career, or teach — it's completely free to join.
            </p>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '2rem', maxWidth: '960px', margin: '0 auto' }}>
            {/* Card: Students & Clients */}
            <article className="glass-card" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: '1.5rem' }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                  <GraduationCap size={26} style={{ color: 'var(--color-primary)' }} />
                  <h3 style={{ fontSize: '1.4rem', color: 'var(--color-primary)', margin: 0 }}>
                    Students &amp; Clients
                  </h3>
                </div>
                <p style={{ color: 'var(--color-text-muted)', fontSize: '0.98rem', lineHeight: 1.6, margin: 0 }}>
                  Prepare for exams in the Student Zone or work 1-on-1 with an executive coach as a Client. Book sessions, plan your year, and unlock AI insights.
                </p>
              </div>
              <Link to="/register?role=learner" className="btn btn-primary" style={{ alignSelf: 'flex-start', padding: '0.8rem 1.75rem', fontSize: '0.95rem' }}>
                Start Learning Today →
              </Link>
            </article>

            {/* Card: Coaches & Tutors */}
            <article className="glass-card" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: '1.5rem' }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                  <Briefcase size={26} style={{ color: 'var(--color-secondary)' }} />
                  <h3 style={{ fontSize: '1.4rem', color: 'var(--color-secondary)', margin: 0 }}>
                    Coaches &amp; Tutors
                  </h3>
                </div>
                <p style={{ color: 'var(--color-text-muted)', fontSize: '0.98rem', lineHeight: 1.6, margin: 0 }}>
                  Share your expertise, manage bookings, distribute resources, and grow your tutoring or coaching practice with built-in AI tools.
                </p>
              </div>
              <Link to="/register?role=professional" className="btn btn-secondary" style={{ alignSelf: 'flex-start', padding: '0.8rem 1.75rem', fontSize: '0.95rem' }}>
                Join as a Coach or Tutor →
              </Link>
            </article>
          </div>
        </div>
      </section>
    </div>
  );
}
