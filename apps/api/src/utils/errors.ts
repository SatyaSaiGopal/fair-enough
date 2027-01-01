export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;

  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

export const Errors = {
  badRequest: (message: string, code = 'BAD_REQUEST') => new AppError(400, code, message),
  unauthorized: (message = 'Authentication required.', code = 'UNAUTHORIZED') =>
    new AppError(401, code, message),
  forbidden: (message = 'You do not have access to this room.', code = 'FORBIDDEN') =>
    new AppError(403, code, message),
  notFound: (message = 'Room not found or has expired.', code = 'ROOM_NOT_FOUND') =>
    new AppError(404, code, message),
  conflict: (message: string, code = 'CONFLICT') => new AppError(409, code, message),
  gone: (message = 'This room has expired.', code = 'ROOM_EXPIRED') =>
    new AppError(410, code, message),
  tooManyRequests: (message = 'Too many requests. Please slow down.', code = 'RATE_LIMITED') =>
    new AppError(429, code, message),
  serviceUnavailable: (
    message = 'Service temporarily unavailable. Please retry.',
    code = 'SERVICE_UNAVAILABLE'
  ) => new AppError(503, code, message),
};
