import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError, apiRequest } from './api.js'

function mockResponse({
  body,
  status = 200,
  contentType = 'application/json',
  text,
} = {}) {
  const payloadText = text ?? (body === undefined ? '' : JSON.stringify(body))

  return {
    ok: status >= 200 && status < 300,
    status,
    headers: {
      get: (name) => (name.toLowerCase() === 'content-type' ? contentType : null),
    },
    text: async () => payloadText,
    json: async () => JSON.parse(payloadText),
  }
}

function errorResponse(status, error) {
  return mockResponse({ body: { error }, status })
}

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn())
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.resetModules()
})

describe('apiRequest', () => {
  it('sends credentialed JSON requests and returns the parsed body', async () => {
    const user = { id: 'user-1', username: 'owner' }
    fetch.mockResolvedValueOnce(mockResponse({ body: { user } }))

    const result = await apiRequest('/api/auth/me')

    expect(result).toEqual({ user })
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(fetch).toHaveBeenCalledWith('/api/auth/me', {
      method: 'GET',
      headers: { Accept: 'application/json' },
      credentials: 'include',
      body: undefined,
    })
  })

  it('serialises request bodies and sets the JSON content type', async () => {
    fetch.mockResolvedValueOnce(
      mockResponse({ body: { message: 'Login successful', user: { id: 'user-1' } } }),
    )

    await apiRequest('/api/auth/login', {
      method: 'POST',
      body: { username: 'owner', password: 'correct-horse' },
    })

    expect(fetch).toHaveBeenCalledWith('/api/auth/login', {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      credentials: 'include',
      body: JSON.stringify({ username: 'owner', password: 'correct-horse' }),
    })
  })

  it('normalises validation errors from the server', async () => {
    fetch.mockResolvedValueOnce(
      errorResponse(400, {
        code: 'VALIDATION_ERROR',
        message: 'Username is required',
        details: [{ field: 'username', message: 'Username is required' }],
      }),
    )

    const error = await captureApiError(apiRequest('/api/auth/login', {
      method: 'POST',
      body: {},
    }))

    expect(error).toBeInstanceOf(ApiError)
    expect(error.status).toBe(400)
    expect(error.code).toBe('VALIDATION_ERROR')
    expect(error.message).toBe('Username is required')
    expect(error.details).toEqual([{ field: 'username', message: 'Username is required' }])
  })

  it('normalises unauthorized responses', async () => {
    fetch.mockResolvedValueOnce(
      errorResponse(401, {
        code: 'UNAUTHORIZED',
        message: 'Authentication required',
        details: [],
      }),
    )

    const error = await captureApiError(apiRequest('/api/auth/me'))

    expect(error).toBeInstanceOf(ApiError)
    expect(error.status).toBe(401)
    expect(error.code).toBe('UNAUTHORIZED')
    expect(error.message).toBe('Authentication required')
  })

  it('turns network failures into a friendly ApiError', async () => {
    fetch.mockRejectedValueOnce(new TypeError('Failed to fetch'))

    const error = await captureApiError(apiRequest('/api/auth/me'))

    expect(error).toBeInstanceOf(ApiError)
    expect(error.status).toBe(0)
    expect(error.code).toBe('NETWORK_ERROR')
    expect(error.message).toBe(
      'Unable to reach the SolarFlow server. Check your connection and try again.',
    )
    expect(error.cause).toBeInstanceOf(TypeError)
  })

  it('handles non-JSON error responses without throwing a parse error', async () => {
    fetch.mockResolvedValueOnce(
      mockResponse({
        status: 502,
        contentType: 'text/html',
        text: '<html><body>Bad gateway</body></html>',
      }),
    )

    const error = await captureApiError(apiRequest('/api/auth/me'))

    expect(error).toBeInstanceOf(ApiError)
    expect(error.status).toBe(502)
    expect(error.code).toBe('INTERNAL_ERROR')
    expect(error.message).toBe('Request failed with status 502.')
    expect(error.details).toBeNull()
  })

  it('falls back to a status message when the error body is not JSON', async () => {
    fetch.mockResolvedValueOnce(
      mockResponse({
        status: 401,
        contentType: 'text/plain',
        text: 'Unauthorized',
      }),
    )

    const error = await captureApiError(apiRequest('/api/auth/me'))

    expect(error.status).toBe(401)
    expect(error.code).toBe('UNAUTHORIZED')
    expect(error.message).toBe('You need to sign in to continue.')
  })

  it('returns null for empty successful responses', async () => {
    fetch.mockResolvedValueOnce(mockResponse({ status: 204, text: '' }))

    await expect(apiRequest('/api/auth/logout', { method: 'POST' })).resolves.toBeNull()
  })

  it('rethrows aborted requests unchanged', async () => {
    const abortError = Object.assign(new Error('The operation was aborted'), {
      name: 'AbortError',
    })
    fetch.mockRejectedValueOnce(abortError)

    await expect(apiRequest('/api/auth/me')).rejects.toBe(abortError)
  })

  it('uses VITE_API_URL as the production base URL', async () => {
    vi.resetModules()
    vi.stubEnv('VITE_API_URL', 'https://api.example.com/')
    fetch.mockResolvedValueOnce(mockResponse({ body: { status: 'ok' } }))

    const module = await import('./api.js')

    expect(module.API_BASE_URL).toBe('https://api.example.com')

    await module.apiRequest('/api/health')

    expect(fetch).toHaveBeenCalledWith(
      'https://api.example.com/api/health',
      expect.objectContaining({ credentials: 'include', method: 'GET' }),
    )
  })

  it('normalises paths that do not start with a slash', async () => {
    fetch.mockResolvedValueOnce(mockResponse({ body: { status: 'ok' } }))

    await apiRequest('api/health')

    expect(fetch).toHaveBeenCalledWith(
      '/api/health',
      expect.objectContaining({ credentials: 'include' }),
    )
  })
})

async function captureApiError(promise) {
  try {
    await promise
  } catch (error) {
    return error
  }

  throw new Error('Expected the request to fail, but it resolved.')
}
