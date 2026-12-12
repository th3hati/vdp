const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');

export const TMDB_API_BASE = API_BASE_URL
  ? `${API_BASE_URL}/api/tmdb/3`
  : import.meta.env.PROD
    ? 'https://api.themoviedb.org/3'
    : '/api/tmdb/3';

export const IS_PROXIED_TMDB = !TMDB_API_BASE.startsWith('https://api.themoviedb.org');

/**
 * Builds a proxied TMDB v3 API URL (via /api/tmdb/3) so browsers on networks
 * where api.themoviedb.org is blocked still receive metadata, external_ids,
 * logos, seasons, and search results.
 */
export function tmdbApiUrl(pathAndQuery: string): string {
  const normalized = pathAndQuery.startsWith('/') ? pathAndQuery : `/${pathAndQuery}`;
  return `${TMDB_API_BASE}${normalized}`;
}
