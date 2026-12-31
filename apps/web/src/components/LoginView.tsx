import { useState, type FormEvent } from 'react';
import { ShieldCheck } from 'lucide-react';
import { apiFetch, setTokens, ApiClientError } from '../lib/api.js';

interface LoginViewProps {
  onAuthenticated: () => void;
}

type LoginResponse =
  | { access_token: string; refresh_token: string; expires_in: number }
  | { mfa_required: true; mfa_token: string };

export function LoginView({ onAuthenticated }: LoginViewProps) {
  const [mode, setMode] = useState<'login' | 'bootstrap'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [orgSlug, setOrgSlug] = useState('');
  const [mfaToken, setMfaToken] = useState<string | null>(null);
  const [mfaCode, setMfaCode] = useState('');

  const [orgName, setOrgName] = useState('');
  const [bootSlug, setBootSlug] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');

  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleLogin(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await apiFetch<LoginResponse>(
        '/auth/login',
        {
          method: 'POST',
          body: JSON.stringify({
            email,
            password,
            ...(orgSlug.trim() ? { org_slug: orgSlug.trim() } : {}),
          }),
        },
        false,
      );
      if ('mfa_required' in res && res.mfa_required) {
        setMfaToken(res.mfa_token);
      } else if ('access_token' in res) {
        setTokens(res.access_token, res.refresh_token);
        onAuthenticated();
      }
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Sign-in failed');
    } finally {
      setLoading(false);
    }
  }

  async function handleMfaVerify(e: FormEvent) {
    e.preventDefault();
    if (!mfaToken) return;
    setError(null);
    setLoading(true);
    try {
      const res = await apiFetch<{ access_token: string; refresh_token: string }>(
        '/auth/mfa/verify',
        {
          method: 'POST',
          body: JSON.stringify({ mfa_token: mfaToken, code: mfaCode }),
        },
        false,
      );
      setTokens(res.access_token, res.refresh_token);
      onAuthenticated();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'MFA verification failed');
    } finally {
      setLoading(false);
    }
  }

  async function handleBootstrap(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await apiFetch<{ access_token: string; refresh_token: string }>(
        '/auth/bootstrap',
        {
          method: 'POST',
          body: JSON.stringify({
            org_name: orgName,
            org_slug: bootSlug,
            admin_email: email,
            admin_password: password,
            admin_first_name: firstName,
            admin_last_name: lastName,
          }),
        },
        false,
      );
      setTokens(res.access_token, res.refresh_token);
      onAuthenticated();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Organization creation failed');
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="auth-page">
      <section className="card auth-card" aria-labelledby="auth-heading">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
          <ShieldCheck size={26} color="#1d4ed8" aria-hidden="true" />
          <h1 id="auth-heading" style={{ margin: 0, fontSize: '1.35rem' }}>
            EmployeeOps
          </h1>
        </div>
        <p style={{ marginTop: 0, color: 'var(--text-muted)', fontSize: '0.92rem' }}>
          Multi-tenant HR operations platform
        </p>

        {!mfaToken && (
          <div style={{ display: 'flex', gap: 8, marginBottom: 18 }} role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'login'}
              className={`btn ${mode === 'login' ? 'btn-primary' : ''}`}
              onClick={() => {
                setMode('login');
                setError(null);
              }}
            >
              Sign In
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'bootstrap'}
              className={`btn ${mode === 'bootstrap' ? 'btn-primary' : ''}`}
              onClick={() => {
                setMode('bootstrap');
                setError(null);
              }}
            >
              New Organization
            </button>
          </div>
        )}

        {error && (
          <div className="alert-error" role="alert">
            {error}
          </div>
        )}

        {mfaToken ? (
          <form onSubmit={handleMfaVerify}>
            <div className="field">
              <label htmlFor="mfa-code">Authenticator 6-Digit Code</label>
              <input
                id="mfa-code"
                className="input"
                inputMode="numeric"
                pattern="\d{6}"
                maxLength={6}
                required
                value={mfaCode}
                onChange={(e) => setMfaCode(e.target.value)}
                placeholder="123456"
              />
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="submit" className="btn btn-primary" disabled={loading}>
                {loading ? 'Verifying...' : 'Verify MFA'}
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  setMfaToken(null);
                  setMfaCode('');
                }}
              >
                Back
              </button>
            </div>
          </form>
        ) : mode === 'login' ? (
          <form onSubmit={handleLogin}>
            <div className="field">
              <label htmlFor="login-email">Work Email</label>
              <input
                id="login-email"
                type="email"
                className="input"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="admin@acme.com"
              />
            </div>
            <div className="field">
              <label htmlFor="login-password">Password</label>
              <input
                id="login-password"
                type="password"
                className="input"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="login-slug">Organization Slug (optional)</label>
              <input
                id="login-slug"
                className="input"
                value={orgSlug}
                onChange={(e) => setOrgSlug(e.target.value)}
                placeholder="acme"
              />
            </div>
            <button type="submit" className="btn btn-primary" style={{ width: '100%' }} disabled={loading}>
              {loading ? 'Signing in...' : 'Sign In'}
            </button>
          </form>
        ) : (
          <form onSubmit={handleBootstrap}>
            <div className="grid-2">
              <div className="field">
                <label htmlFor="org-name">Organization Name</label>
                <input
                  id="org-name"
                  className="input"
                  required
                  value={orgName}
                  onChange={(e) => setOrgName(e.target.value)}
                  placeholder="Acme Corp"
                />
              </div>
              <div className="field">
                <label htmlFor="org-slug">Org Slug</label>
                <input
                  id="org-slug"
                  className="input"
                  required
                  pattern="[a-z0-9-]+"
                  value={bootSlug}
                  onChange={(e) => setBootSlug(e.target.value)}
                  placeholder="acme"
                />
              </div>
            </div>
            <div className="grid-2">
              <div className="field">
                <label htmlFor="admin-first">Admin First Name</label>
                <input
                  id="admin-first"
                  className="input"
                  required
                  value={firstName}
                  onChange={(e) => setFirstName(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="admin-last">Admin Last Name</label>
                <input
                  id="admin-last"
                  className="input"
                  required
                  value={lastName}
                  onChange={(e) => setLastName(e.target.value)}
                />
              </div>
            </div>
            <div className="field">
              <label htmlFor="admin-email">Admin Email</label>
              <input
                id="admin-email"
                type="email"
                className="input"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="admin-pass">Password (min 12 chars)</label>
              <input
                id="admin-pass"
                type="password"
                className="input"
                required
                minLength={12}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>
            <button type="submit" className="btn btn-primary" style={{ width: '100%' }} disabled={loading}>
              {loading ? 'Creating...' : 'Create Organization & Sign In'}
            </button>
          </form>
        )}
      </section>
    </main>
  );
}
