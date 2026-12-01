/**
 * Build a query string from optional filters. Empty strings, null, undefined,
 * and `false` are omitted so the server applies its documented defaults.
 */
export function buildQueryString(params = {}) {
  const searchParams = new URLSearchParams()

  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '' || value === false) {
      continue
    }

    searchParams.set(key, String(value))
  }

  const query = searchParams.toString()

  return query ? `?${query}` : ''
}
