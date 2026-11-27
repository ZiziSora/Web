export type User = {id: string; displayName: string; email: string};
export type Photo = {id: string; ownerId: string; owner: {id: string; displayName: string}; title: string; alt: string; width: number; height: number; createdAt: string; variants: {width: number; height: number; bytes: number; url: string}[]};
export type Listing = {photos: Photo[]; total: number; page: number; pageSize: number};
export type UploadResult = {index: number; name: string; ok: boolean; photoId?: string; error?: {code: string; message: string}};
export class ApiError extends Error { constructor(message: string, public code: string, public status: number) {super(message);} }
let csrf = '';
export function setCsrf(value: string) {csrf = value;}
export async function api<T>(url: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body && typeof options.body === 'string') headers.set('Content-Type', 'application/json');
  if (options.method && !['GET', 'HEAD'].includes(options.method)) headers.set('X-CSRF-Token', csrf);
  const response = await fetch(`/api${url}`, {...options, headers, credentials: 'same-origin'});
  let result;
  try {result = await response.json();} catch {throw new ApiError('Chưa kết nối được máy chủ. Vui lòng thử lại.', 'NETWORK', response.status);}
  if (!response.ok || !result.ok) throw new ApiError(result.error?.message ?? 'Đã có lỗi xảy ra.', result.error?.code ?? 'ERROR', response.status);
  return result.data as T;
}
export function upload(form: FormData, progress: (value: number) => void): {promise: Promise<{results: UploadResult[]}>; abort: () => void} {
  const xhr = new XMLHttpRequest();
  const promise = new Promise<{results: UploadResult[]}>((resolve, reject) => {
    xhr.open('POST', '/api/photos');
    xhr.setRequestHeader('X-CSRF-Token', csrf);
    xhr.upload.onprogress = event => {if (event.lengthComputable) progress(Math.round(event.loaded / event.total * 100));};
    xhr.upload.onload = () => progress(100);
    xhr.onload = () => {
      try {
        const data = JSON.parse(xhr.responseText);
        if (xhr.status < 200 || xhr.status >= 300 || !data.ok) reject(new ApiError(data.error?.message ?? 'Upload thất bại.', data.error?.code ?? 'ERROR', xhr.status));
        else resolve(data.data);
      } catch {reject(new ApiError('Phản hồi không hợp lệ. Hãy kiểm tra Ảnh của tôi trước khi gửi lại.', 'NETWORK', xhr.status));}
    };
    xhr.onerror = () => reject(new ApiError('Mất kết nối. Hãy kiểm tra Ảnh của tôi trước khi gửi lại.', 'NETWORK', 0));
    xhr.onabort = () => reject(new ApiError('Upload đã được hủy.', 'ABORTED', 0));
    xhr.send(form);
  });
  return {promise, abort: () => xhr.abort()};
}
