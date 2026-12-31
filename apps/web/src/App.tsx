import { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity, ArrowRight, Building2, CalendarDays, CheckCircle2, ClipboardList,
  FileSearch, Home, LogOut, Network, Shield, Users,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { PERMISSIONS } from '@employeeops/shared';
import { apiFetch, clearTokens, getTokens } from './lib/api.js';
import { LoginView } from './components/LoginView.js';
import { DirectoryView } from './components/DirectoryView.js';
import { OrgChartView } from './components/OrgChartView.js';
import { OrgStructureView } from './components/OrgStructureView.js';
import { AuditLogsView } from './components/AuditLogsView.js';
import { SecurityView } from './components/SecurityView.js';
import { LeaveView } from './components/LeaveView.js';
import { AttendanceView } from './components/AttendanceView.js';
import { UserAccessView } from './components/UserAccessView.js';
import { defaultDashboard, permittedDashboards, type DashboardRoute } from './lib/dashboard-access.js';

interface AuthMeResponse {
  user: { id: string; org_id: string; email: string; full_name: string | null; mfa_enabled: boolean; status: string };
  roles: string[];
  permissions: string[];
  employee: {
    id: string; first_name: string; last_name: string; employee_code?: string;
    work_email?: string; status?: string; department_id?: string | null;
    job_title_id?: string | null; manager_id?: string | null;
  } | null;
}
interface EmployeeRecord { id: string; status: string; first_name: string; last_name: string; join_date: string }
interface EmployeeList { data: EmployeeRecord[]; meta: { total: number } }
interface PendingLeaveList { data: unknown[]; meta: { total: number } }
interface AttendanceList { data: Array<{ check_in_at: string | null }> }
type Route = DashboardRoute;
type Section = 'overview' | 'directory' | 'org-chart' | 'structure' | 'audit' | 'security' | 'leave' | 'attendance' | 'user-access';

function routeNow(): string { return window.location.pathname.replace(/\/$/, '') || '/'; }
function localDateKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}
function go(path: string) {
  if (routeNow() !== path) window.history.pushState({}, '', path);
  window.dispatchEvent(new PopStateEvent('popstate'));
}
function routeTitle(route: Route) { return route === '/hr' ? 'HR workspace' : route === '/manager' ? 'Team workspace' : 'My workspace'; }

