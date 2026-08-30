import type { Response } from 'express';

export function sendSuccess<T>(res: Response, status: number, message: string, data: T): Response {
  return res.status(status).json({ success: true, message, data });
}

export function sendError(
  res: Response,
  status: number,
  message: string,
  errors: unknown = undefined,
): Response {
  return res.status(status).json({ success: false, message, errors });
}
