import { ERROR_CODES, type ErrorCode, type ErrorDetail } from '@employeeops/shared';

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: ErrorCode;
  public readonly details: ErrorDetail[];

  constructor(
    statusCode: number,
    code: ErrorCode,
    message: string,
    details: ErrorDetail[] = [],
  ) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export const Errors = {
  badRequest: (message: string, details: ErrorDetail[] = []) =>
    new AppError(400, ERROR_CODES.MALFORMED_REQUEST, message, details),
  unauthorized: (message = 'Authentication required', code: ErrorCode = ERROR_CODES.UNAUTHORIZED) =>
    new AppError(401, code, message),
  forbidden: (message = 'Insufficient permissions', code: ErrorCode = ERROR_CODES.FORBIDDEN) =>
    new AppError(403, code, message),
  notFound: (message = 'Resource not found') =>
    new AppError(404, ERROR_CODES.NOT_FOUND, message),
  conflict: (message: string, code: ErrorCode = ERROR_CODES.CONFLICT) =>
    new AppError(409, code, message),
  unprocessable: (
    message: string,
    code: ErrorCode = ERROR_CODES.VALIDATION_ERROR,
    details: ErrorDetail[] = [],
  ) => new AppError(422, code, message, details),
  rateLimited: (message = 'Rate limit exceeded') =>
    new AppError(429, ERROR_CODES.RATE_LIMITED, message),
};
