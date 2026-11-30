import type { NextFunction, Request, Response } from 'express';
import { AppError } from './errors.js';

const STATE_CHANGING_METHODS = new Set(['POST', 'PATCH', 'PUT', 'DELETE']);

export function csrfOriginCheck(appOrigin: string, nodeEnv: string) {
  const normalizedAllowed = new Set(
    appOrigin
      .split(',')
      .map((o) => o.trim().replace(/\/$/, ''))
      .filter(Boolean),
  );

  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!STATE_CHANGING_METHODS.has(req.method.toUpperCase())) {
      next();
      return;
    }

    const origin = req.headers.origin;
    if (typeof origin === 'string' && origin.length > 0) {
      const normalized = origin.trim().replace(/\/$/, '');
      if (!normalizedAllowed.has(normalized)) {
        next(
          new AppError(
            403,
            'csrf_invalid_origin',
            'Yêu cầu bị từ chối do nguồn gốc không hợp lệ.',
          ),
        );
        return;
      }
      next();
      return;
    }

    if (nodeEnv === 'production') {
      next(
        new AppError(
          403,
          'csrf_missing_origin',
          'Thiếu header Origin cho yêu cầu thay đổi trạng thái.',
        ),
      );
      return;
    }

    next();
  };
}
