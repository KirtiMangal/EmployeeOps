import { z } from 'zod';

export const ERROR_CODES = {
  MALFORMED_REQUEST: 'MALFORMED_REQUEST',
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  UNAUTHORIZED: 'UNAUTHORIZED',
  INVALID_CREDENTIALS: 'INVALID_CREDENTIALS',
  ACCOUNT_LOCKED: 'ACCOUNT_LOCKED',
  MFA_REQUIRED: 'MFA_REQUIRED',
  MFA_INVALID: 'MFA_INVALID',
  FORBIDDEN: 'FORBIDDEN',
  FORBIDDEN_FIELD: 'FORBIDDEN_FIELD',
  NOT_FOUND: 'NOT_FOUND',
  CONFLICT: 'CONFLICT',
  ETAG_MISMATCH: 'ETAG_MISMATCH',
  IDEMPOTENCY_CONFLICT: 'IDEMPOTENCY_CONFLICT',
  RATE_LIMITED: 'RATE_LIMITED',
  ORG_CYCLE_DETECTED: 'ORG_CYCLE_DETECTED',
  LEAVE_BALANCE_INSUFFICIENT: 'LEAVE_BALANCE_INSUFFICIENT',
  LEAVE_OVERLAP: 'LEAVE_OVERLAP',
  LEAVE_NOTICE_PERIOD_VIOLATION: 'LEAVE_NOTICE_PERIOD_VIOLATION',
  DOCUMENT_REQUIRED: 'DOCUMENT_REQUIRED',
  APPROVAL_NOT_ACTIONABLE: 'APPROVAL_NOT_ACTIONABLE',
  SELF_APPROVAL_BLOCKED: 'SELF_APPROVAL_BLOCKED',
  CONFIRMATION_TOKEN_INVALID: 'CONFIRMATION_TOKEN_INVALID',
  CONFIRMATION_TOKEN_EXPIRED: 'CONFIRMATION_TOKEN_EXPIRED',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
} as const;

export type ErrorCode = (typeof ERROR_CODES)[keyof typeof ERROR_CODES];

export const ErrorDetailSchema = z.object({
  field: z.string().optional(),
  code: z.string().optional(),
  message: z.string(),
});

export const ApiErrorEnvelopeSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z.array(ErrorDetailSchema),
    request_id: z.string(),
  }),
});

export type ErrorDetail = z.infer<typeof ErrorDetailSchema>;
export type ApiErrorEnvelope = z.infer<typeof ApiErrorEnvelopeSchema>;
