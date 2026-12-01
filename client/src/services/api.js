const API_BASE_URL = (import.meta.env?.VITE_API_URL ?? '').replace(/\/$/, '')

export class ApiError extends Error {
  constructor(message, { status = 0, code = 'NETWORK_ERROR', details = null } = {}) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.details = details
  }
}

/**
 * Single fetch entry point for the SolarFlow API.
 *
 * Sends the session cookie, serialises JSON request bodies, and turns the
 * server's `{ error: { code, message, details } }` shape into an ApiError.
 */
export async function apiRequest(path, { method = 'GET', body, headers, ...options } = {}) {
  const requestHeaders = { ...headers }

  if (body !== undefined) {
    requestHeaders['Content-Type'] = 'application/json'
  }

  let response

  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      ...options,
      method,
      headers: requestHeaders,
      credentials: 'include',
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch (error) {
    if (error?.name === 'AbortError') {
      throw error
    }

    throw new ApiError('Unable to reach the SolarFlow server. Check your connection and try again.', {
      code: 'NETWORK_ERROR',
    })
  }

  const payload = await readJson(response)

  if (!response.ok) {
    throw new ApiError(
      payload?.error?.message || `Request failed with status ${response.status}.`,
      {
        status: response.status,
        code: payload?.error?.code || 'INTERNAL_ERROR',
        details: payload?.error?.details ?? null,
      },
    )
  }

  return payload
}

async function readJson(response) {
  try {
    return await response.json()
  } catch {
    return null
  }
}
