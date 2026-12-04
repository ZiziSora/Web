export class HttpError extends Error {
  constructor(public status: number, detail: string) { super(detail); }
}

export async function request(path: string, init?: RequestInit, joinId?: string) {
  const headers = new Headers(init?.headers);
  if (joinId) headers.set('X-Join-Id', joinId);
  const response = await fetch(path, { ...init, headers, cache: 'no-store' });
  if (!response.ok) {
    const problem = await response.json().catch(() => null);
    throw new HttpError(response.status, problem?.detail || 'Không thể hoàn thành yêu cầu.');
  }
  return response;
}

export const roomUrl = (roomId: string) => `/api/rooms/${encodeURIComponent(roomId)}`;
