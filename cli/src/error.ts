export class Failure extends Error {
  readonly code: string;
  readonly exitCode: 2 | 6 | 130;
  constructor(code: string, message: string, exitCode: 2 | 6 | 130 = 2) {
    super(message);
    this.code = code;
    this.exitCode = exitCode;
  }
}

export function detail(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
