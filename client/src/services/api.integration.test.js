import { createServer } from 'node:http'

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

const testUser = {
  id: 'user-1',
  username: 'owner',
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
}

const credentials = {
  username: 'owner',
  password: 'correct-horse',
}

const sessions = new Set()

let auth
let origin
let restoreFetch
let server

beforeAll(async () => {
  server = createServer(handleRequest)

  await new Promise((resolve) => {
    server.listen(0, '127.0.0.1', resolve)
  })

  const { port } = server.address()
  origin = `http://127.0.0.1:${port}`

  restoreFetch = installCookieJar()

  vi.stubEnv('VITE_API_URL', origin)
  vi.resetModules()

  auth = await import('./auth.js')
})

afterAll(async () => {
  restoreFetch?.()
  vi.unstubAllEnvs()
  vi.resetModules()

  await new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()))
  })
})

describe('API client integration', () => {
  it('logs in, restores the session, and logs out against a live HTTP API', async () => {
    const login = await auth.loginUser(credentials)

    expect(login).toEqual({ message: 'Login successful', user: testUser })

    const current = await auth.fetchCurrentUser()

    expect(current).toEqual({ user: testUser })

    const logout = await auth.logoutUser()

    expect(logout).toEqual({ message: 'Logout successful' })

    await expect(auth.fetchCurrentUser()).rejects.toMatchObject({
      name: 'ApiError',
      status: 401,
      code: 'UNAUTHORIZED',
      message: 'Authentication required',
    })
  })

  it('surfaces API validation errors with details', async () => {
    await expect(auth.loginUser({ username: '', password: '' })).rejects.toMatchObject({
      name: 'ApiError',
      status: 400,
      code: 'VALIDATION_ERROR',
      message: 'Username and password are required',
      details: [{ field: 'username', message: 'Username is required' }],
    })
  })

  it('surfaces network failures when the API is unreachable', async () => {
    await expect(fetchWithClosedPort()).rejects.toMatchObject({
      name: 'ApiError',
      status: 0,
      code: 'NETWORK_ERROR',
    })
  })
})

async function fetchWithClosedPort() {
  const closed = createServer()
  await new Promise((resolve) => closed.listen(0, '127.0.0.1', resolve))
  const { port } = closed.address()
  await new Promise((resolve, reject) => {
    closed.close((error) => (error ? reject(error) : resolve()))
  })

  vi.stubEnv('VITE_API_URL', `http://127.0.0.1:${port}`)
  vi.resetModules()

  try {
    const fresh = await import('./api.js')
    return await fresh.apiRequest('/api/auth/me')
  } finally {
    vi.stubEnv('VITE_API_URL', origin)
    vi.resetModules()
  }
}

function installCookieJar() {
  const realFetch = globalThis.fetch
  const cookies = new Map()

  globalThis.fetch = async (input, init = {}) => {
    const headers = new Headers(init.headers)

    if (cookies.size > 0) {
      headers.set(
        'cookie',
        [...cookies.entries()].map(([name, value]) => `${name}=${value}`).join('; '),
      )
    }

    const response = await realFetch(input, { ...init, headers })

    for (const cookie of response.headers.getSetCookie?.() ?? []) {
      const [pair] = cookie.split(';')
      const separator = pair.indexOf('=')
      const name = pair.slice(0, separator).trim()
      const value = pair.slice(separator + 1).trim()

      if (value) {
        cookies.set(name, value)
      } else {
        cookies.delete(name)
      }
    }

    return response
  }

  return () => {
    globalThis.fetch = realFetch
  }
}

async function handleRequest(req, res) {
  const url = new URL(req.url, 'http://localhost')

  if (req.method === 'POST' && url.pathname === '/api/auth/login') {
    const body = await readJsonBody(req)

    if (!body.username || !body.password) {
      return sendJson(res, 400, {
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Username and password are required',
          details: [{ field: 'username', message: 'Username is required' }],
        },
      })
    }

    if (body.username !== credentials.username || body.password !== credentials.password) {
      return sendJson(res, 401, {
        error: {
          code: 'UNAUTHORIZED',
          message: 'Invalid username or password',
          details: [],
        },
      })
    }

    const sessionId = `session-${Date.now()}`
    sessions.add(sessionId)
    res.setHeader('Set-Cookie', `solarflow.sid=${sessionId}; Path=/; HttpOnly`)

    return sendJson(res, 200, {
      message: 'Login successful',
      user: testUser,
    })
  }

  if (url.pathname === '/api/auth/me') {
    if (!hasSession(req)) {
      return sendJson(res, 401, {
        error: {
          code: 'UNAUTHORIZED',
          message: 'Authentication required',
          details: [],
        },
      })
    }

    return sendJson(res, 200, { user: testUser })
  }

  if (req.method === 'POST' && url.pathname === '/api/auth/logout') {
    const sessionId = readSessionId(req)

    if (sessionId) {
      sessions.delete(sessionId)
    }

    res.setHeader('Set-Cookie', 'solarflow.sid=; Path=/; Max-Age=0; HttpOnly')

    return sendJson(res, 200, { message: 'Logout successful' })
  }

  return sendJson(res, 404, {
    error: {
      code: 'NOT_FOUND',
      message: `Route ${req.method} ${url.pathname} not found`,
      details: [],
    },
  })
}

function hasSession(req) {
  const sessionId = readSessionId(req)

  return Boolean(sessionId && sessions.has(sessionId))
}

function readSessionId(req) {
  const header = req.headers.cookie ?? ''
  const match = header.match(/(?:^|;\s*)solarflow\.sid=([^;]+)/)

  return match?.[1]
}

async function readJsonBody(req) {
  const chunks = []

  for await (const chunk of req) {
    chunks.push(chunk)
  }

  const raw = chunks.map((chunk) => chunk.toString('utf8')).join('')

  return raw ? JSON.parse(raw) : {}
}

function sendJson(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json' })
  res.end(JSON.stringify(body))
}
