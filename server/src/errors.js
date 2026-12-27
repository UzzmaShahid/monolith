export class ApiError extends Error {
  constructor(status, code, message, extra) {
    super(message);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}
export const bad = (m, code = 'BAD_REQUEST') => new ApiError(400, code, m);
export const notFound = (m = 'Not found') => new ApiError(404, 'NOT_FOUND', m);
export const forbidden = (m = 'You cannot do this') => new ApiError(403, 'FORBIDDEN', m);
export const conflict = (m, code = 'CONFLICT', extra) => new ApiError(409, code, m, extra);
export const planLimit = (m) => new ApiError(402, 'PLAN_LIMIT', m);
