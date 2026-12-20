/**
 * Typed domain errors. Services throw these; the HTTP layer maps them to status codes, so route
 * handlers never decide status codes for business outcomes themselves.
 *
 * Messages must be safe to show to the caller: no personal data, no internal identifiers beyond
 * what the caller already supplied.
 */
export abstract class DomainError extends Error {
  abstract readonly code: string;
  abstract readonly httpStatus: number;

  constructor(message: string) {
    super(message);
    this.name = new.target.name;
  }
}

export class UnauthenticatedError extends DomainError {
  readonly code = "UNAUTHENTICATED";
  readonly httpStatus = 401;
  constructor(message = "Sign in required.") {
    super(message);
  }
}

export class ForbiddenError extends DomainError {
  readonly code = "FORBIDDEN";
  readonly httpStatus = 403;
  constructor(message = "You do not have permission to do this.") {
    super(message);
  }
}

/**
 * Also used when a resource exists but is outside the caller's scope, so that an officer cannot
 * discover which claim ids exist by probing for 403 vs 404.
 */
export class NotFoundError extends DomainError {
  readonly code = "NOT_FOUND";
  readonly httpStatus = 404;
  constructor(entity = "Resource") {
    super(`${entity} not found.`);
  }
}

export interface ValidationIssue {
  path: string;
  message: string;
}

export class ValidationError extends DomainError {
  readonly code = "VALIDATION_FAILED";
  readonly httpStatus = 422;
  constructor(
    public readonly issues: ValidationIssue[],
    message = "The request is invalid.",
  ) {
    super(message);
  }
}

export class ConflictError extends DomainError {
  readonly code: string = "CONFLICT";
  readonly httpStatus = 409;
}

/** The claim is not in a state that allows this step. */
export class InvalidTransitionError extends ConflictError {
  override readonly code = "INVALID_TRANSITION";
}

export class TooManyRequestsError extends DomainError {
  readonly code = "TOO_MANY_REQUESTS";
  readonly httpStatus = 429;
}

/** Something we depend on is missing or down. The caller may retry. */
export class UnavailableError extends DomainError {
  readonly code = "UNAVAILABLE";
  readonly httpStatus = 503;
}
