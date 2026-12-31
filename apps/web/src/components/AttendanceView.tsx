import { useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Activity, Clock3, LogIn, LogOut, ShieldAlert } from 'lucide-react';
import { PERMISSIONS } from '@employeeops/shared';
import { ApiClientError, apiFetch } from '../lib/api.js';

interface AttendanceDay { id: string; employee_id: string; employee_name?: string; work_date: string; check_in_at: string | null; check_out_at: string | null; worked_minutes: number | null; status: string }
interface TodayAttendance { work_date: string; attendance: AttendanceDay | null }

export function AttendanceView({ permissions }: { permissions: Set<string> }) {
  const qc = useQueryClient();
  const canPunch = permissions.has(PERMISSIONS.ATTENDANCE_CHECKIN);
  const canReadSelf = permissions.has(PERMISSIONS.ATTENDANCE_READ_SELF);
  const canReadTeam = permissions.has(PERMISSIONS.ATTENDANCE_READ_TEAM) || permissions.has(PERMISSIONS.ATTENDANCE_READ_ALL);
  const dates = useMemo(() => {
    const now = new Date();
    const first = new Date(now.getFullYear(), now.getMonth(), 1);
    const format = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    return { from: format(first), to: format(now) };
  }, []);
  const todayQuery = useQuery({ queryKey: ['attendance-today'], enabled: canReadSelf, queryFn: () => apiFetch<TodayAttendance>('/attendance/today') });
  const listQuery = useQuery({ queryKey: ['attendance-month', dates.from, dates.to], enabled: canReadTeam, queryFn: () => apiFetch<{ data: AttendanceDay[] }>(`/attendance?from=${dates.from}&to=${dates.to}`) });
  const refresh = async () => { await Promise.all([qc.invalidateQueries({ queryKey: ['attendance-today'] }), qc.invalidateQueries({ queryKey: ['attendance-month'] })]); };
  const punchMutation = useMutation({
    mutationFn: (action: 'check-in' | 'check-out') => apiFetch(`/attendance/${action}`, { method: 'POST' }),
    onSuccess: refresh,
  });
  const error = punchMutation.error instanceof ApiClientError ? punchMutation.error.message : punchMutation.error ? 'Attendance could not be updated.' : '';
  const attendance = todayQuery.data?.attendance;
  const hours = attendance?.worked_minutes == null ? null : `${Math.floor(attendance.worked_minutes / 60)}h ${attendance.worked_minutes % 60}m`;
  const monthRows = listQuery.data?.data ?? [];

  return <div className="module-page">
    <header className="page-header"><div><p className="eyebrow">DAILY OPERATIONS</p><h1 className="page-title">Attendance</h1><p className="module-subtitle">Record today’s punches and review attendance recorded in your scope.</p></div></header>
    {error && <div className="alert-error" role="alert">{error}</div>}
    {canPunch && <section className="attendance-today-grid">
      <article className="card attendance-status-card"><div className="attendance-status-header"><span className="attendance-icon"><Activity size={18} /></span><div><span className="attendance-label">TODAY</span><strong>{todayQuery.data?.work_date ?? 'Loading date…'}</strong></div></div>
        {todayQuery.isError ? <div className="attendance-message"><ShieldAlert size={16} /> Today’s attendance could not be loaded.</div> : todayQuery.isLoading ? <p className="attendance-message">Loading today’s record…</p> : !attendance ? <p className="attendance-message">No check-in recorded yet today.</p> : <div className="punch-summary"><span><small>Check-in</small><strong>{attendance.check_in_at ? new Date(attendance.check_in_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'Not recorded'}</strong></span><span><small>Check-out</small><strong>{attendance.check_out_at ? new Date(attendance.check_out_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'Not recorded'}</strong></span><span><small>Work time</small><strong>{hours ?? 'In progress'}</strong></span></div>}
        <div className="punch-actions">{!attendance?.check_in_at ? <button className="btn btn-primary" disabled={punchMutation.isPending || todayQuery.isLoading || todayQuery.isError} onClick={() => punchMutation.mutate('check-in')}><LogIn size={16} />{punchMutation.isPending ? 'Saving…' : 'Check in'}</button> : !attendance.check_out_at ? <button className="btn btn-primary" disabled={punchMutation.isPending} onClick={() => punchMutation.mutate('check-out')}><LogOut size={16} />{punchMutation.isPending ? 'Saving…' : 'Check out'}</button> : <span className="punch-complete"><Clock3 size={16} />Day closed</span>}</div>
      </article>
      <article className="card attendance-note-card"><span className="attendance-icon"><Clock3 size={18} /></span><h2>Recorded punches only</h2><p>Work time appears after a valid check-out. A missing punch stays unrecorded until an authorized correction workflow is available.</p><span className="attendance-note-tag">Times are stored as UTC instants</span></article>
    </section>}
    {canReadTeam && <section className="card attendance-history-card"><div className="leave-section-title"><div><h2>Attendance records</h2><p>{canReadTeam && !permissions.has(PERMISSIONS.ATTENDANCE_READ_ALL) ? 'People in your reporting scope' : 'Organization attendance records'} · {dates.from} to {dates.to}</p></div><span className="request-total">{listQuery.data?.data.length ?? '—'} records</span></div>
      {listQuery.isLoading ? <p className="empty-note">Loading attendance…</p> : listQuery.isError ? <div className="empty-note"><ShieldAlert size={18} /> Attendance records could not be loaded.</div> : !monthRows.length ? <div className="leave-empty"><Clock3 size={21} /><strong>No punches in this period</strong><span>Only recorded attendance events appear here.</span></div> : <div className="leave-table-wrap"><table className="leave-table attendance-table"><thead><tr><th>Employee</th><th>Date</th><th>Check-in</th><th>Check-out</th><th>Work time</th><th>Status</th></tr></thead><tbody>{monthRows.map((row) => <tr key={row.id}><td>{row.employee_name ?? 'You'}</td><td>{row.work_date}</td><td>{row.check_in_at ? new Date(row.check_in_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—'}</td><td>{row.check_out_at ? new Date(row.check_out_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—'}</td><td>{row.worked_minutes == null ? '—' : `${Math.floor(row.worked_minutes / 60)}h ${row.worked_minutes % 60}m`}</td><td><span className="leave-status status-approved">{row.status}</span></td></tr>)}</tbody></table></div>}
    </section>}
    {!canPunch && !canReadTeam && <section className="card"><p className="empty-note">Your account does not have attendance access.</p></section>}
  </div>;
}
