import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ShieldAlert, ShieldCheck } from 'lucide-react';
import { apiFetch } from '../lib/api.js';

interface AuditRow {
  id: string;
  seq: number;
  actor_type: string;
  action: string;
  entity_type: string;
  entity_id: string;
  hash: string;
  created_at: string;
}

interface VerifyResult {
  valid: boolean;
  checked_count: number;
  last_seq: number;
  last_hash: string;
  broken_at_seq?: number;
  reason?: string;
}

export function AuditLogsView() {
  const [verification, setVerification] = useState<VerifyResult | null>(null);
  const [verifying, setVerifying] = useState(false);

  const logsQuery = useQuery({
    queryKey: ['audit-logs'],
    queryFn: () => apiFetch<{ data: AuditRow[] }>('/audit-logs?page=1&limit=50'),
  });

  async function handleVerify() {
    setVerifying(true);
    try {
      const res = await apiFetch<VerifyResult>('/audit-logs/verify');
      setVerification(res);
    } finally {
      setVerifying(false);
    }
  }

  return (
    <div>
      <div className="page-header">
        <h1 className="page-title">Audit Log</h1>
        <button type="button" className="btn btn-primary" onClick={handleVerify} disabled={verifying}>
          <ShieldCheck size={16} aria-hidden="true" />
          {verifying ? 'Verifying Chain...' : 'Verify Hash Chain'}
        </button>
      </div>

      {verification && (
        <div className={verification.valid ? 'alert-success' : 'alert-error'} role="status">
          {verification.valid ? (
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
              <ShieldCheck size={18} aria-hidden="true" />
              Hash chain valid across {verification.checked_count} records (latest seq #{verification.last_seq}).
            </span>
          ) : (
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
              <ShieldAlert size={18} aria-hidden="true" />
              Tampering detected at seq #{verification.broken_at_seq}: {verification.reason}
            </span>
          )}
        </div>
      )}

      <section className="card">
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Seq</th>
                <th>Timestamp</th>
                <th>Actor</th>
                <th>Action</th>
                <th>Entity</th>
                <th>Hash (prefix)</th>
              </tr>
            </thead>
            <tbody>
              {(logsQuery.data?.data ?? []).map((row) => (
                <tr key={row.id}>
                  <td>#{row.seq}</td>
                  <td>{new Date(row.created_at).toLocaleString()}</td>
                  <td>{row.actor_type}</td>
                  <td><code>{row.action}</code></td>
                  <td>{row.entity_type}:{row.entity_id.slice(0, 8)}</td>
                  <td><code>{row.hash.slice(0, 14)}…</code></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
