import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '../lib/api.js';

interface OrgNode {
  id: string;
  employee_code: string;
  first_name: string;
  last_name: string;
  work_email: string;
  status: string;
  reports: OrgNode[];
}

function OrgTreeBranch({ node }: { node: OrgNode }) {
  return (
    <div style={{ marginTop: 10 }}>
      <div className="org-card">
        <strong>
          {node.first_name} {node.last_name} ({node.employee_code})
        </strong>
        <span style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
          {node.work_email} · <span className={`badge badge-${node.status}`}>{node.status}</span>
        </span>
      </div>
      {node.reports.length > 0 && (
        <div className="org-node">
          {node.reports.map((child) => (
            <OrgTreeBranch key={child.id} node={child} />
          ))}
        </div>
      )}
    </div>
  );
}

export function OrgChartView() {
  const { data, isLoading } = useQuery({
    queryKey: ['org-chart'],
    queryFn: () => apiFetch<{ roots: OrgNode[] }>('/org-chart'),
  });

  return (
    <div>
      <div className="page-header">
        <h1 className="page-title">Organization Chart</h1>
      </div>
      <section className="card">
        {isLoading ? (
          <p>Loading org chart...</p>
        ) : (data?.roots ?? []).length === 0 ? (
          <p style={{ color: 'var(--text-muted)' }}>No employees found.</p>
        ) : (
          data!.roots.map((root) => <OrgTreeBranch key={root.id} node={root} />)
        )}
      </section>
    </div>
  );
}
