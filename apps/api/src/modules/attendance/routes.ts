import type { FastifyInstance } from 'fastify';
import { AttendanceRangeQuerySchema } from '@employeeops/shared';
import type { AppDb } from '../../db/client.js';
import { checkIn, checkOut, getTodayAttendance, listAttendance } from './service.js';

export function registerAttendanceRoutes(app: FastifyInstance, db: AppDb) {
  app.get('/api/v1/attendance/today', async (request) => getTodayAttendance(db, request.auth!));
  app.post('/api/v1/attendance/check-in', async (request) => checkIn(db, request.auth!));
  app.post('/api/v1/attendance/check-out', async (request) => checkOut(db, request.auth!));
  app.get('/api/v1/attendance', async (request) => listAttendance(db, request.auth!, AttendanceRangeQuerySchema.parse(request.query)));
}
