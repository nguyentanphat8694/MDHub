import type { NextFunction, Request, Response } from 'express';

export class AppError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: Record<string, unknown>;

  constructor(
    status: number,
    code: string,
    message: string,
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction,
): void {
  if (err instanceof AppError) {
    res.status(err.status).json({
      error: {
        code: err.code,
        message: err.message,
        ...(err.details ? { details: err.details } : {}),
      },
    });
    return;
  }

  console.error(
    JSON.stringify({
      level: 'error',
      event: 'unhandled_error',
      message: err instanceof Error ? err.message : 'Unknown error',
    }),
  );

  res.status(500).json({
    error: {
      code: 'internal_error',
      message: 'Đã xảy ra lỗi hệ thống. Vui lòng thử lại sau.',
    },
  });
}
