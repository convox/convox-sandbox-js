/** Base class for every error this SDK throws. */
export class ConvoxError extends Error {
  constructor(message: string) {
    super(message);
    this.name = new.target.name;
  }
}

/** The sandbox API returned an error. The server's message is kept verbatim. */
export class ConvoxAPIError extends ConvoxError {
  readonly statusCode: number;
  readonly code: string;
  readonly requestId: string | undefined;

  constructor(message: string, statusCode: number, code: string, requestId?: string) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.requestId = requestId;
  }
}

/** The deploy key is missing, invalid, roleless, or lacks permission (401/403). */
export class ConvoxAuthError extends ConvoxAPIError {}
/** The sandbox, target or file does not exist (404). */
export class ConvoxNotFoundError extends ConvoxAPIError {}
/** The request conflicts with the sandbox's state or a limit (409). */
export class ConvoxConflictError extends ConvoxAPIError {}
/** The request was invalid (400, 413, 422). */
export class ConvoxValidationError extends ConvoxAPIError {}
/** The platform failed (5xx). */
export class ConvoxServerError extends ConvoxAPIError {}

/** Too many requests (429). */
export class ConvoxRateLimitError extends ConvoxAPIError {
  readonly retryAfter: number | undefined;

  constructor(message: string, statusCode: number, code: string, requestId?: string, retryAfter?: number) {
    super(message, statusCode, code, requestId);
    this.retryAfter = retryAfter;
  }
}

/** The API could not be reached. */
export class ConvoxConnectionError extends ConvoxError {}
/** A request, or waiting for a sandbox, took too long. */
export class ConvoxTimeoutError extends ConvoxError {}

export function errorForStatus(
  status: number,
  message: string,
  code: string,
  requestId?: string,
  retryAfter?: number,
): ConvoxAPIError {
  if (status === 401 || status === 403) return new ConvoxAuthError(message, status, code, requestId);
  if (status === 404) return new ConvoxNotFoundError(message, status, code, requestId);
  if (status === 409) return new ConvoxConflictError(message, status, code, requestId);
  if (status === 429) return new ConvoxRateLimitError(message, status, code, requestId, retryAfter);
  if (status === 400 || status === 413 || status === 422) return new ConvoxValidationError(message, status, code, requestId);
  if (status >= 500) return new ConvoxServerError(message, status, code, requestId);
  return new ConvoxAPIError(message, status, code, requestId);
}
