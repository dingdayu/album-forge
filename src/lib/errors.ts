export type ErrorDetails = Record<string, unknown>;

/** Expected failure with a stable machine-readable code. */
export class AppError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly details: ErrorDetails;

  constructor(statusCode: number, code: string, message: string, details: ErrorDetails = {}) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export class NotFoundError extends AppError {
  constructor(message: string, details: ErrorDetails = {}) {
    super(404, 'not_found', message, details);
  }
}

export class BadRequestError extends AppError {
  constructor(message: string, details: ErrorDetails = {}) {
    super(400, 'bad_request', message, details);
  }
}

export class ConflictError extends AppError {
  constructor(message: string, details: ErrorDetails = {}) {
    super(409, 'conflict', message, details);
  }
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Keep connection strings and credentials out of health/error payloads. */
export function sanitizeErrorMessage(error: unknown): string {
  const message = errorMessage(error);
  return message
    .replace(/postgres(?:ql)?:\/\/[^\s]+/gi, 'postgresql://<redacted>')
    .replace(/(password=)[^\s&]+/gi, '$1<redacted>');
}
