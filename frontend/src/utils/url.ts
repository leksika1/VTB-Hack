/** Resolve a navigation target and allow only ordinary web URLs without embedded credentials. */
export function safeHttpUrl(value: string, base: string): string | null {
  try {
    const url = new URL(value, base);
    const localHttp = url.protocol === 'http:'
      && (url.hostname === 'localhost' || url.hostname === '127.0.0.1' || url.hostname === '[::1]');
    if ((url.protocol !== 'https:' && !localHttp) || url.username || url.password) return null;
    return url.href;
  } catch {
    return null;
  }
}
