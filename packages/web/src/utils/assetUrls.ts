export function uploadUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  if (/^(https?:|blob:|data:|\/)/i.test(url)) return url;
  return `/api/uploads/${url}`;
}
