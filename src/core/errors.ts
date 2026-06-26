export interface SamaMentorErrorOptions {
  code: string;
  cause?: unknown;
}

export class SamaMentorError extends Error {
  public readonly code: string;

  public override readonly cause?: unknown;

  public constructor(message: string, options: SamaMentorErrorOptions) {
    super(message);
    this.name = new.target.name;
    this.code = options.code;
    this.cause = options.cause;
  }
}

export class ConfigurationError extends SamaMentorError {
  public constructor(message: string, cause?: unknown) {
    super(message, { code: "CONFIGURATION_ERROR", cause });
  }
}

export class DatabaseError extends SamaMentorError {
  public constructor(message: string, cause?: unknown) {
    super(message, { code: "DATABASE_ERROR", cause });
  }
}
