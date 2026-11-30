/** Joins the backend's base URL (`EXPO_PUBLIC_API_URL`) with an API path such as `/feed/today`. */
export function apiUrl(path: string): string {
  const base = (process.env.EXPO_PUBLIC_API_URL ?? '').replace(/\/+$/, '');
  return `${base}${path}`;
}
