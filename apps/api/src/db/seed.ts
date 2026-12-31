import crypto from 'node:crypto';
import { eq } from 'drizzle-orm';
import { loadConfig } from '../config.js';
import { createDatabase } from './client.js';
import { attendanceDays, departments, employees, jobTitles, leaveLedger, leaveRequests, leaveTypes, locations, organizations, teams, users } from './schema.js';
import { bootstrapOrganization, hashPassword } from '../modules/auth/service.js';
import { encryptSensitive } from '../common/crypto.js';

async function seed() {
  const config = loadConfig();
  const dbHandle = await createDatabase(config.DATABASE_URL);
  const { db } = dbHandle;

  const existing = await db
    .select({ id: organizations.id })
    .from(organizations)
    .where(eq(organizations.slug, 'acme'))
    .limit(1);

  if (existing[0]) {
    console.log('Seed skipped: organization "acme" already exists.');
    await dbHandle.close();
    return;
  }

  const meta = { ip: '127.0.0.1', userAgent: 'seed-script', requestId: 'seed_001' };

  const boot = await bootstrapOrganization(
    db,
    config,
    {
      org_name: 'Acme Corporation',
      org_slug: 'acme',
      country: 'IN',
      timezone: 'Asia/Kolkata',
      admin_email: 'admin@acme.com',
      admin_password: 'AdminPassword!2027',
      admin_first_name: 'Aarav',
      admin_last_name: 'Mehta',
    },
    meta,
  );

  const orgId = boot.organization.id;
  const adminUserId = boot.user.id;
  const adminEmpId = boot.user.employee_id;

  const deptEngId = crypto.randomUUID();
  const deptHrId = crypto.randomUUID();
  const teamCoreId = crypto.randomUUID();
  const locBlrId = crypto.randomUUID();
  const titleMgrId = crypto.randomUUID();
  const titleSweId = crypto.randomUUID();

  await db.insert(departments).values([
    { id: deptEngId, orgId, name: 'Engineering', code: 'ENG', headEmployeeId: adminEmpId, createdBy: adminUserId },
    { id: deptHrId, orgId, name: 'People Operations', code: 'HR', createdBy: adminUserId },
  ]);

  await db.insert(teams).values([
    { id: teamCoreId, orgId, name: 'Core Platform', departmentId: deptEngId, createdBy: adminUserId },
  ]);

  await db.insert(locations).values([
    { id: locBlrId, orgId, name: 'Bengaluru HQ', timezone: 'Asia/Kolkata', weekendDays: [0, 6], createdBy: adminUserId },
  ]);

  await db.insert(jobTitles).values([
    { id: titleMgrId, orgId, name: 'Engineering Manager', level: 'M2', departmentId: deptEngId, createdBy: adminUserId },
    { id: titleSweId, orgId, name: 'Software Engineer', level: 'IC2', departmentId: deptEngId, createdBy: adminUserId },
  ]);

  const mgrEmpId = crypto.randomUUID();
  const riyaEmpId = crypto.randomUUID();
  const hrEmpId = crypto.randomUUID();
  const pwHash = await hashPassword('EmployeePass!2027');

  await db.insert(employees).values([
    {
      id: hrEmpId,
      orgId,
      employeeCode: 'E0002',
      firstName: 'Kavya',
      lastName: 'Nair',
      workEmail: 'hr@acme.com',
      personalEmail: encryptSensitive('kavya.personal@example.com', config.FIELD_ENCRYPTION_KEY),
      phone: encryptSensitive('+91-9876543210', config.FIELD_ENCRYPTION_KEY),
      employmentType: 'full_time',
      status: 'active',
      joinDate: '2026-01-15',
      departmentId: deptHrId,
      locationId: locBlrId,
      managerId: adminEmpId,
      createdBy: adminUserId,
    },
    {
      id: mgrEmpId,
      orgId,
      employeeCode: 'E0003',
      firstName: 'Vikram',
      lastName: 'Rao',
      workEmail: 'manager@acme.com',
      employmentType: 'full_time',
      status: 'active',
      joinDate: '2026-02-01',
      departmentId: deptEngId,
      teamId: teamCoreId,
      locationId: locBlrId,
      jobTitleId: titleMgrId,
      managerId: adminEmpId,
      createdBy: adminUserId,
    },
    {
      id: riyaEmpId,
      orgId,
      employeeCode: 'E0004',
      firstName: 'Riya',
      lastName: 'Sharma',
      workEmail: 'riya@acme.com',
      personalEmail: encryptSensitive('riya.personal@example.com', config.FIELD_ENCRYPTION_KEY),
      phone: encryptSensitive('+91-9123456789', config.FIELD_ENCRYPTION_KEY),
      dateOfBirth: encryptSensitive('1997-04-12', config.FIELD_ENCRYPTION_KEY),
      employmentType: 'full_time',
      status: 'active',
      joinDate: '2026-03-10',
      departmentId: deptEngId,
      teamId: teamCoreId,
      locationId: locBlrId,
      jobTitleId: titleSweId,
      managerId: mgrEmpId,
      createdBy: adminUserId,
    },
  ]);

  await db.insert(users).values([
    { id: crypto.randomUUID(), orgId, email: 'hr@acme.com', fullName: 'Kavya Nair', passwordHash: pwHash, roles: ['hr_admin'], employeeId: hrEmpId, status: 'active' },
    { id: crypto.randomUUID(), orgId, email: 'manager@acme.com', fullName: 'Vikram Rao', passwordHash: pwHash, roles: ['manager'], employeeId: mgrEmpId, status: 'active' },
    { id: crypto.randomUUID(), orgId, email: 'riya@acme.com', fullName: 'Riya Sharma', passwordHash: pwHash, roles: ['employee'], employeeId: riyaEmpId, status: 'active' },
  ]);

  const annualLeaveId = crypto.randomUUID();
  const sickLeaveId = crypto.randomUUID();
  await db.insert(leaveTypes).values([
    { id: annualLeaveId, orgId, code: 'annual', name: 'Annual leave', annualAllowanceDays: 18, createdBy: adminUserId },
    { id: sickLeaveId, orgId, code: 'sick', name: 'Sick leave', annualAllowanceDays: 10, createdBy: adminUserId },
  ]);
  const pendingLeaveId = crypto.randomUUID();
  const approvedLeaveId = crypto.randomUUID();
  await db.insert(leaveRequests).values([
    { id: pendingLeaveId, orgId, employeeId: riyaEmpId, leaveTypeId: annualLeaveId, leaveYear: 2027, startDate: '2027-01-11', endDate: '2027-01-12', days: 2, reason: 'Family travel', status: 'pending', approverEmployeeId: mgrEmpId },
    { id: approvedLeaveId, orgId, employeeId: riyaEmpId, leaveTypeId: annualLeaveId, leaveYear: 2027, startDate: '2027-02-15', endDate: '2027-02-15', days: 1, reason: 'Personal appointment', status: 'approved', approverEmployeeId: mgrEmpId, decisionReason: null, decidedAt: new Date() },
  ]);
  await db.insert(leaveLedger).values({
    id: crypto.randomUUID(), orgId, employeeId: riyaEmpId, leaveTypeId: annualLeaveId, leaveYear: 2027,
    requestId: approvedLeaveId, entryType: 'approval_deduction', deltaDays: -1,
    note: `Approved leave request ${approvedLeaveId}`, createdBy: adminUserId,
  });
  await db.insert(attendanceDays).values({
    id: crypto.randomUUID(), orgId, employeeId: riyaEmpId, workDate: '2026-12-29',
    checkInAt: new Date('2026-12-29T03:30:00.000Z'), checkOutAt: new Date('2026-12-29T12:30:00.000Z'),
    workedMinutes: 540, status: 'present',
  });

  console.log('Seeded Acme Corporation (slug: acme) with admin@acme.com, hr@acme.com, manager@acme.com, riya@acme.com');
  await dbHandle.close();
}

seed().catch((err) => {
  console.error(err);
  process.exit(1);
});
