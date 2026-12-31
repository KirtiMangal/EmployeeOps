import { useState, type FormEvent } from 'react';
import { ApiClientError, apiFetch } from '../lib/api.js';

interface SecurityViewProps {
  email: string;
  mfaEnabled: boolean;
  roles: string[];
  permissions: string[];
  onRefreshMe: () => void;
}

export function SecurityView({ email, mfaEnabled, roles, permissions, onRefreshMe }: SecurityViewProps) {
  const [setupData, setSetupData] = useState<{ secret: string; otpauth_uri: string } | null>(null);
  const [code, setCode] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  async function startSetup() {
    setErr(null);
    setMsg(null);
    try {
      const res = await apiFetch<{ secret: string; otpauth_uri: string }>('/auth/mfa/setup', { method: 'POST' });
      setSetupData(res);
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : 'Failed to start MFA setup');
    }
  }

  async function confirmMfa(e: FormEvent) {
    e.preventDefault();
    setErr(null);
    try {
      await apiFetch('/auth/mfa/enable', {
        method: 'POST',
        body: JSON.stringify({ code }),
      });
      setSetupData(null);
      setCode('');
      setMsg('TOTP MFA enabled successfully.');
      onRefreshMe();
    } catch (e2) {
      setErr(e2 instanceof ApiClientError ? e2.message : 'Invalid TOTP code');
    }
  }

  return (
    <div>
      <div className="page-header">
        <h1 className="page-title">Security & Access</h1>
      </div>

      <div className="grid-2">
        <section className="card">
          <h2 style={{ marginTop: 0, fontSize: '1.1rem' }}>Account & TOTP MFA</h2>
          <p><strong>Email:</strong> {email}</p>
          <p>
            <strong>MFA Status:</strong>{' '}
            <span className={`badge ${mfaEnabled ? 'badge-active' : ''}`}>
              {mfaEnabled ? 'Enabled' : 'Disabled'}
            </span>
          </p>

          {msg && <div className="alert-success">{msg}</div>}
          {err && <div className="alert-error">{err}</div>}

          {!mfaEnabled && !setupData && (
            <button type="button" className="btn btn-primary" onClick={startSetup}>
              Configure TOTP MFA
            </button>
          )}

          {setupData && (
            <form onSubmit={confirmMfa}>
              <p style={{ fontSize: '0.88rem' }}>
                Add this secret to your authenticator app: <code>{setupData.secret}</code>
              </p>
              <div className="field">
                <label htmlFor="enable-mfa-code">6-digit confirmation code</label>
                <input
                  id="enable-mfa-code"
                  className="input"
                  pattern="\d{6}"
                  maxLength={6}
                  required
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                />
              </div>
              <button type="submit" className="btn btn-primary">Verify & Enable MFA</button>
            </form>
          )}
        </section>

        <section className="card">
          <h2 style={{ marginTop: 0, fontSize: '1.1rem' }}>Assigned Roles & Permissions</h2>
          <p><strong>Roles:</strong> {roles.join(', ')}</p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {permissions.map((p) => (
              <span key={p} className="badge"><code>{p}</code></span>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
