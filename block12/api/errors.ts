export class AppError extends Error {
  constructor(public status: number, public code: string, detail: string) {
    super(detail);
  }
}

export function publicError(error: unknown) {
  if (error instanceof AppError) return error;
  const kind = error instanceof Error ? error.name : 'Unknown failure';
  const code = typeof error === 'object' && error && 'code' in error ? error.code : undefined;
  console.error(kind, typeof code === 'string' ? code : '', 'while processing a request');
  return new AppError(503, 'TEMPORARY_FAILURE', 'Xử lý thất bại. Bạn có thể thử lại.');
}
