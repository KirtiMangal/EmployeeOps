import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { KeyRound, Plus, Search, ShieldCheck, UserRound, UserX } from 'lucide-react';
import { ApiClientError, apiFetch } from '../lib/api.js';

type ManagedRole = 'hr_admin' | 'manager' | 'employee';
interface ManagedUser { id: string; full_name: string; email: string; roles: string[]; employee_id: string | null; linked_employee_name: string | null; status: string; last_login_at: string | null; mfa_enabled: boolean; created_at: string }
interface UsersResponse { data: ManagedUser[]; meta: { page: number; limit: number; total: number } }
interface EmployeeChoice { id: string; employee_code: string; first_name: string; last_name: string; work_email: string }
interface EmployeesResponse { data: EmployeeChoice[] }
const roleLabels: Record<ManagedRole, string> = { hr_admin: 'HR', manager: 'Manager', employee: 'Employee' };
function asManagedRole(value: string): value is ManagedRole { return value === 'hr_admin' || value === 'manager' || value === 'employee'; }

export function UserAccessView({ currentUserId }: { currentUserId: string }) {
  const qc = useQueryClient();
  const [query, setQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<ManagedRole>('employee');
  const [employeeId, setEmployeeId] = useState('');
  const [error, setError] = useState('');
  const params = new URLSearchParams({ page: '1', limit: '100' });
  if (query.trim()) params.set('q', query.trim());
  if (roleFilter) params.set('role', roleFilter);
  if (statusFilter) params.set('status', statusFilter);
  const usersQuery = useQuery({ queryKey: ['admin-users', query, roleFilter, statusFilter], queryFn: () => apiFetch<UsersResponse>(`/admin/users?${params.toString()}`) });
  const employeesQuery = useQuery({ queryKey: ['admin-user-employee-choices'], queryFn: () => apiFetch<EmployeesResponse>('/employees?page=1&limit=100') });
  const refresh = () => qc.invalidateQueries({ queryKey: ['admin-users'] });

  const createMutation = useMutation({
    mutationFn: () => apiFetch('/admin/users', { method: 'POST', body: JSON.stringify({
      full_name: fullName.trim(), email: email.trim(), password, role, employee_id: employeeId || null,
    }) }),
    onSuccess: async () => { setError(''); setFullName(''); setEmail(''); setPassword(''); setRole('employee'); setEmployeeId(''); setShowCreate(false); await refresh(); },
    onError: (reason) => setError(reason instanceof ApiClientError ? reason.message : 'Account creation failed.'),
  });
  const roleMutation = useMutation({
    mutationFn: ({ id, nextRole }: { id: string; nextRole: ManagedRole }) => apiFetch(`/admin/users/${id}`, { method: 'PATCH', body: JSON.stringify({ role: nextRole }) }),
    onSuccess: refresh,
    onError: (reason) => setError(reason instanceof ApiClientError ? reason.message : 'Role update failed.'),
  });
  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: 'active' | 'disabled' }) => apiFetch(`/admin/users/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) }),
    onSuccess: refresh,
    onError: (reason) => setError(reason instanceof ApiClientError ? reason.message : 'Account status update failed.'),
  });
  function submit(event: FormEvent) { event.preventDefault(); setError(''); createMutation.mutate(); }
  const users = usersQuery.data?.data ?? [];
  const employees = employeesQuery.data?.data ?? [];

  return <div className="user-access-page">
    <header className="page-header user-access-header"><div><p className="eyebrow">ORGANIZATION ADMINISTRATION</p><h1 className="page-title">User & Access Management</h1><p className="module-subtitle">Create login accounts, assign roles, and manage account access.</p></div><button className="btn btn-primary" type="button" onClick={() => { setShowCreate((value) => !value); setError(''); }}><Plus size={16} />{showCreate ? 'Close form' : 'Create account'}</button></header>
    {error && <div className="alert-error" role="alert">{error}</div>}
    {showCreate && <section className="card managed-user-form-card"><div className="leave-section-title"><div><h2>Create a login account</h2><p>Passwords are stored as Argon2id hashes. New accounts can sign in immediately.</p></div><KeyRound size={18} /></div><form className="managed-user-form" onSubmit={submit}>
      <label>Full name<input required minLength={2} maxLength={160} autoComplete="name" value={fullName} onChange={(event) => setFullName(event.target.value)} /></label>
      <label>Email<input required type="email" maxLength={320} autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} /></label>
      <label>Initial password<input required type="password" minLength={12} maxLength={128} autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} /><small>At least 12 characters.</small></label>
      <label>Role<select value={role} onChange={(event) => setRole(event.target.value as ManagedRole)}>{Object.entries(roleLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
      <label>Linked employee record <span className="field-optional">Optional</span><select value={employeeId} onChange={(event) => setEmployeeId(event.target.value)}><option value="">No linked employee</option>{employees.map((employee) => <option key={employee.id} value={employee.id}>{employee.first_name} {employee.last_name} · {employee.work_email}</option>)}</select><small>If linked, login email must match the employee work email.</small></label>
      <div className="managed-user-submit"><button className="btn btn-primary" type="submit" disabled={createMutation.isPending}>{createMutation.isPending ? 'Creating…' : 'Create account'}</button></div>
    </form>{employeesQuery.isError && <p className="empty-note">Employee choices could not be loaded. You can create an unlinked account.</p>}</section>}
    <section className="card managed-users-card"><div className="managed-users-toolbar"><div><h2>Organization accounts</h2><p>{usersQuery.data?.meta.total ?? '—'} accounts in this organization</p></div><div className="user-filter-row"><label className="user-search"><Search size={16} /><input aria-label="Search users" placeholder="Search name or email" value={query} onChange={(event) => setQuery(event.target.value)} /></label><select aria-label="Filter by role" value={roleFilter} onChange={(event) => setRoleFilter(event.target.value)}><option value="">All roles</option>{Object.entries(roleLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select><select aria-label="Filter by status" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}><option value="">All statuses</option><option value="active">Active</option><option value="disabled">Disabled</option><option value="locked">Locked</option></select></div></div>
      {usersQuery.isLoading ? <p className="empty-note">Loading accounts…</p> : usersQuery.isError ? <div className="alert-error">User accounts could not be loaded.</div> : users.length === 0 ? <div className="leave-empty"><UserRound size={22} /><strong>No accounts match</strong><span>Adjust the search or create an account.</span></div> : <div className="leave-table-wrap"><table className="leave-table managed-users-table"><thead><tr><th>User</th><th>Role</th><th>Linked employee</th><th>Status</th><th>MFA</th><th>Last sign-in</th><th>Access</th></tr></thead><tbody>{users.map((user) => { const userRole = user.roles.find(asManagedRole); const self = user.id === currentUserId; const protectedAccount = user.roles.includes('org_admin'); return <tr key={user.id}><td><strong>{user.full_name}</strong><small>{user.email}</small></td><td>{userRole ? <select aria-label={`Role for ${user.full_name}`} disabled={self || protectedAccount || roleMutation.isPending} value={userRole} onChange={(event) => roleMutation.mutate({ id: user.id, nextRole: event.target.value as ManagedRole })}>{Object.entries(roleLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select> : <span className="user-role-readonly">{user.roles.map((item) => item.replace('_', ' ')).join(', ') || 'No role'}</span>}</td><td>{user.linked_employee_name || '—'}</td><td><span className={`leave-status ${user.status === 'active' ? 'status-approved' : user.status === 'disabled' ? 'status-rejected' : 'status-pending'}`}>{user.status}</span></td><td>{user.mfa_enabled ? <span className="mfa-enabled"><ShieldCheck size={14} /> On</span> : '—'}</td><td>{user.last_login_at ? new Date(user.last_login_at).toLocaleString() : 'Never'}</td><td><button className={`btn user-status-button ${user.status !== 'active' ? 'btn-primary' : ''}`} type="button" disabled={self || protectedAccount || statusMutation.isPending} title={self ? 'You cannot deactivate your own account' : protectedAccount ? 'Organization Admin access is protected' : undefined} onClick={() => statusMutation.mutate({ id: user.id, status: user.status === 'active' ? 'disabled' : 'active' })}>{user.status === 'active' ? <><UserX size={14} />Deactivate</> : user.status === 'locked' ? 'Unlock' : 'Activate'}</button></td></tr>; })}</tbody></table></div>}
    </section>
  </div>;
}
