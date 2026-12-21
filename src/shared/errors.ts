import type { NextFunction, Request, RequestHandler, Response } from 'express';

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly expose: boolean;

  constructor(
    message: string,
    statusCode = 500,
    code = 'internal_error',
    expose = statusCode < 500
  ) {
    super(message);
    this.name = new.target.name;
    this.statusCode = statusCode;
    this.code = code;
    this.expose = expose;
  }
}

export class ValidationError extends AppError {
  constructor(message: string, statusCode = 400, code = 'validation_error') {
    super(message, statusCode, code, true);
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = 'Não autenticado', code = 'unauthorized') {
    super(message, 401, code, true);
  }
}

export class ForbiddenError extends AppError {
  constructor(message = 'Acesso negado', code = 'forbidden') {
    super(message, 403, code, true);
  }
}

export class NotFoundError extends AppError {
  constructor(message = 'Recurso não encontrado', code = 'not_found') {
    super(message, 404, code, true);
  }
}

export class ConflictError extends AppError {
  constructor(message: string, code = 'conflict') {
    super(message, 409, code, true);
  }
}

export class EventCancelledError extends AppError {
  constructor(message = 'Este evento foi cancelado e não pode ser alterado') {
    super(message, 409, 'event_cancelled', true);
  }
}

export function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<void>
): RequestHandler {
  return (req, res, next) => {
    void fn(req, res, next).catch(next);
  };
}
