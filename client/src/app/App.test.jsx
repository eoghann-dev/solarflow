import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { AppRoutes } from './App.jsx'
import { AuthProvider } from './AuthContext.jsx'

vi.mock('../services/warranties.js', () => ({
  listWarranties: vi.fn(),
  getWarranty: vi.fn(),
  updateWarranty: vi.fn(),
  listWarrantyAlerts: vi.fn().mockResolvedValue({ items: [], total: 0 }),
}))

vi.mock('../services/dashboard.js', () => ({
  getDashboardSummary: vi.fn().mockResolvedValue({
    inventoryValue: '0.00',
    lowStockCount: 0,
    activeInstallations: 0,
    pendingQuotations: 0,
    invoiceShortages: 0,
    expiringWarranties: 0,
    recentActivity: [],
  }),
}))

vi.mock('../services/products.js', () => ({
  listProducts: vi.fn().mockResolvedValue({ items: [], total: 0 }),
  getProduct: vi.fn(),
  createProduct: vi.fn(),
  updateProduct: vi.fn(),
  deleteProduct: vi.fn(),
}))

vi.mock('../services/inventory.js', () => ({
  stockIn: vi.fn(),
  adjustStock: vi.fn(),
  listMovements: vi.fn(),
  listAlerts: vi.fn().mockResolvedValue({ items: [], total: 0 }),
  allocateReservations: vi.fn(),
}))

const testUser = {
  id: 'user-1',
  username: 'owner',
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
}

const unauthorized = {
  error: { code: 'UNAUTHORIZED', message: 'Authentication required' },
}

function jsonResponse(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  }
}

function renderApp(initialEntries = ['/']) {
  return render(
    <AuthProvider>
      <MemoryRouter initialEntries={initialEntries}>
        <AppRoutes />
      </MemoryRouter>
    </AuthProvider>,
  )
}

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn())
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('authentication flow', () => {
  it('checks the session cookie on mount', async () => {
    fetch.mockResolvedValueOnce(jsonResponse({ user: testUser }))

    renderApp()

    expect(await screen.findByRole('heading', { name: 'Welcome back, owner' })).toBeInTheDocument()
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(fetch).toHaveBeenCalledWith('/api/auth/me', expect.objectContaining({
      credentials: 'include',
      method: 'GET',
    }))
  })

  it('redirects an unauthenticated visitor from a protected route to the login page', async () => {
    fetch.mockResolvedValueOnce(jsonResponse(unauthorized, 401))

    renderApp(['/inventory'])

    expect(await screen.findByRole('heading', { name: 'Sign in to SolarFlow' })).toBeInTheDocument()
    expect(screen.queryByRole('navigation', { name: 'Primary navigation' })).not.toBeInTheDocument()
  })

  it('signs in and navigates to the requested dashboard', async () => {
    fetch
      .mockResolvedValueOnce(jsonResponse(unauthorized, 401))
      .mockResolvedValueOnce(jsonResponse({ message: 'Login successful', user: testUser }))

    renderApp(['/login'])

    fireEvent.change(await screen.findByLabelText('Username'), {
      target: { value: 'owner' },
    })
    fireEvent.change(screen.getByLabelText('Password'), {
      target: { value: 'correct-horse' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))

    expect(await screen.findByRole('heading', { name: 'Welcome back, owner' })).toBeInTheDocument()
    expect(fetch).toHaveBeenLastCalledWith('/api/auth/login', expect.objectContaining({
      body: JSON.stringify({ username: 'owner', password: 'correct-horse' }),
      credentials: 'include',
      method: 'POST',
    }))
  })

  it('returns to the originally requested page after signing in', async () => {
    fetch
      .mockResolvedValueOnce(jsonResponse(unauthorized, 401))
      .mockResolvedValueOnce(jsonResponse({ message: 'Login successful', user: testUser }))
      .mockResolvedValueOnce(jsonResponse({ items: [], total: 0 }))

    renderApp(['/inventory'])

    fireEvent.change(await screen.findByLabelText('Username'), {
      target: { value: 'owner' },
    })
    fireEvent.change(screen.getByLabelText('Password'), {
      target: { value: 'correct-horse' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))

    expect(await screen.findByRole('heading', { name: 'Inventory' })).toBeInTheDocument()
  })

  it('shows the API error message when sign-in fails', async () => {
    fetch
      .mockResolvedValueOnce(jsonResponse(unauthorized, 401))
      .mockResolvedValueOnce(jsonResponse({
        error: { code: 'UNAUTHORIZED', message: 'Invalid username or password' },
      }, 401))

    renderApp(['/login'])

    fireEvent.change(await screen.findByLabelText('Username'), {
      target: { value: 'owner' },
    })
    fireEvent.change(screen.getByLabelText('Password'), {
      target: { value: 'wrong-password' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid username or password')
  })

  it('signs out, clears the session, and returns to the login page', async () => {
    fetch
      .mockResolvedValueOnce(jsonResponse({ user: testUser }))
      .mockResolvedValueOnce(jsonResponse({ message: 'Logout successful' }))

    renderApp()

    await screen.findByRole('heading', { name: 'Welcome back, owner' })

    fireEvent.click(screen.getByRole('button', { name: 'Account menu for owner' }))
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }))

    expect(await screen.findByRole('heading', { name: 'Sign in to SolarFlow' })).toBeInTheDocument()
    expect(fetch).toHaveBeenLastCalledWith('/api/auth/logout', expect.objectContaining({
      credentials: 'include',
      method: 'POST',
    }))
  })
})
