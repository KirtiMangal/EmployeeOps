import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarDays, Check, CircleAlert, Plus, X } from 'lucide-react';
import { PERMISSIONS } from '@employeeops/shared';
import { ApiClientError, apiFetch } from '../lib/api.js';

interface LeaveType { id: string; code: string; name: string; annual_allowance_days: number }
interface LeaveBalance { leave_type_id: string; code: string; name: string; year: number; annual_allowance_days: number; balance_days: number; pending_days: number; available_after_pending_days: number }
interface LeaveRequest { id: string; employee_id: string; employee_name: string; leave_type_id: string; leave_type: string; start_date: string; end_date: string; days: number; reason: string; status: string; decision_reason: string | null; submitted_at: string; decided_at: string | null }
interface LeaveList { data: LeaveRequest[]; meta: { total: number } }

export function LeaveView({ permissions }: { permissions: Set<string> }) {
  const qc = useQueryClient();
  const canApply = permissions.has(PERMISSIONS.LEAVE_REQUEST_CREATE);
  const canDecide = permissions.has(PERMISSIONS.LEAVE_REQUEST_APPROVE_TEAM) || permissions.has(PERMISSIONS.LEAVE_REQUEST_APPROVE_ALL);
  const canManageTypes = permissions.has(PERMISSIONS.LEAVE_POLICY_MANAGE);
  const [leaveType, setLeaveType] = useState('');
  const [typeCode, setTypeCode] = useState('');
  const [typeName, setTypeName] = useState('');
  const [typeAllowance, setTypeAllowance] = useState('');
  const [balanceYear, setBalanceYear] = useState(new Date().getFullYear());
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const typesQuery = useQuery({ queryKey: ['leave-types'], queryFn: () => apiFetch<LeaveType[]>('/leave/types') });
  const balancesQuery = useQuery({ queryKey: ['leave-balances', balanceYear], enabled: canApply, queryFn: () => apiFetch<LeaveBalance[]>(`/leave/balances?year=${balanceYear}`) });
  const requestsQuery = useQuery({ queryKey: ['leave-requests'], queryFn: () => apiFetch<LeaveList>('/leave/requests?page=1&limit=100') });
  const refresh = async () => { await Promise.all([qc.invalidateQueries({ queryKey: ['leave-requests'] }), qc.invalidateQueries({ queryKey: ['leave-balances'] })]); };
  const applyMutation = useMutation({
    mutationFn: () => apiFetch('/leave/requests', { method: 'POST', body: JSON.stringify({ leave_type_id: leaveType, start_date: startDate, end_date: endDate, reason }) }),
    onSuccess: async () => { setError(''); setReason(''); setStartDate(''); setEndDate(''); await refresh(); },
    onError: (err) => setError(err instanceof ApiClientError ? err.message : 'Could not submit the leave request.'),
  });
  const createTypeMutation = useMutation({
    mutationFn: () => apiFetch('/leave/types', { method: 'POST', body: JSON.stringify({ code: typeCode, name: typeName, annual_allowance_days: Number(typeAllowance) }) }),
    onSuccess: async () => { setTypeCode(''); setTypeName(''); setTypeAllowance(''); setError(''); await qc.invalidateQueries({ queryKey: ['leave-types'] }); },
    onError: (err) => setError(err instanceof ApiClientError ? err.message : 'Could not create this leave type.'),
  });
  const decideMutation = useMutation({
    mutationFn: ({ id, action, decisionReason }: { id: string; action: 'approve' | 'reject'; decisionReason?: string }) => apiFetch(`/leave/requests/${id}/decision`, { method: 'POST', body: JSON.stringify({ action, ...(decisionReason ? { reason: decisionReason } : {}) }) }),
    onSuccess: refresh,
    onError: (err) => setError(err instanceof ApiClientError ? err.message : 'Could not update the request.'),
  });
  const withdrawMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/leave/requests/${id}/withdraw`, { method: 'POST' }),
    onSuccess: refresh,
    onError: (err) => setError(err instanceof ApiClientError ? err.message : 'Could not withdraw the request.'),
  });
  const list = requestsQuery.data?.data ?? [];

  function submit(event: FormEvent) {
    event.preventDefault();
    setError('');
    applyMutation.mutate();
  }

  return <div className="module-page">
    <header className="page-header"><div><p className="eyebrow">PEOPLE OPERATIONS</p><h1 className="page-title">{canDecide ? 'Leave and approvals' : 'Leave requests'}</h1><p className="module-subtitle">Request dates, see balances, and track each decision.</p></div></header>
    {error && <div className="alert-error" role="alert">{error}</div>}
    {canApply && <><div className="balance-year"><label>Balance year<select value={balanceYear} onChange={(event) => setBalanceYear(Number(event.target.value))}>{[new Date().getFullYear(), new Date().getFullYear() + 1].map((year) => <option key={year} value={year}>{year}</option>)}</select></label></div><section className="leave-balance-grid" aria-label={`Leave balances for ${balanceYear}`}>{balancesQuery.isLoading ? <article className="card">Loading balances…</article> : balancesQuery.isError ? <article className="card alert-error">Could not load leave balances.</article> : (balancesQuery.data ?? []).map((balance) => <article className="card leave-balance" key={balance.leave_type_id}><div className="balance-head"><span className="balance-mark"><CalendarDays size={16} /></span><strong>{balance.name}</strong></div><div className="balance-numbers"><strong>{balance.available_after_pending_days}</strong><span>days available</span></div><small>{balance.pending_days} pending · {balance.annual_allowance_days} annual allowance</small></article>)}</section></>}
    {canManageTypes && <section className="card leave-form-card"><div className="leave-section-title"><div><h2>Leave types and annual allowances</h2><p>New types apply to the current organization and its employees.</p></div></div><form className="leave-type-form" onSubmit={(event) => { event.preventDefault(); setError(''); createTypeMutation.mutate(); }}><label>Code<input required minLength={2} maxLength={24} pattern="[A-Za-z0-9_-]+" value={typeCode} onChange={(event) => setTypeCode(event.target.value)} placeholder="annual" /></label><label>Name<input required minLength={2} maxLength={80} value={typeName} onChange={(event) => setTypeName(event.target.value)} placeholder="Annual leave" /></label><label>Days per calendar year<input required type="number" min={0} max={366} value={typeAllowance} onChange={(event) => setTypeAllowance(event.target.value)} /></label><button className="btn btn-primary" type="submit" disabled={createTypeMutation.isPending}>{createTypeMutation.isPending ? 'Saving…' : 'Add leave type'}</button></form></section>}
    {canApply && <section className="card leave-form-card"><div className="leave-section-title"><div><h2>Request time away</h2><p>Select dates and explain your request. The server checks overlaps and balance.</p></div><Plus size={18} /></div><form className="leave-form" onSubmit={submit}>
      <label>Leave type<select required value={leaveType} onChange={(event) => setLeaveType(event.target.value)}><option value="">Choose a type</option>{(typesQuery.data ?? []).map((type) => <option key={type.id} value={type.id}>{type.name}</option>)}</select></label>
      <label>Start date<input required type="date" value={startDate} onChange={(event) => setStartDate(event.target.value)} /></label>
      <label>End date<input required type="date" min={startDate || undefined} value={endDate} onChange={(event) => setEndDate(event.target.value)} /></label>
      <label className="leave-reason-field">Reason<textarea required minLength={3} maxLength={1000} rows={2} value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Add a brief note for your approver" /></label>
      <button className="btn btn-primary leave-submit" type="submit" disabled={applyMutation.isPending || !typesQuery.data?.length}>{applyMutation.isPending ? 'Submitting…' : 'Submit request'}</button>
    </form>{typesQuery.isSuccess && !typesQuery.data.length && <p className="empty-note">No leave types have been configured for this organization yet.</p>}</section>}
    <section className="card leave-list-card"><div className="leave-section-title"><div><h2>{canDecide ? 'Requests in your scope' : 'Your requests'}</h2><p>Requests are listed according to your account permissions.</p></div><span className="request-total">{requestsQuery.data?.meta.total ?? '—'} total</span></div>
      {requestsQuery.isLoading ? <p className="empty-note">Loading leave requests…</p> : requestsQuery.isError ? <div className="empty-note"><CircleAlert size={18} /> Leave requests could not be loaded.</div> : !list.length ? <div className="leave-empty"><CalendarDays size={21} /><strong>No requests yet</strong><span>Submitted requests will appear here.</span></div> : <div className="leave-table-wrap"><table className="leave-table"><thead><tr>{canDecide && <th>Employee</th>}<th>Leave type</th><th>Dates</th><th>Days</th><th>Status</th><th>Submitted</th><th>Details</th>{(canDecide || canApply) && <th>Action</th>}</tr></thead><tbody>{list.map((request) => <tr key={request.id}>{canDecide && <td>{request.employee_name}</td>}<td>{request.leave_type}</td><td>{request.start_date} – {request.end_date}</td><td>{request.days}</td><td><span className={`leave-status status-${request.status}`}>{request.status}</span></td><td>{new Date(request.submitted_at).toLocaleDateString()}</td><td>{request.decision_reason || request.reason}</td><td>{canDecide && request.status === 'pending' ? <span className="leave-actions"><button type="button" className="leave-action approve" aria-label={`Approve ${request.employee_name}'s request`} disabled={decideMutation.isPending} onClick={() => decideMutation.mutate({ id: request.id, action: 'approve' })}><Check size={15} /></button><button type="button" className="leave-action reject" aria-label={`Reject ${request.employee_name}'s request`} disabled={decideMutation.isPending} onClick={() => { const decisionReason = window.prompt('Enter a reason for rejecting this request:')?.trim(); if (decisionReason) decideMutation.mutate({ id: request.id, action: 'reject', decisionReason }); }}><X size={15} /></button></span> : canApply && request.status === 'pending' ? <button type="button" className="btn leave-withdraw" disabled={withdrawMutation.isPending} onClick={() => withdrawMutation.mutate(request.id)}>Withdraw</button> : '—'}</td></tr>)}</tbody></table></div>}
    </section>
  </div>;
}
