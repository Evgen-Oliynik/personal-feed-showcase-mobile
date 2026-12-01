/**
 * Joins the backend's base URL (`EXPO_PUBLIC_API_URL`) with an API path such as `/feed/today`.
 * Throws when the variable is unset or empty, so a missing `.env` names itself.
 */
export function apiUrl(path: string): string {
  const base = (process.env.EXPO_PUBLIC_API_URL ?? '').replace(/\/+$/, '');
  if (!base) {
    throw new Error('EXPO_PUBLIC_API_URL is not set');
  }
  return `${base}${path}`;
}
