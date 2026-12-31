import crypto from 'node:crypto';
import { and, asc, eq } from 'drizzle-orm';
import type { AppDb } from '../../db/client.js';
import { employees, leaveBalanceLedger, leavePolicies, leaveTypes } from '../../db/schema.js';
import { scopedWhere } from '../../common/tenant.js';

export interface LedgerEntryInput {
  orgId: string;
  employeeId: string;
  leaveTypeId: string;
  entryType:
    | 'accrual'
    | 'deduction'
    | 'adjustment'
    | 'carry_forward'
    | 'expiry'
    | 'restore'
    | 'reservation'
    | 'reservation_release';
  amount: number;
  effectiveDate: string;
  referenceType?: string;
  referenceId?: string;
  note?: string;
  createdBy?: string | null;
}

type DbExec = Pick<AppDb, 'select' | 'insert'>;

export function roundDays(val: number): number {
  return Math.round(val * 100) / 100;
}

export async function getRawBalance(
  exec: DbExec,
  orgId: string,
  employeeId: string,
  leaveTypeId: string,
): Promise<{ available: number; reserved: number; totalConfirmed: number }> {
  const rows = await exec
    .select({
      entryType: leaveBalanceLedger.entryType,
      amount: leaveBalanceLedger.amount,
    })
    .from(leaveBalanceLedger)
    .where(
      and(
        eq(leaveBalanceLedger.orgId, orgId),
        eq(leaveBalanceLedger.employeeId, employeeId),
        eq(leaveBalanceLedger.leaveTypeId, leaveTypeId),
      ),
    );

  let confirmed = 0;
  let reservedDelta = 0;

  for (const r of rows) {
    const amt = Number(r.amount);
    if (r.entryType === 'reservation' || r.entryType === 'reservation_release') {
      reservedDelta += amt;
    } else {
      confirmed += amt;
    }
  }

  const totalConfirmed = roundDays(confirmed);
  const reserved = roundDays(-reservedDelta); // reservations are negative amounts
  const available = roundDays(confirmed + reservedDelta);
  return { available, reserved: Math.max(0, reserved), totalConfirmed };
}

export async function appendLedgerEntry(
  exec: DbExec,
  input: LedgerEntryInput,
) {
  const current = await getRawBalance(exec, input.orgId, input.employeeId, input.leaveTypeId);
  const nextAvailable = roundDays(current.available + input.amount);
  const id = crypto.randomUUID();

  await exec.insert(leaveBalanceLedger).values({
    id,
    orgId: input.orgId,
    employeeId: input.employeeId,
    leaveTypeId: input.leaveTypeId,
    entryType: input.entryType,
    amount: input.amount.toFixed(2),
    effectiveDate: input.effectiveDate,
    referenceType: input.referenceType ?? null,
    referenceId: input.referenceId ?? null,
    note: input.note ?? null,
    balanceAfter: nextAvailable.toFixed(2),
    createdBy: input.createdBy ?? null,
  });

  return { id, balance_after: nextAvailable };
}

export async function getEmployeeLeaveBalances(db: AppDb, orgId: string, employeeId: string) {
  const [types, entries] = await Promise.all([
    db.select().from(leaveTypes).where(scopedWhere(leaveTypes, orgId)),
    db
      .select()
      .from(leaveBalanceLedger)
      .where(and(eq(leaveBalanceLedger.orgId, orgId), eq(leaveBalanceLedger.employeeId, employeeId)))
      .orderBy(asc(leaveBalanceLedger.createdAt)),
  ]);

  const byType = new Map<string, { confirmed: number; reservedDelta: number }>();
  for (const e of entries) {
    const agg = byType.get(e.leaveTypeId) ?? { confirmed: 0, reservedDelta: 0 };
    const amt = Number(e.amount);
    if (e.entryType === 'reservation' || e.entryType === 'reservation_release') {
      agg.reservedDelta += amt;
    } else {
      agg.confirmed += amt;
    }
    byType.set(e.leaveTypeId, agg);
  }

  return types.map((t) => {
    const agg = byType.get(t.id) ?? { confirmed: 0, reservedDelta: 0 };
    const totalConfirmed = roundDays(agg.confirmed);
    const reserved = Math.max(0, roundDays(-agg.reservedDelta));
    const available = roundDays(agg.confirmed + agg.reservedDelta);
    return {
      leave_type_id: t.id,
      leave_type_name: t.name,
      leave_type_code: t.code,
      color: t.color,
      balance: totalConfirmed,
      reserved,
      available,
    };
  });
}

/**
 * Grants initial / periodic accrual for an employee according to their assigned LeavePolicy.
 */
export async function grantPolicyAccrualForEmployee(
  db: AppDb,
  orgId: string,
  employeeId: string,
  effectiveDate: string,
  actorId: string | null,
) {
  const empRows = await db
    .select()
    .from(employees)
    .where(scopedWhere(employees, orgId, eq(employees.id, employeeId)))
    .limit(1);
  const emp = empRows[0];
  if (!emp || !emp.leavePolicyId) return [];

  const polRows = await db
    .select()
    .from(leavePolicies)
    .where(scopedWhere(leavePolicies, orgId, eq(leavePolicies.id, emp.leavePolicyId)))
    .limit(1);
  const pol = polRows[0];
  if (!pol) return [];

  const granted: Array<{ leave_type_id: string; amount: number }> = [];
  await db.transaction(async (tx) => {
    for (const rawRule of pol.rules) {
      const leaveTypeId = String(rawRule.leave_type_id);
      const annualQuota = Number(rawRule.annual_quota ?? 0);
      const accrual = String(rawRule.accrual ?? 'upfront');
      if (annualQuota <= 0) continue;

      let amount = annualQuota;
      if (accrual === 'monthly') amount = roundDays(annualQuota / 12);
      else if (accrual === 'quarterly') amount = roundDays(annualQuota / 4);

      await appendLedgerEntry(tx, {
        orgId,
        employeeId,
        leaveTypeId,
        entryType: 'accrual',
        amount,
        effectiveDate,
        referenceType: 'leave_policy',
        referenceId: pol.id,
        note: `Policy accrual (${accrual})`,
        createdBy: actorId,
      });
      granted.push({ leave_type_id: leaveTypeId, amount });
    }
  });

  return granted;
}
