import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { PERMISSIONS } from '@employeeops/shared';
import { apiFetch } from '../lib/api.js';

export function OrgStructureView({ permissions }: { permissions: Set<string> }) {
  const qc = useQueryClient();
  const canWrite = permissions.has(PERMISSIONS.ORG_STRUCTURE_WRITE);

  const [deptName, setDeptName] = useState('');
  const [deptCode, setDeptCode] = useState('');
  const [locName, setLocName] = useState('');
  const [locTz, setLocTz] = useState('Asia/Kolkata');

  const depts = useQuery({
    queryKey: ['departments'],
    queryFn: () => apiFetch<{ data: Array<{ id: string; name: string; code: string }> }>('/departments'),
  });

  const teams = useQuery({
    queryKey: ['teams'],
    queryFn: () => apiFetch<{ data: Array<{ id: string; name: string; department_id: string }> }>('/teams'),
  });

  const locations = useQuery({
    queryKey: ['locations'],
    queryFn: () => apiFetch<{ data: Array<{ id: string; name: string; timezone: string }> }>('/locations'),
  });

  const jobTitles = useQuery({
    queryKey: ['job-titles'],
    queryFn: () => apiFetch<{ data: Array<{ id: string; name: string; level: string | null }> }>('/job-titles'),
  });

  const createDept = useMutation({
    mutationFn: () =>
      apiFetch('/departments', {
        method: 'POST',
        body: JSON.stringify({ name: deptName, code: deptCode }),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['departments'] });
      setDeptName('');
      setDeptCode('');
    },
  });

  const createLocation = useMutation({
    mutationFn: () =>
      apiFetch('/locations', {
        method: 'POST',
        body: JSON.stringify({ name: locName, timezone: locTz }),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['locations'] });
      setLocName('');
    },
  });

  function handleAddDept(e: FormEvent) {
    e.preventDefault();
    createDept.mutate();
  }

  function handleAddLocation(e: FormEvent) {
    e.preventDefault();
    createLocation.mutate();
  }

  return (
    <div>
      <div className="page-header">
        <h1 className="page-title">Organization Structure</h1>
      </div>

      <div className="grid-2">
        <section className="card">
          <h2 style={{ marginTop: 0, fontSize: '1.1rem' }}>Departments ({depts.data?.data.length ?? 0})</h2>
          {canWrite && (
            <form onSubmit={handleAddDept} style={{ display: 'flex', gap: 8, marginBottom: 14 }}>
              <input className="input" required placeholder="Name" value={deptName} onChange={(e) => setDeptName(e.target.value)} aria-label="Department name" />
              <input className="input" required placeholder="Code" value={deptCode} onChange={(e) => setDeptCode(e.target.value)} style={{ maxWidth: 100 }} aria-label="Department code" />
              <button type="submit" className="btn btn-primary">Add</button>
            </form>
          )}
          <ul>
            {(depts.data?.data ?? []).map((d) => (
              <li key={d.id}><strong>{d.name}</strong> (<code>{d.code}</code>)</li>
            ))}
          </ul>
        </section>

        <section className="card">
          <h2 style={{ marginTop: 0, fontSize: '1.1rem' }}>Locations ({locations.data?.data.length ?? 0})</h2>
          {canWrite && (
            <form onSubmit={handleAddLocation} style={{ display: 'flex', gap: 8, marginBottom: 14 }}>
              <input className="input" required placeholder="City / Office" value={locName} onChange={(e) => setLocName(e.target.value)} aria-label="Location name" />
              <input className="input" required placeholder="Timezone" value={locTz} onChange={(e) => setLocTz(e.target.value)} style={{ maxWidth: 140 }} aria-label="Location timezone" />
              <button type="submit" className="btn btn-primary">Add</button>
            </form>
          )}
          <ul>
            {(locations.data?.data ?? []).map((l) => (
              <li key={l.id}><strong>{l.name}</strong> ({l.timezone})</li>
            ))}
          </ul>
        </section>

        <section className="card">
          <h2 style={{ marginTop: 0, fontSize: '1.1rem' }}>Teams ({teams.data?.data.length ?? 0})</h2>
          <ul>
            {(teams.data?.data ?? []).map((t) => (
              <li key={t.id}>{t.name}</li>
            ))}
          </ul>
        </section>

        <section className="card">
          <h2 style={{ marginTop: 0, fontSize: '1.1rem' }}>Job Titles ({jobTitles.data?.data.length ?? 0})</h2>
          <ul>
            {(jobTitles.data?.data ?? []).map((j) => (
              <li key={j.id}>{j.name} {j.level ? `(${j.level})` : ''}</li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
