import { useState, useEffect } from 'react';
import { useNavigate, Link, Navigate, useSearchParams } from 'react-router-dom';
import { supabase } from '../lib/supabaseClient';
import { Eye, EyeOff } from 'lucide-react';
import { useModal, useToast } from '../contexts/NotificationContext';
import { useAuth } from '../contexts/AuthContext';
import { IDLE_LOGOUT_FLAG } from '../components/shared/InactivityLogout';

function getSafeRedirect(raw: string | null): string {
  if (raw && raw.startsWith('/') && !raw.startsWith('//')) {
    return raw;
  }
  return '/dashboard';
}

export default function Login() {
  const { session } = useAuth();
  const [searchParams] = useSearchParams();
  const redirectTarget = getSafeRedirect(searchParams.get('redirect'));
  const [showPassword, setShowPassword] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  // Set by the inactivity logout so people aren't left wondering why they were signed out.
  const [loggedOutForInactivity] = useState(() => {
    try { return window.sessionStorage.getItem(IDLE_LOGOUT_FLAG) === '1'; } catch { return false; }
  });
  useEffect(() => {
    try { window.sessionStorage.removeItem(IDLE_LOGOUT_FLAG); } catch { /* storage blocked */ }
  }, []);
  const { showModal } = useModal();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);

    const trimmedEmail = email.trim();
    const { error } = await supabase.auth.signInWithPassword({
      email: trimmedEmail,
      password,
    });

    if (error) {
      if (error.message.toLowerCase().includes('email not confirmed')) {
        showModal({
          type: 'warning',
          title: 'Email Not Confirmed',
          message: `Your email address (${trimmedEmail}) hasn't been confirmed yet. Please check your inbox and spam folder, or resend the confirmation link.`,
          buttons: [
            { label: 'Dismiss', variant: 'outline', onClick: 'dismiss' },
            {
              label: 'Resend Confirmation Email',
              variant: 'primary',
              onClick: async () => {
                const { error: resendErr } = await supabase.auth.resend({
                  type: 'signup',
                  email: trimmedEmail,
                  options: { emailRedirectTo: `${window.location.origin}${redirectTarget}` },
                });
                if (resendErr) {
                  showToast('error', resendErr.message);
                } else {
                  showToast('success', `Confirmation link resent to ${trimmedEmail}.`);
                }
              },
            },
          ],
        });
      } else {
        showModal({
          type: 'error',
          title: 'Login Failed',
          message: error.message === 'Invalid login credentials' ? 'The email or password you entered is incorrect. Please try again.' : error.message,
          buttons: [
            { label: 'Try Again', variant: 'outline', onClick: 'dismiss' },
            { label: 'Forgot Password?', variant: 'primary', onClick: () => navigate('/forgot-password') },
          ],
        });
      }
    } else {
      navigate(redirectTarget, { replace: true });
    }
    setLoading(false);
  };

  const handleGoogleLogin = async () => {
    setLoading(true);
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: `${window.location.origin}${redirectTarget}`,
      },
    });
    if (error) {
      showModal({ type: 'error', title: 'Google Login Failed', message: error.message });
      setLoading(false);
    }
  };

  if (session) {
    return <Navigate to={redirectTarget} replace />;
  }

  return (
    <div className="container animate-fade-in" style={{ paddingTop: '3rem', paddingBottom: '3rem', maxWidth: '480px' }}>
      <div className="glass-card">
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', marginBottom: '1.75rem' }}>
          <img src="/logo.png?v=2" alt="TutorMina Logo" style={{ width: '52px', height: '52px', objectFit: 'contain', marginBottom: '0.75rem' }} />
          <h2 style={{ marginBottom: '0.25rem', color: 'var(--color-text-main)' }}>
            Welcome Back to TutorMina
          </h2>
          <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--color-text-muted)' }}>
            Sign in to access your workspace
          </p>
        </div>

        {loggedOutForInactivity && (
          <div role="status" style={{ marginBottom: '1.25rem', padding: '0.75rem 1rem', borderRadius: '10px', background: '#FFF6EE', border: '1px solid #F0B98D', color: '#6B1A00', fontSize: '0.88rem', lineHeight: 1.5 }}>
            You were logged out after an hour of inactivity. Please sign in again to continue.
          </div>
        )}
        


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
            marginBottom: '1.5rem',
          }}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
            <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4"/>
            <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/>
            <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05"/>
            <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/>
          </svg>
          {loading ? 'Connecting...' : 'Continue with Google'}
        </button>

        <div style={{ display: 'flex', alignItems: 'center', marginBottom: '1.5rem', color: '#aaa' }}>
          <div style={{ flex: 1, height: '1px', backgroundColor: '#ddd' }} />
          <span style={{ padding: '0 0.5rem', fontSize: '0.875rem' }}>OR</span>
          <div style={{ flex: 1, height: '1px', backgroundColor: '#ddd' }} />
        </div>

        <form onSubmit={handleLogin} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <div>
            <label htmlFor="email" style={{ display: 'block', marginBottom: '0.5rem', fontWeight: 500 }}>Email Address</label>
            <input
              id="email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              style={{
                width: '100%',
                padding: '0.75rem',
                borderRadius: 'var(--radius-md)',
                border: '1px solid var(--color-gray-warm)',
                fontFamily: 'inherit'
              }}
            />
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
          
          <div style={{ textAlign: 'right' }}>
            <Link to="/forgot-password" style={{ fontSize: '0.875rem', color: 'var(--color-spring-dark)', textDecoration: 'none', fontWeight: 500 }}>
              Forgot Password?
            </Link>
          </div>
          
          <button 
            type="submit" 
            className="btn btn-primary" 
            disabled={loading}
            style={{ width: '100%', marginTop: '1rem' }}
          >
            {loading ? 'Logging in...' : 'Log In'}
          </button>
        </form>

        <p style={{ textAlign: 'center', marginTop: '2rem', color: 'var(--color-text-muted)' }}>
          Don't have an account? <Link to={searchParams.get('redirect') ? `/register?redirect=${encodeURIComponent(redirectTarget)}` : '/register'} style={{ color: 'var(--color-spring-dark)', fontWeight: 600 }}>Register here</Link>
        </p>
      </div>
    </div>
  );
}
