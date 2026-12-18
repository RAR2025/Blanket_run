export class AppError extends Error {
  constructor(public status: number, public code: string, message: string, public details: unknown = {}) { super(message); }
}
export const conflict = (message: string, code = 'CONFLICT') => new AppError(409, code, message);
