import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Search, UserX } from 'lucide-react';
import { EMPLOYEE_STATUSES, PERMISSIONS } from '@employeeops/shared';
import { ApiClientError, apiFetch } from '../lib/api.js';

interface EmployeeRecord {
  id: string;
  employee_code: string;
  first_name: string;
  last_name: string;
  work_email: string;
  employment_type: string;
  status: string;
  join_date: string;
  department_id: string | null;
  manager_id: string | null;
  personal_email?: string | null;
  phone?: string | null;
  date_of_birth?: string | null;
}

interface DepartmentItem {
  id: string;
  name: string;
  code: string;
}

interface TimelineItem {
  id: string;
  action: string;
  actor_type: string;
  created_at: string;
}

export function DirectoryView({ permissions }: { permissions: Set<string> }) {
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [deptFilter, setDeptFilter] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const [code, setCode] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [workEmail, setWorkEmail] = useState('');
  const [joinDate, setJoinDate] = useState(new Date().toISOString().slice(0, 10));
  const [deptId, setDeptId] = useState('');
  const [mgrId, setMgrId] = useState('');

  const canWrite = permissions.has(PERMISSIONS.EMPLOYEE_WRITE);
  const canDeactivate = permissions.has(PERMISSIONS.EMPLOYEE_DEACTIVATE);

  const params = new URLSearchParams({ page: '1', limit: '50' });
  if (search.trim()) params.set('q', search.trim());
  if (statusFilter) params.set('status', statusFilter);
  if (deptFilter) params.set('department', deptFilter);

  const employeesQuery = useQuery({
    queryKey: ['employees', search, statusFilter, deptFilter],
    queryFn: () =>
      apiFetch<{ data: EmployeeRecord[]; meta: { total: number } }>(`/employees?${params.toString()}`),
  });

  const departmentsQuery = useQuery({
    queryKey: ['departments'],
    queryFn: () => apiFetch<{ data: DepartmentItem[] }>('/departments'),
  });

  const selectedEmployeeQuery = useQuery({
    queryKey: ['employee', selectedId],
    enabled: Boolean(selectedId),
    queryFn: () => apiFetch<EmployeeRecord>(`/employees/${selectedId}`),
  });

  const timelineQuery = useQuery({
    queryKey: ['employee-timeline', selectedId],
    enabled: Boolean(selectedId),
    queryFn: () => apiFetch<{ data: TimelineItem[] }>(`/employees/${selectedId}/timeline`),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiFetch<EmployeeRecord>('/employees', {
        method: 'POST',
        body: JSON.stringify({
          employee_code: code,
          first_name: firstName,
          last_name: lastName,
          work_email: workEmail,
          join_date: joinDate,
          status: 'onboarding',
          department_id: deptId || null,
          manager_id: mgrId || null,
        }),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['employees'] });
      qc.invalidateQueries({ queryKey: ['org-chart'] });
      setShowCreate(false);
      setCode('');
      setFirstName('');
      setLastName('');
      setWorkEmail('');
      setFormError(null);
    },
    onError: (err) => {
      setFormError(err instanceof ApiClientError ? err.message : 'Failed to create employee');
    },
  });

  const deactivateMutation = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/employees/${id}/deactivate`, { method: 'POST' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['employees'] });
      qc.invalidateQueries({ queryKey: ['org-chart'] });
      setSelectedId(null);
    },
  });

  function handleCreate(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    createMutation.mutate();
  }

  const deptById = new Map((departmentsQuery.data?.data ?? []).map((d) => [d.id, d.name]));
  const employees = employeesQuery.data?.data ?? [];

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Employee Directory</h1>
          <p style={{ margin: '4px 0 0', color: 'var(--text-muted)', fontSize: '0.9rem' }}>
            {employeesQuery.data?.meta.total ?? 0} visible employees
          </p>
        </div>
        {canWrite && (
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => setShowCreate((v) => !v)}
          >
            <Plus size={16} aria-hidden="true" />
            Add Employee
          </button>
        )}
      </div>

      {showCreate && canWrite && (
        <section className="card" style={{ marginBottom: 20 }} aria-label="Create employee">
          <h2 style={{ marginTop: 0, fontSize: '1.1rem' }}>New Employee</h2>
          {formError && <div className="alert-error" role="alert">{formError}</div>}
          <form onSubmit={handleCreate}>
            <div className="grid-2">
              <div className="field">
                <label htmlFor="emp-code">Employee Code</label>
                <input id="emp-code" className="input" required value={code} onChange={(e) => setCode(e.target.value)} placeholder="E1042" />
              </div>
              <div className="field">
                <label htmlFor="emp-email">Work Email</label>
                <input id="emp-email" type="email" className="input" required value={workEmail} onChange={(e) => setWorkEmail(e.target.value)} placeholder="riya@acme.com" />
              </div>
              <div className="field">
                <label htmlFor="emp-first">First Name</label>
                <input id="emp-first" className="input" required value={firstName} onChange={(e) => setFirstName(e.target.value)} />
              </div>
              <div className="field">
                <label htmlFor="emp-last">Last Name</label>
                <input id="emp-last" className="input" required value={lastName} onChange={(e) => setLastName(e.target.value)} />
              </div>
              <div className="field">
                <label htmlFor="emp-join">Join Date</label>
                <input id="emp-join" type="date" className="input" required value={joinDate} onChange={(e) => setJoinDate(e.target.value)} />
              </div>
              <div className="field">
                <label htmlFor="emp-dept">Department</label>
                <select id="emp-dept" className="select" value={deptId} onChange={(e) => setDeptId(e.target.value)}>
                  <option value="">Unassigned</option>
                  {(departmentsQuery.data?.data ?? []).map((d) => (
                    <option key={d.id} value={d.id}>{d.name}</option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="emp-mgr">Manager</label>
                <select id="emp-mgr" className="select" value={mgrId} onChange={(e) => setMgrId(e.target.value)}>
                  <option value="">No manager</option>
                  {employees.map((e) => (
                    <option key={e.id} value={e.id}>{e.first_name} {e.last_name} ({e.employee_code})</option>
                  ))}
                </select>
              </div>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="submit" className="btn btn-primary" disabled={createMutation.isPending}>
                {createMutation.isPending ? 'Saving...' : 'Create Employee'}
              </button>
              <button type="button" className="btn" onClick={() => setShowCreate(false)}>Cancel</button>
            </div>
          </form>
        </section>
      )}

      <section className="card" style={{ marginBottom: 20 }}>
        <div className="grid-2" style={{ marginBottom: 16 }}>
          <div className="field" style={{ marginBottom: 0 }}>
            <label htmlFor="dir-search">Search</label>
            <div style={{ position: 'relative' }}>
              <Search size={16} aria-hidden="true" style={{ position: 'absolute', left: 10, top: 11, color: 'var(--text-muted)' }} />
              <input
                id="dir-search"
                className="input"
                style={{ paddingLeft: 34 }}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Name, email, or code..."
              />
            </div>
          </div>
          <div className="field" style={{ marginBottom: 0 }}>
            <label htmlFor="dir-status">Status</label>
            <select id="dir-status" className="select" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="">All statuses</option>
              {EMPLOYEE_STATUSES.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </div>
          <div className="field" style={{ marginBottom: 0 }}>
            <label htmlFor="dir-dept">Department</label>
            <select id="dir-dept" className="select" value={deptFilter} onChange={(e) => setDeptFilter(e.target.value)}>
              <option value="">All departments</option>
              {(departmentsQuery.data?.data ?? []).map((d) => (
                <option key={d.id} value={d.id}>{d.name}</option>
              ))}
            </select>
          </div>
        </div>

        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Code</th>
                <th>Name</th>
                <th>Email</th>
                <th>Department</th>
                <th>Join Date</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {employees.map((emp) => (
                <tr key={emp.id}>
                  <td>{emp.employee_code}</td>
                  <td><strong>{emp.first_name} {emp.last_name}</strong></td>
                  <td>{emp.work_email}</td>
                  <td>{emp.department_id ? (deptById.get(emp.department_id) ?? '—') : '—'}</td>
                  <td>{emp.join_date}</td>
                  <td><span className={`badge badge-${emp.status}`}>{emp.status}</span></td>
                  <td>
                    <button type="button" className="btn" onClick={() => setSelectedId(emp.id)}>
                      View
                    </button>
                  </td>
                </tr>
              ))}
              {!employeesQuery.isLoading && employees.length === 0 && (
                <tr>
                  <td colSpan={7} style={{ color: 'var(--text-muted)', textAlign: 'center' }}>
                    No employees matched your filters.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {selectedId && selectedEmployeeQuery.data && (
        <section className="card" aria-label="Employee profile detail">
          <div className="page-header" style={{ marginBottom: 12 }}>
            <h2 style={{ margin: 0, fontSize: '1.15rem' }}>
              {selectedEmployeeQuery.data.first_name} {selectedEmployeeQuery.data.last_name} ({selectedEmployeeQuery.data.employee_code})
            </h2>
            <div style={{ display: 'flex', gap: 8 }}>
              {canDeactivate && (
                <button
                  type="button"
                  className="btn btn-danger"
                  onClick={() => deactivateMutation.mutate(selectedId)}
                  disabled={deactivateMutation.isPending}
                >
                  <UserX size={15} aria-hidden="true" />
                  Deactivate
                </button>
              )}
              <button type="button" className="btn" onClick={() => setSelectedId(null)}>
                Close
              </button>
            </div>
          </div>

          <div className="grid-2" style={{ marginBottom: 16 }}>
            <div><strong>Work Email:</strong> {selectedEmployeeQuery.data.work_email}</div>
            <div><strong>Employment Type:</strong> {selectedEmployeeQuery.data.employment_type}</div>
            <div><strong>Join Date:</strong> {selectedEmployeeQuery.data.join_date}</div>
            <div><strong>Status:</strong> {selectedEmployeeQuery.data.status}</div>
            {selectedEmployeeQuery.data.personal_email !== undefined && (
              <div><strong>Personal Email (HR):</strong> {selectedEmployeeQuery.data.personal_email ?? '—'}</div>
            )}
            {selectedEmployeeQuery.data.phone !== undefined && (
              <div><strong>Phone (HR):</strong> {selectedEmployeeQuery.data.phone ?? '—'}</div>
            )}
            {selectedEmployeeQuery.data.date_of_birth !== undefined && (
              <div><strong>Date of Birth (HR):</strong> {selectedEmployeeQuery.data.date_of_birth ?? '—'}</div>
            )}
          </div>

          <h3 style={{ fontSize: '0.95rem', marginBottom: 8 }}>Lifecycle Timeline</h3>
          <ul style={{ margin: 0, paddingLeft: 18 }}>
            {(timelineQuery.data?.data ?? []).map((ev) => (
              <li key={ev.id} style={{ marginBottom: 4, fontSize: '0.88rem' }}>
                <code>{ev.action}</code> · {new Date(ev.created_at).toLocaleString()} ({ev.actor_type})
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
