const RAW_API_BASE_URL = import.meta.env?.VITE_API_URL ?? ''

// Development relies on the Vite `/api` proxy, so an empty base keeps requests
// relative. Production sets VITE_API_URL to the deployed API origin.
export const API_BASE_URL = RAW_API_BASE_URL.trim().replace(/\/+$/, '')

const STATUS_ERROR_CODES = {
  400: 'VALIDATION_ERROR',
  401: 'UNAUTHORIZED',
  403: 'UNAUTHORIZED',
  404: 'NOT_FOUND',
  409: 'CONFLICT',
  422: 'VALIDATION_ERROR',
  500: 'INTERNAL_ERROR',
}

const NETWORK_ERROR_MESSAGE =
  'Unable to reach the SolarFlow server. Check your connection and try again.'

export class ApiError extends Error {
  constructor(message, { status = 0, code = 'NETWORK_ERROR', details = null, cause } = {}) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.details = details

    if (cause !== undefined) {
      this.cause = cause
    }
  }
}

/**
 * Single fetch entry point for the SolarFlow API.
 *
 * Sends the session cookie, serialises JSON request bodies, and turns the
 * server's `{ error: { code, message, details } }` shape into an ApiError.
 * Non-JSON and empty responses are handled without throwing parse errors.
 */
export async function apiRequest(path, { method = 'GET', body, headers, ...options } = {}) {
  const requestHeaders = { Accept: 'application/json', ...headers }
  let requestBody

  if (body !== undefined && body !== null) {
    if (!getHeader(requestHeaders, 'Content-Type')) {
      requestHeaders['Content-Type'] = 'application/json'
    }

    requestBody = JSON.stringify(body)
  }

  let response

  try {
    response = await fetch(`${API_BASE_URL}${normalizePath(path)}`, {
      ...options,
      method,
      headers: requestHeaders,
      credentials: 'include',
      body: requestBody,
    })
  } catch (error) {
    if (error?.name === 'AbortError') {
      throw error
    }

    throw new ApiError(NETWORK_ERROR_MESSAGE, {
      code: 'NETWORK_ERROR',
      cause: error,
    })
  }

  const payload = await readResponsePayload(response)

  if (!response.ok) {
    const serverError =
      payload && typeof payload === 'object' && !Array.isArray(payload)
        ? payload.error
        : null

    throw new ApiError(getErrorMessage(serverError, response.status), {
      status: response.status,
      code: getErrorCode(serverError, response.status),
      details: getErrorDetails(serverError),
    })
  }

  return payload
}

function normalizePath(path) {
  if (path.startsWith('/')) {
    return path
  }

  return `/${path}`
}

function getHeader(headers, name) {
  const target = name.toLowerCase()

  return Object.keys(headers).find((key) => key.toLowerCase() === target)
}

function getContentType(response) {
  const contentType = response.headers?.get?.('content-type')

  return typeof contentType === 'string' ? contentType.toLowerCase() : ''
}

async function readResponsePayload(response) {
  if (response.status === 204 || response.status === 205) {
    return null
  }

  const contentType = getContentType(response)
  const expectsJson = !contentType || contentType.includes('json')

  // Reading text first keeps bodies safe to inspect even when a proxy returns
  // HTML, an empty body, or a malformed JSON document.
  if (typeof response.text === 'function') {
    let text

    try {
      text = await response.text()
    } catch {
      return null
    }

    if (!text) {
      return null
    }

    if (expectsJson) {
      try {
        return JSON.parse(text)
      } catch {
        return null
      }
    }

    return text
  }

  if (typeof response.json === 'function') {
    try {
      return await response.json()
    } catch {
      return null
    }
  }

  return null
}

function getErrorMessage(serverError, status) {
  if (
    serverError &&
    typeof serverError === 'object' &&
    typeof serverError.message === 'string' &&
    serverError.message.trim()
  ) {
    return serverError.message
  }

  return defaultErrorMessage(status)
}

function getErrorCode(serverError, status) {
  if (
    serverError &&
    typeof serverError === 'object' &&
    typeof serverError.code === 'string' &&
    serverError.code
  ) {
    return serverError.code
  }

  return STATUS_ERROR_CODES[status] ?? 'INTERNAL_ERROR'
}

function getErrorDetails(serverError) {
  if (serverError && typeof serverError === 'object' && serverError.details !== undefined) {
    return serverError.details
  }

  return null
}

function defaultErrorMessage(status) {
  switch (status) {
    case 400:
    case 422:
      return 'The request was invalid. Please check the submitted values.'
    case 401:
    case 403:
      return 'You need to sign in to continue.'
    case 404:
      return 'The requested resource was not found.'
    case 409:
      return 'The request could not be completed because of a conflict.'
    default:
      return `Request failed with status ${status}.`
  }
}
