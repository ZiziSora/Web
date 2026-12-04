export function databaseUrl(value: string) {
  const url = new URL(value);
  if (!['postgresql:', 'postgres:'].includes(url.protocol)) {
    throw new Error('DATABASE_URL phải là URL PostgreSQL.');
  }
  const schema = url.searchParams.get('schema');
  if (schema && schema !== 'block12') throw new Error('Ứng dụng chỉ dùng schema block12.');
  url.searchParams.set('schema', 'block12');
  return url.toString();
}