export function App() {
  const qc = useQueryClient();
  const [hasToken, setHasToken] = useState(Boolean(getTokens().accessToken));
  const [path, setPath] = useState(routeNow);
  const [section, setSection] = useState<Section>(() => routeNow() === '/admin/users' ? 'user-access' : 'overview');
  useEffect(() => {
    const onPop = () => { const nextPath = routeNow(); setPath(nextPath); setSection(nextPath === '/admin/users' ? 'user-access' : 'overview'); };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const meQuery = useQuery({ queryKey: ['auth-me'], enabled: hasToken, retry: false, queryFn: () => apiFetch<AuthMeResponse>('/auth/me') });
  const me = meQuery.data;
  const permissions = useMemo(() => new Set(me?.permissions ?? []), [me?.permissions]);
  const routes = permittedDashboards(permissions);
  const isOrgAdmin = me?.roles.includes('org_admin') ?? false;

  useEffect(() => {
    if (!hasToken || !me) return;
    if (path === '/' || path === '') go(defaultDashboard(routes));
  }, [hasToken, me, path, routes.join('|')]);

  if (!hasToken || meQuery.isError) {
    return <LoginView onAuthenticated={() => { setHasToken(true); go('/'); qc.invalidateQueries({ queryKey: ['auth-me'] }); }} />;
  }
  if (meQuery.isLoading || !me) return <main className="auth-page"><p>Loading EmployeeOps workspace...</p></main>;

  async function handleLogout() {
    const { refreshToken } = getTokens();
    if (refreshToken) await apiFetch('/auth/logout', { method: 'POST', body: JSON.stringify({ refresh_token: refreshToken }) }).catch(() => undefined);
    clearTokens(); qc.clear(); setHasToken(false); go('/');
  }

  const target = (['/hr', '/manager', '/employee'] as const).includes(path as Route) ? path as Route : null;
  const adminUsersRoute = path === '/admin/users';
  const shellRoute = target ?? defaultDashboard(routes);
  const authorized = adminUsersRoute ? isOrgAdmin : target !== null && routes.includes(target);
  const canReadAudit = permissions.has(PERMISSIONS.AUDIT_READ_ALL) || permissions.has(PERMISSIONS.AUDIT_READ_LIMITED);
  const nav: Array<{ id: Section; label: string; icon: LucideIcon }> = shellRoute === '/hr'
    ? [{ id: 'overview' as const, label: 'Overview', icon: Home }, { id: 'directory' as const, label: 'People', icon: Users }, { id: 'leave' as const, label: 'Leave & approvals', icon: CalendarDays }, { id: 'attendance' as const, label: 'Attendance', icon: Activity }, { id: 'org-chart' as const, label: 'Org chart', icon: Network }, { id: 'structure' as const, label: 'Organization', icon: Building2 }, ...(canReadAudit ? [{ id: 'audit' as const, label: 'Audit log', icon: FileSearch }] : []), { id: 'security' as const, label: 'Access & security', icon: Shield }]
    : shellRoute === '/manager'
      ? [{ id: 'overview' as const, label: 'Team overview', icon: Home }, { id: 'directory' as const, label: 'My team', icon: Users }, { id: 'leave' as const, label: 'Leave approvals', icon: CalendarDays }, { id: 'attendance' as const, label: 'Attendance', icon: Activity }, { id: 'org-chart' as const, label: 'Reporting lines', icon: Network }]
      : [{ id: 'overview' as const, label: 'Overview', icon: Home }, { id: 'directory' as const, label: 'My profile', icon: Users }, { id: 'leave' as const, label: 'My leave', icon: CalendarDays }, { id: 'attendance' as const, label: 'Attendance', icon: Activity }];
  if (isOrgAdmin) nav.push({ id: 'user-access', label: 'User & access', icon: Shield });

  return <div className="app-shell">
    <aside className="sidebar" aria-label="Primary navigation">
      <div className="brand"><Building2 size={22} aria-hidden="true" /><span>EmployeeOps</span></div>
      <div className="workspace-label">WORKSPACE</div>
      <nav className="nav-list">
        {nav.map(({ id, label, icon: Icon }) => <button key={id} type="button" className={`nav-btn ${section === id ? 'active' : ''}`} onClick={() => { if (id === 'user-access') go('/admin/users'); else { if (adminUsersRoute) go(shellRoute); setSection(id); } }}><Icon size={18} aria-hidden="true" />{label}</button>)}
      </nav>
      {routes.length > 1 && <div className="dashboard-switcher"><label htmlFor="dashboard-select">Switch dashboard</label><select id="dashboard-select" value={target ?? defaultDashboard(routes)} onChange={(e) => go(e.target.value)}>{routes.map((route) => <option key={route} value={route}>{routeTitle(route)}</option>)}</select></div>}
      <div className="sidebar-user">
        <div className="user-avatar">{(me.employee?.first_name?.[0] ?? me.user.email[0] ?? 'U').toUpperCase()}</div>
        <div className="user-copy"><strong>{me.employee ? `${me.employee.first_name} ${me.employee.last_name}` : me.user.full_name || me.user.email}</strong><span>{me.roles.map((r) => r.replace('_', ' ')).join(' · ')}</span></div>
        <button className="icon-btn logout-btn" aria-label="Sign out" title="Sign out" onClick={handleLogout}><LogOut size={17} /></button>
      </div>
    </aside>
    <main className="main-area">
      {!authorized ? <section className="access-denied card"><div className="denied-mark"><Shield size={24} /></div><p className="eyebrow">ACCESS RESTRICTED</p><h1>You don’t have access to this dashboard</h1><p>Your account can open the dashboards listed in the workspace switcher.</p><button className="btn btn-primary" onClick={() => go(defaultDashboard(routes))}>Go to your dashboard <ArrowRight size={16} /></button></section>
        : section === 'overview' ? <Overview route={target} me={me} permissions={permissions} onOpen={(next) => setSection(next)} />
        : section === 'directory' ? <DirectoryView permissions={permissions} />
        : section === 'leave' ? <LeaveView permissions={permissions} />
        : section === 'attendance' ? <AttendanceView permissions={permissions} />
        : section === 'user-access' && isOrgAdmin ? <UserAccessView currentUserId={me.user.id} />
        : section === 'org-chart' ? <OrgChartView />
        : section === 'structure' ? <OrgStructureView permissions={permissions} />
        : section === 'audit' && canReadAudit ? <AuditLogsView />
        : section === 'security' ? <SecurityView email={me.user.email} mfaEnabled={me.user.mfa_enabled} roles={me.roles} permissions={me.permissions} onRefreshMe={() => qc.invalidateQueries({ queryKey: ['auth-me'] })} />
        : <Overview route={target} me={me} permissions={permissions} onOpen={(next) => setSection(next)} />}
    </main>
  </div>;
}

function Overview({ route, me, permissions, onOpen }: { route: Route | null; me: AuthMeResponse; permissions: Set<string>; onOpen: (section: Section) => void }) {
  const canReadAll = permissions.has(PERMISSIONS.EMPLOYEE_READ_ALL);
  const canReadTeam = permissions.has(PERMISSIONS.EMPLOYEE_READ_TEAM);
  const listQuery = useQuery({
    queryKey: ['overview-employees', route],
    enabled: route !== '/employee',
    queryFn: async () => {
      const first = await apiFetch<EmployeeList>('/employees?page=1&limit=100');
      const rows = [...first.data];
      for (let page = 2; rows.length < first.meta.total; page += 1) {
        const next = await apiFetch<EmployeeList>(`/employees?page=${page}&limit=100`);
        if (!next.data.length) break;
        rows.push(...next.data);
      }
      return { rows, total: first.meta.total };
    },
  });
  const todayKey = localDateKey(new Date());
  const pendingLeaveQuery = useQuery({
    queryKey: ['overview-pending-leave', route],
    enabled: route !== '/employee',
    queryFn: () => apiFetch<PendingLeaveList>('/leave/requests?page=1&limit=100&status=pending'),
  });
  const attendanceQuery = useQuery({
    queryKey: ['overview-attendance', route, todayKey],
    enabled: route !== '/employee',
    queryFn: () => apiFetch<AttendanceList>(`/attendance?from=${todayKey}&to=${todayKey}`),
  });
  const rows = listQuery.data?.rows ?? [];
  const count = listQuery.data?.total ?? 0;
  const activeCount = rows.filter((e) => e.status === 'active').length;
  const onboardingCount = rows.filter((e) => e.status === 'onboarding').length;
  const today = new Date();
  const monthJoins = rows.filter((e) => { const d = new Date(`${e.join_date}T00:00:00`); return d.getFullYear() === today.getFullYear() && d.getMonth() === today.getMonth(); }).length;
  const firstName = me.employee?.first_name ?? me.user.full_name?.split(' ')[0] ?? me.user.email.split('@')[0] ?? 'there';
  const heading = route === '/hr' ? 'People at a glance' : route === '/manager' ? 'Your team, in view' : 'Welcome back';
  const description = route === '/hr' ? 'A current view of employee records in your organization.' : route === '/manager' ? 'Your reporting team and the people you support.' : 'Your EmployeeOps self service workspace.';
  const cards = route === '/employee'
    ? [{ label: 'Employment status', value: me.employee?.status?.replace('_', ' ') ?? 'Not linked', icon: CheckCircle2 }, { label: 'Employee ID', value: me.employee?.employee_code ?? '—', icon: Users }, { label: 'Role access', value: 'Self service', icon: Shield }]
    : [{ label: canReadAll ? 'Employees' : 'Team members', value: listQuery.isLoading ? '…' : String(count), icon: Users }, { label: 'Active', value: listQuery.isLoading ? '…' : String(activeCount), icon: Activity }, { label: 'Onboarding', value: listQuery.isLoading ? '…' : String(onboardingCount), icon: ClipboardList }, { label: 'Joined this month', value: listQuery.isLoading ? '…' : String(monthJoins), icon: CalendarDays }, { label: 'Pending leave', value: pendingLeaveQuery.isLoading ? '…' : String(pendingLeaveQuery.data?.meta.total ?? 0), icon: CalendarDays }, { label: 'Checked in today', value: attendanceQuery.isLoading ? '…' : String(attendanceQuery.data?.data.filter((row) => row.check_in_at).length ?? 0), icon: CheckCircle2 }];
  return <div className="overview-page">
    <header className="topbar"><div><span className="eyebrow">{routeTitle(route ?? '/employee')}</span><h1>{heading}</h1><p>{description}</p></div><div className="topbar-date">{today.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}</div></header>
    <section className="welcome-panel"><div><span className="welcome-label">{route === '/employee' ? 'EMPLOYEE SELF SERVICE' : route === '/manager' ? 'MANAGER OVERVIEW' : 'HR OPERATIONS'}</span><h2>Good {today.getHours() < 12 ? 'morning' : today.getHours() < 18 ? 'afternoon' : 'evening'}, {firstName}.</h2><p>{route === '/employee' ? 'Your profile and everyday work information, all in one place.' : route === '/manager' ? 'Here’s a clear view of your reporting scope.' : 'Your organization’s people operations at a glance.'}</p></div><div className="welcome-art"><div className="art-circle"><Building2 size={34} /></div></div></section>
    <section className={`metric-grid ${route === '/employee' ? 'metric-grid-three' : ''}`} aria-label="Dashboard statistics">{cards.map(({ label, value, icon: Icon }) => <article className="metric-card" key={label}><div className="metric-top"><span>{label}</span><span className="metric-icon"><Icon size={18} /></span></div><strong className="metric-value">{value}</strong><span className="metric-foot">{route === '/employee' ? 'From your employee record' : 'Current permitted records'}</span></article>)}</section>
    {(listQuery.isError || pendingLeaveQuery.isError || attendanceQuery.isError) && route !== '/employee' && <div className="alert-error" role="alert">Some live dashboard data could not be loaded. Open the related module to retry.</div>}
    <section className="overview-lower"><article className="card overview-card"><div className="section-heading"><div><h2>{route === '/hr' ? 'People operations' : route === '/manager' ? 'Team management' : 'Your profile'}</h2><p>{route === '/hr' ? 'Open the tools available to your HR permissions.' : route === '/manager' ? 'Review the reporting data available to your account.' : 'Review details from your employee record.'}</p></div><span className="section-chip"><CheckCircle2 size={15} /> Connected</span></div>{route === '/employee' ? <div className="profile-summary"><div className="profile-avatar">{(me.employee?.first_name?.[0] ?? firstName[0] ?? 'U').toUpperCase()}{(me.employee?.last_name?.[0] ?? '').toUpperCase()}</div><div><strong>{me.employee ? `${me.employee.first_name} ${me.employee.last_name}` : me.user.email}</strong><span>{me.employee?.work_email ?? me.user.email}</span><small>Profile fields shown here are limited to information returned for your account.</small></div></div> : <div className="quick-links">{(route === '/hr' ? [{ title: 'Employee directory', detail: 'Search and maintain employee records', section: 'directory' as const, icon: Users }, { title: 'Organization chart', detail: 'Explore reporting relationships', section: 'org-chart' as const, icon: Network }, { title: 'Organization structure', detail: 'Departments, teams and locations', section: 'structure' as const, icon: Building2 }] : [{ title: 'Reporting team', detail: 'View people in your authorized scope', section: 'directory' as const, icon: Users }, { title: 'Reporting relationships', detail: 'See the available organization chart', section: 'org-chart' as const, icon: Network }]).map(({ title, detail, section, icon: Icon }) => <button className="quick-link" type="button" key={section} onClick={() => onOpen(section)}><span className="quick-icon"><Icon size={18} /></span><span className="quick-copy"><strong>{title}</strong><small>{detail}</small></span><ArrowRight size={17} className="quick-arrow" /></button>)}</div>}</article>
      <article className="card insight-card"><span className="insight-icon"><Shield size={19} /></span><h2>Permission-aware workspace</h2><p>Dashboard access and employee visibility come from your signed-in account permissions. Changing the URL does not grant additional access.</p><div className="permission-line"><span className="permission-dot" />{canReadAll ? 'Organization-wide employee scope' : canReadTeam ? 'Reporting team scope' : 'Personal scope only'}</div></article></section>
  </div>;
}
