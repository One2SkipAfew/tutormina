import { useState, useEffect } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { supabase } from '../lib/supabaseClient';
import { Eye, EyeOff } from 'lucide-react';
import { useModal, useToast } from '../contexts/NotificationContext';
import type { LearnerType } from '../types/lms';
import { PENDING_LEARNER_TYPE_KEY } from '../contexts/AuthContext';
import ConsentFields from '../components/legal/ConsentFields';
import { consentMetadata, EMPTY_CONSENT, isConsentComplete } from '../lib/consent';

type Role = 'customer' | 'tutor' | 'coach';
type UserType = 'learner' | 'professional' | null;

function getSafeRedirect(raw: string | null): string {
  if (raw && raw.startsWith('/') && !raw.startsWith('//')) {
    return raw;
  }
  return '/dashboard';
}

export default function Register() {
  const [searchParams] = useSearchParams();
  const redirectTarget = getSafeRedirect(searchParams.get('redirect'));
  const initialRoleParam = searchParams.get('role');
  const initialUserType: UserType =
    initialRoleParam === 'professional'
      ? 'professional'
      : initialRoleParam === 'student' || initialRoleParam === 'client' || initialRoleParam === 'learner'
        ? 'learner'
        : null;
  const initialRole: Role = initialRoleParam === 'professional' ? 'tutor' : 'customer';
  const initialLearnerType: LearnerType | null =
    initialRoleParam === 'student' || initialRoleParam === 'client' ? initialRoleParam : null;

  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [role, setRole] = useState<Role>(initialRole);
  const [userType, setUserType] = useState<UserType>(initialUserType);
  // For people booking sessions: tutoring -> 'student', coaching -> 'client'.
  const [learnerType, setLearnerType] = useState<LearnerType | null>(initialLearnerType);
  const [consent, setConsent] = useState(EMPTY_CONSENT);
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);
  const [resending, setResending] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const { showModal } = useModal();
  const { showToast } = useToast();
  const navigate = useNavigate();

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setResendCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendCooldown]);

  const handleUserTypeSelect = (type: UserType) => {
    setUserType(type);
    if (type === 'learner') {
      setRole('customer');
    } else {
      setRole('tutor');
      setLearnerType(null);
    }
  };

  const handleProfessionalSubType = (r: 'tutor' | 'coach') => {
    setRole(r);
  };

  const isStudent = userType === 'learner' && learnerType === 'student';

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (userType === 'learner' && !learnerType) return;
    if (!isConsentComplete(consent, isStudent)) return;
    setLoading(true);

    const { data: authData, error: authError } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      options: {
        emailRedirectTo: `${window.location.origin}${redirectTarget}`,
        data: {
          first_name: firstName.trim(),
          last_name: lastName.trim(),
          role: role,
          ...(role === 'customer' ? { learner_type: learnerType ?? 'student' } : {}),
          ...consentMetadata(consent, isStudent),
        }
      }
    });

    if (authError) {
      showModal({ type: 'error', title: 'Registration Failed', message: authError.message, buttons: [{ label: 'Try Again', variant: 'primary', onClick: 'dismiss' }] });
      setLoading(false);
      return;
    }

    // Supabase returns a user with empty identities[] (and sends NO email) when the
    // email is already registered (e.g. via Google OAuth or a previous email signup).
    if (authData.user && Array.isArray(authData.user.identities) && authData.user.identities.length === 0) {
      showModal({
        type: 'info',
        title: 'Account Already Exists',
        message: `An account with ${email.trim()} already exists. Please log in with your password or Continue with Google. If you previously signed up with Google and want to set a password, use Forgot Password.`,
        buttons: [
          { label: 'Forgot Password', variant: 'outline', onClick: () => navigate('/forgot-password') },
          { label: 'Go to Login', variant: 'primary', onClick: () => navigate('/login') },
        ],
      });
      setLoading(false);
      return;
    }

    // Auto-confirmed session (e.g. local dev with enable_confirmations = false):
    // sign-up is complete immediately, so take the user straight to the dashboard.
    if (authData.session) {
      setLoading(false);
      navigate(redirectTarget, { replace: true });
      return;
    }

    if (authData.user) {
      setSuccess(true);
      setResendCooldown(60);
    }

    setLoading(false);
  };

  const handleResendConfirmation = async () => {
    if (resending || resendCooldown > 0 || !email.trim()) return;
    setResending(true);
    const { error } = await supabase.auth.resend({
      type: 'signup',
      email: email.trim(),
      options: {
        emailRedirectTo: `${window.location.origin}${redirectTarget}`,
      },
    });
    if (error) {
      showModal({
        type: 'error',
        title: 'Could Not Resend Email',
        message: error.message,
        buttons: [{ label: 'OK', variant: 'primary', onClick: 'dismiss' }],
      });
    } else {
      showToast('success', `Confirmation link resent to ${email.trim()}.`);
      setResendCooldown(60);
    }
    setResending(false);
  };

  const handleGoogleLogin = async () => {
    setLoading(true);
    // OAuth can't carry signup metadata, so remember the session type and let
    // AuthContext apply it to the new profile once Google redirects back.
    if (userType === 'learner' && learnerType) {
      window.localStorage.setItem(PENDING_LEARNER_TYPE_KEY, learnerType);
    }
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: `${window.location.origin}${redirectTarget}`,
        // Note: Google signups will default to 'customer' role
      },
    });
    if (error) {
      showModal({ type: 'error', title: 'Google Sign Up Failed', message: error.message });
      setLoading(false);
    }
  };

  const cardBase: React.CSSProperties = {
    flex: 1,
    padding: '1.5rem',
    borderRadius: '12px',
    border: '2px solid transparent',
    cursor: 'pointer',
    transition: 'all 0.25s ease',
    textAlign: 'center',
    background: '#fafafa',
    position: 'relative',
    overflow: 'hidden',
  };

  const cardSelected: React.CSSProperties = {
    borderColor: 'var(--color-primary)',
    background: 'var(--color-primary-light)',
    boxShadow: '0 4px 14px rgba(38, 83, 54, 0.14)',
  };

  const cardHover = (e: React.MouseEvent, selected: boolean) => {
    if (!selected) {
      (e.currentTarget as HTMLElement).style.borderColor = 'rgba(38, 83, 54, 0.45)';
      (e.currentTarget as HTMLElement).style.transform = 'translateY(-2px)';
      (e.currentTarget as HTMLElement).style.boxShadow = '0 4px 12px rgba(21, 30, 23, 0.08)';
    }
  };

  const cardLeave = (e: React.MouseEvent, selected: boolean) => {
    if (!selected) {
      (e.currentTarget as HTMLElement).style.borderColor = 'transparent';
      (e.currentTarget as HTMLElement).style.transform = 'translateY(0)';
      (e.currentTarget as HTMLElement).style.boxShadow = 'none';
    }
  };

  const checkMark: React.CSSProperties = {
    position: 'absolute',
    top: '0.75rem',
    right: '0.75rem',
    width: '22px',
    height: '22px',
    borderRadius: '50%',
    background: 'var(--color-spring-dark)',
    color: '#fff',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    fontSize: '0.75rem',
    fontWeight: 700,
  };

  return (
    <div className="container animate-fade-in" style={{ paddingTop: '3rem', paddingBottom: '3rem', maxWidth: '600px' }}>
      <div className="glass-card">
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', marginBottom: '1.75rem' }}>
          <img src="/logo.png?v=2" alt="TutorMina Logo" style={{ width: '52px', height: '52px', objectFit: 'contain', marginBottom: '0.75rem' }} />
          <h2 style={{ marginBottom: '0.25rem', color: 'var(--color-text-main)' }}>
            Join TutorMina
          </h2>
          <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--color-text-muted)' }}>
            Create your free account to get started
          </p>
        </div>
        


        {success ? (
          <div style={{ textAlign: 'center', padding: '2rem 1rem' }}>
            <div style={{ fontSize: '3rem', marginBottom: '1rem' }}>✉️</div>
            <h3 style={{ color: 'var(--color-olive-dark)', marginBottom: '1rem' }}>Check your email</h3>
            <p style={{ color: 'var(--color-text-muted)', marginBottom: '0.75rem' }}>
              We've sent a confirmation link to <strong>{email}</strong>. Please click the link to activate your account.
            </p>
            <p style={{ color: 'var(--color-text-muted)', fontSize: '0.85rem', marginBottom: '1.75rem' }}>
              Don't see it within a minute? Check your spam or junk folder, or resend the link below.
            </p>
            <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'center', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-primary"
                onClick={handleResendConfirmation}
                disabled={resending || resendCooldown > 0}
              >
                {resending
                  ? 'Sending...'
                  : resendCooldown > 0
                    ? `Resend Email (${resendCooldown}s)`
                    : 'Resend Confirmation Email'}
              </button>
              <Link to="/login" className="btn btn-outline">Return to Login</Link>
            </div>
          </div>
        ) : (
          <>
            {userType !== 'professional' ? (
              <>
                <button
                  onClick={handleGoogleLogin}
                  disabled={loading}
                  style={{
                    width: '100%',
                    padding: '0.75rem',
                    backgroundColor: '#ffffff',
                    color: '#757575',
                    border: '1px solid #ddd',
                    borderRadius: 'var(--radius-md)',
                    fontWeight: 500,
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '0.5rem',
                    marginBottom: '0.5rem',
                  }}
                >
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                    <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4"/>
                    <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/>
                    <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05"/>
                    <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/>
                  </svg>
                  {loading ? 'Connecting...' : 'Sign up with Google'}
                </button>
                <p style={{ textAlign: 'center', fontSize: '0.78rem', color: 'var(--color-text-muted)', marginTop: 0, marginBottom: '1.25rem' }}>
                  Google sign-up is for Students &amp; Clients. Tutors &amp; Coaches should register with email below.
                </p>

                <div style={{ display: 'flex', alignItems: 'center', marginBottom: '1.5rem', color: '#aaa' }}>
                  <div style={{ flex: 1, height: '1px', backgroundColor: '#ddd' }} />
                  <span style={{ padding: '0 0.5rem', fontSize: '0.875rem' }}>OR REGISTER WITH EMAIL</span>
                  <div style={{ flex: 1, height: '1px', backgroundColor: '#ddd' }} />
                </div>
              </>
            ) : (
              <p style={{ textAlign: 'center', fontSize: '0.85rem', color: 'var(--color-text-muted)', marginTop: '-1rem', marginBottom: '1.5rem' }}>
                Register with your email address below to apply as a Tutor or Coach.
              </p>
            )}

            <form onSubmit={handleRegister} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          
          <div style={{ display: 'flex', gap: '1rem' }}>
            <div style={{ flex: 1 }}>
              <label htmlFor="firstName" style={{ display: 'block', marginBottom: '0.5rem', fontWeight: 500 }}>First Name</label>
              <input id="firstName" type="text" value={firstName} onChange={(e) => setFirstName(e.target.value)} required
                style={{ width: '100%', padding: '0.75rem', borderRadius: 'var(--radius-md)', border: '1px solid var(--color-gray-warm)', fontFamily: 'inherit' }} />
            </div>
            <div style={{ flex: 1 }}>
              <label htmlFor="lastName" style={{ display: 'block', marginBottom: '0.5rem', fontWeight: 500 }}>Last Name</label>
              <input id="lastName" type="text" value={lastName} onChange={(e) => setLastName(e.target.value)} required
                style={{ width: '100%', padding: '0.75rem', borderRadius: 'var(--radius-md)', border: '1px solid var(--color-gray-warm)', fontFamily: 'inherit' }} />
            </div>
          </div>

          <div>
            <label htmlFor="email" style={{ display: 'block', marginBottom: '0.5rem', fontWeight: 500 }}>Email Address</label>
            <input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required
              style={{ width: '100%', padding: '0.75rem', borderRadius: 'var(--radius-md)', border: '1px solid var(--color-gray-warm)', fontFamily: 'inherit' }} />
          </div>

          <div>
            <label htmlFor="password" style={{ display: 'block', marginBottom: '0.5rem', fontWeight: 500 }}>Password</label>
            <div style={{ position: 'relative' }}>
              <input
                id="password"
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                minLength={6}
                style={{
                  width: '100%',
                  padding: '0.75rem',
                  borderRadius: 'var(--radius-md)',
                  border: '1px solid var(--color-gray-warm)',
                  fontFamily: 'inherit'
                }}
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                style={{ position: 'absolute', right: '0.75rem', top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--color-text-muted)' }}
              >
                {showPassword ? <EyeOff size={20} /> : <Eye size={20} />}
              </button>
            </div>
          </div>

          {/* User Type Selector — Step 1 */}
          <div>
            <label style={{ display: 'block', marginBottom: '0.75rem', fontWeight: 600, fontSize: '0.95rem' }}>I want to join as a:</label>
            <div style={{ display: 'flex', gap: '1rem' }}>
              <div role="button" tabIndex={0} onClick={() => handleUserTypeSelect('learner')} onKeyDown={(e) => e.key === 'Enter' && handleUserTypeSelect('learner')}
                onMouseOver={(e) => cardHover(e, userType === 'learner')} onMouseOut={(e) => cardLeave(e, userType === 'learner')}
                style={{ ...cardBase, ...(userType === 'learner' ? cardSelected : {}) }}>
                {userType === 'learner' && <span style={checkMark}>✓</span>}
                <div style={{ fontSize: '2rem', marginBottom: '0.5rem' }}>🎓</div>
                <div style={{ fontWeight: 700, fontSize: '1.05rem', color: 'var(--color-text-main)', marginBottom: '0.25rem' }}>Book Sessions</div>
                <div style={{ fontSize: '0.8rem', color: 'var(--color-text-muted)', lineHeight: 1.4 }}>
                  Find tutors &amp; coaches, book sessions, and access learning resources
                </div>
              </div>

              <div role="button" tabIndex={0} onClick={() => handleUserTypeSelect('professional')} onKeyDown={(e) => e.key === 'Enter' && handleUserTypeSelect('professional')}
                onMouseOver={(e) => cardHover(e, userType === 'professional')} onMouseOut={(e) => cardLeave(e, userType === 'professional')}
                style={{ ...cardBase, ...(userType === 'professional' ? cardSelected : {}) }}>
                {userType === 'professional' && <span style={checkMark}>✓</span>}
                <div style={{ fontSize: '2rem', marginBottom: '0.5rem' }}>🤝</div>
                <div style={{ fontWeight: 700, fontSize: '1.05rem', color: 'var(--color-text-main)', marginBottom: '0.25rem' }}>Professional</div>
                <div style={{ fontSize: '0.8rem', color: 'var(--color-text-muted)', lineHeight: 1.4 }}>
                  Offer your expertise as a tutor or coach and grow your practice
                </div>
              </div>
            </div>
          </div>

          {/* Session Type — Step 2 for people booking (slide-down) */}
          <div style={{
            maxHeight: userType === 'learner' ? '240px' : '0',
            opacity: userType === 'learner' ? 1 : 0,
            overflow: 'hidden',
            transition: 'max-height 0.35s ease, opacity 0.3s ease',
          }}>
            <label style={{ display: 'block', marginBottom: '0.75rem', fontWeight: 600, fontSize: '0.95rem', color: 'var(--color-olive-dark)' }}>
              What kind of sessions will you be booking?
            </label>
            <div style={{ display: 'flex', gap: '1rem' }}>
              <div role="button" tabIndex={userType === 'learner' ? 0 : -1} onClick={() => setLearnerType('student')}
                onKeyDown={(e) => e.key === 'Enter' && setLearnerType('student')}
                onMouseOver={(e) => cardHover(e, learnerType === 'student')} onMouseOut={(e) => cardLeave(e, learnerType === 'student')}
                data-testid="learner-type-student"
                style={{ ...cardBase, padding: '1.25rem 1rem', ...(learnerType === 'student' ? cardSelected : {}) }}>
                {learnerType === 'student' && <span style={checkMark}>✓</span>}
                <div style={{ fontSize: '1.5rem', marginBottom: '0.35rem' }}>📚</div>
                <div style={{ fontWeight: 700, fontSize: '0.95rem', color: 'var(--color-text-main)', marginBottom: '0.2rem' }}>Tutoring Sessions</div>
                <div style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)', lineHeight: 1.4 }}>You'll join as a <strong>Student</strong></div>
              </div>

              <div role="button" tabIndex={userType === 'learner' ? 0 : -1} onClick={() => setLearnerType('client')}
                onKeyDown={(e) => e.key === 'Enter' && setLearnerType('client')}
                onMouseOver={(e) => cardHover(e, learnerType === 'client')} onMouseOut={(e) => cardLeave(e, learnerType === 'client')}
                data-testid="learner-type-client"
                style={{ ...cardBase, padding: '1.25rem 1rem', ...(learnerType === 'client' ? cardSelected : {}) }}>
                {learnerType === 'client' && <span style={checkMark}>✓</span>}
                <div style={{ fontSize: '1.5rem', marginBottom: '0.35rem' }}>🎯</div>
                <div style={{ fontWeight: 700, fontSize: '0.95rem', color: 'var(--color-text-main)', marginBottom: '0.2rem' }}>Coaching Sessions</div>
                <div style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)', lineHeight: 1.4 }}>You'll join as a <strong>Client</strong></div>
              </div>
            </div>
          </div>

          {/* Professional Sub-Type — Step 2 (slide-down) */}
          <div style={{
            maxHeight: userType === 'professional' ? '200px' : '0',
            opacity: userType === 'professional' ? 1 : 0,
            overflow: 'hidden',
            transition: 'max-height 0.35s ease, opacity 0.3s ease',
          }}>
            <label style={{ display: 'block', marginBottom: '0.75rem', fontWeight: 600, fontSize: '0.95rem', color: 'var(--color-olive-dark)' }}>
              What type of professional are you?
            </label>
            <div style={{ display: 'flex', gap: '1rem' }}>
              <div role="button" tabIndex={userType === 'professional' ? 0 : -1} onClick={() => handleProfessionalSubType('tutor')}
                onKeyDown={(e) => e.key === 'Enter' && handleProfessionalSubType('tutor')}
                onMouseOver={(e) => cardHover(e, role === 'tutor')} onMouseOut={(e) => cardLeave(e, role === 'tutor')}
                style={{ ...cardBase, padding: '1.25rem 1rem', ...(role === 'tutor' ? cardSelected : {}) }}>
                {role === 'tutor' && <span style={checkMark}>✓</span>}
                <div style={{ fontSize: '1.5rem', marginBottom: '0.35rem' }}>📚</div>
                <div style={{ fontWeight: 700, fontSize: '0.95rem', color: 'var(--color-text-main)', marginBottom: '0.2rem' }}>Tutor</div>
                <div style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)', lineHeight: 1.4 }}>Academic support for students of all levels</div>
              </div>

              <div role="button" tabIndex={userType === 'professional' ? 0 : -1} onClick={() => handleProfessionalSubType('coach')}
                onKeyDown={(e) => e.key === 'Enter' && handleProfessionalSubType('coach')}
                onMouseOver={(e) => cardHover(e, role === 'coach')} onMouseOut={(e) => cardLeave(e, role === 'coach')}
                style={{ ...cardBase, padding: '1.25rem 1rem', ...(role === 'coach' ? cardSelected : {}) }}>
                {role === 'coach' && <span style={checkMark}>✓</span>}
                <div style={{ fontSize: '1.5rem', marginBottom: '0.35rem' }}>🎯</div>
                <div style={{ fontWeight: 700, fontSize: '0.95rem', color: 'var(--color-text-main)', marginBottom: '0.2rem' }}>Coach</div>
                <div style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)', lineHeight: 1.4 }}>Career, executive, or behavioural coaching</div>
              </div>
            </div>
          </div>
          
          <ConsentFields value={consent} onChange={setConsent} isStudent={isStudent} />

          <button type="submit" className="btn btn-primary" disabled={loading || !userType || (userType === 'learner' && !learnerType)} style={{ width: '100%', marginTop: '1rem' }}>
            {loading ? 'Creating account...' : 'Create Account'}
          </button>
          </form>
          </>
        )}

        <p style={{ textAlign: 'center', marginTop: '2rem', color: 'var(--color-text-muted)' }}>
          Already have an account? <Link to={searchParams.get('redirect') ? `/login?redirect=${encodeURIComponent(redirectTarget)}` : '/login'} style={{ color: 'var(--color-spring-dark)', fontWeight: 600 }}>Log in here</Link>
        </p>
      </div>
    </div>
  );
}
