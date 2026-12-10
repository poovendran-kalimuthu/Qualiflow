import { useEffect, useRef, useState } from 'react';
import ikinLogo from '../assets/ikin-navbar-logo.png';
import { handleFormEnterAdvance } from './CustomSelect.jsx';
import { useMagneticButton } from '../utils/animations.js';
import { notifyError, reportAlert } from '../utils/toastBus.js';

const GSI_SCRIPT_SRC = 'https://accounts.google.com/gsi/client';

function GoogleLogo() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
      />
    </svg>
  );
}

function IkinBrandLogo() {
  return (
    <img
      src={ikinLogo}
      alt="ikin"
      className="auth-brand-logo"
      style={{ height: '44px', width: 'auto', display: 'block', objectFit: 'contain' }}
    />
  );
}

export function LoginHeroVideo() {
  return (
    <div
      style={{
        position: 'relative',
        minHeight: '720px',
        background: '#05070e',
        overflow: 'hidden',
      }}
    >
      <video
        autoPlay
        muted
        loop
        playsInline
        preload="metadata"
        poster="/media/ikin-qms-login-promo-poster.jpg"
        aria-label="ikin QMS Product Intro Video"
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          objectFit: 'cover',
          display: 'block',
        }}
      >
        <source src="/media/ikin-qms-login-promo.webm" type="video/webm" />
        <source src="/media/ikin-qms-login-promo.mp4" type="video/mp4" />
      </video>
    </div>
  );
}

export default function LoginScreen({
  authConfig,
  error,
  submitting,
  onGoogleCredential,
  onPasswordSubmit,
}) {
  const tokenClientRef = useRef(null);
  const [gsiReady, setGsiReady] = useState(false);
  const [gsiLoadError, setGsiLoadError] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const magneticSubmit = useMagneticButton();

  useEffect(() => {
    if (!authConfig?.oauthConfigured || !authConfig?.googleClientId) {
      return undefined;
    }

    let cancelled = false;

    function initTokenClient() {
      if (cancelled || !window.google?.accounts?.oauth2) {
        return;
      }
      tokenClientRef.current = window.google.accounts.oauth2.initTokenClient({
        client_id: authConfig.googleClientId,
        scope: 'openid email profile',
        callback: (response) => {
          if (response?.error) {
            reportAlert(
              setGsiLoadError,
              response.error_description || 'Google sign-in was cancelled.',
              'Google Sign-In'
            );
            return;
          }
          if (response?.access_token) {
            onGoogleCredential({ accessToken: response.access_token });
          }
        },
      });
      setGsiReady(true);
    }

    const existing = document.querySelector(`script[src="${GSI_SCRIPT_SRC}"]`);
    if (existing && window.google?.accounts?.oauth2) {
      initTokenClient();
      return () => {
        cancelled = true;
      };
    }

    const script = existing || document.createElement('script');
    if (!existing) {
      script.src = GSI_SCRIPT_SRC;
      script.async = true;
      script.defer = true;
      document.head.appendChild(script);
    }

    const handleLoad = () => initTokenClient();
    const handleError = () => {
      if (!cancelled) {
        reportAlert(
          setGsiLoadError,
          'Unable to load Google OAuth script. Check your network connection.',
          'Google Sign-In'
        );
      }
    };

    script.addEventListener('load', handleLoad);
    script.addEventListener('error', handleError);

    return () => {
      cancelled = true;
      script.removeEventListener('load', handleLoad);
      script.removeEventListener('error', handleError);
    };
  }, [authConfig, onGoogleCredential]);

  function handleGoogleClick() {
    setGsiLoadError('');
    if (!tokenClientRef.current) {
      reportAlert(
        setGsiLoadError,
        'Google sign-in is still initializing. Please try again.',
        'Google Sign-In'
      );
      return;
    }
    tokenClientRef.current.requestAccessToken({ prompt: 'select_account' });
  }

  async function handleFormSubmit(e) {
    e.preventDefault();
    const cleanEmail = String(email || '').trim();
    if (!cleanEmail) {
      notifyError('Enter your email address to log in.', 'Sign-in Required');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      notifyError('Enter a valid email address.', 'Invalid Email');
      return;
    }
    if (!password || password.length < 6) {
      notifyError('Password must be at least 6 characters.', 'Password Required');
      return;
    }
    await onPasswordSubmit({ email: cleanEmail, password });
  }

  const googleButtonDisabled =
    !authConfig?.oauthConfigured || !gsiReady || submitting;

  return (
    <main
      className="auth-screen"
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: 'linear-gradient(155deg, #f8fafc 0%, #eef2ff 55%, #f1f5f9 100%)',
        padding: '24px',
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: '1040px',
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))',
          borderRadius: '24px',
          overflow: 'hidden',
          border: '1px solid #e2e8f0',
          boxShadow: '0 24px 60px rgba(15, 23, 42, 0.12)',
          background: '#ffffff',
        }}
      >
        <LoginHeroVideo />

        <section
          className="auth-form-pane"
          aria-label="Authentication Workspace"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '40px 36px',
            background: '#ffffff',
            minHeight: 'auto',
          }}
        >
          <div
            className="auth-card"
            aria-label="Log in to ikin"
            style={{
              width: '100%',
              maxWidth: '380px',
              background: 'transparent',
              border: 'none',
              boxShadow: 'none',
              padding: 0,
            }}
          >
          <div className="auth-brand">
            <IkinBrandLogo />

          </div>

          <h1 className="auth-title">Welcome back</h1>
          <p className="auth-subtitle">Sign in to access your Quality Control workspace.</p>

        {error && <div className="auth-error" role="alert">{error}</div>}
        {gsiLoadError && <div className="auth-error" role="alert">{gsiLoadError}</div>}

        <div className="auth-oauth">
          <button
            type="button"
            className="btn-google-oauth"
            disabled={googleButtonDisabled}
            onClick={handleGoogleClick}
            title={
              !authConfig?.oauthConfigured
                ? 'Set GOOGLE_CLIENT_ID in .env to enable Google login'
                : undefined
            }
          >
            <GoogleLogo />
            <span>
              {authConfig?.oauthConfigured && !gsiReady
                ? 'Loading Google Sign-In...'
                : 'Log in with Google'}
            </span>
          </button>
        </div>

        <hr className="auth-separator" />

        <form
          className="auth-form"
          noValidate
          data-enter-skip-optional="true"
          onSubmit={handleFormSubmit}
          onKeyDown={(e) => handleFormEnterAdvance(e, { submitOnLast: true })}
        >
          <div className="auth-field">
            <label htmlFor="auth-email">Email</label>
            <input
              id="auth-email"
              type="email"
              autoComplete="email"
              placeholder="name@sectorqube.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </div>

          <div className="auth-field">
            <label htmlFor="auth-password">Password</label>
            <div className="password-wrap">
              <input
                id="auth-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                minLength={6}
              />
              <button
                type="button"
                className="btn-password-toggle"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
              >
                <span className={`qms-morph-icon ${showPassword ? 'is-morphed' : ''}`}>
                  {showPassword ? 'Hide' : 'Show'}
                </span>
              </button>
            </div>
          </div>

          <button
            type="submit"
            className="btn-auth-submit qms-magnetic-btn"
            disabled={submitting}
            {...magneticSubmit}
          >
            {submitting ? 'Please wait...' : 'Log in'}
          </button>
        </form>
        </div>
      </section>
      </div>
    </main>
  );
}
