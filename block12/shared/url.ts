export function isHttpUrl(value: string) {
  if (!/^https?:\/\/[^/\\\s]/i.test(value) || /[\s\\\u0000-\u001f\u007f]/.test(value)) return false;
  return URL.canParse(value);
}
