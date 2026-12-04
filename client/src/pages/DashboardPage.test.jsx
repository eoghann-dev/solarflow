import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../services/dashboard.js', () => ({
  getDashboardSummary: vi.fn(),
}))

vi.mock('../services/products.js', () => ({
  listProducts: vi.fn(),
}))

vi.mock('../services/inventory.js', () => ({
  listAlerts: vi.fn(),
}))

vi.mock('../services/warranties.js', () => ({
  listWarrantyAlerts: vi.fn(),
}))

import { AuthContext } from '../app/authContext.js'
import DashboardPage from './DashboardPage.jsx'
import { getDashboardSummary } from '../services/dashboard.js'
import { listAlerts } from '../services/inventory.js'
import { listProducts } from '../services/products.js'
import { listWarrantyAlerts } from '../services/warranties.js'

const user = { id: 1, username: 'owner' }

const summary = {
  inventoryValue: '1234.50',
  lowStockCount: 1,
  activeInstallations: 2,
  pendingQuotations: 3,
  invoiceShortages: 1,
  expiringWarranties: 2,
  recentActivity: [
    {
      id: 2,
      type: 'INVOICE_VOIDED',
      entityType: 'Invoice',
      entityId: 9,
      summary: 'Invoice INV-2026-0001 was voided',
      createdAt: '2026-12-04T10:30:00.000Z',
    },
    {
      id: 1,
      type: 'INVENTORY_RECEIPT',
      entityType: 'Product',
      entityId: 4,
      summary: 'Received 10 × Solar Panel',
      createdAt: '2026-12-04T09:00:00.000Z',
    },
  ],
}

const products = {
  items: [
    {
      id: 1,
      name: 'Solar Panel',
      sku: 'PANEL-1',
      onHand: 10,
      reserved: 2,
      available: 8,
      isLowStock: false,
    },
    {
      id: 2,
      name: 'Inverter',
      sku: 'INV-1',
      onHand: 3,
      reserved: 1,
      available: 2,
      lowStockThreshold: 1,
      isLowStock: true,
    },
  ],
  total: 2,
}

const lowStock = { items: [products.items[1]], total: 1 }

const warrantyAlerts = {
  items: [
    {
      id: 5,
      productId: 1,
      product: { id: 1, name: 'Solar Panel' },
      installation: {
        id: 3,
        number: 'INS-0001',
        customer: { id: 1, name: 'Alice Green' },
      },
      expiresAt: '2026-12-20T00:00:00.000Z',
      status: 'EXPIRING_SOON',
    },
  ],
  total: 1,
}

const emptySummary = {
  inventoryValue: '0.00',
  lowStockCount: 0,
  activeInstallations: 0,
  pendingQuotations: 0,
  invoiceShortages: 0,
  expiringWarranties: 0,
  recentActivity: [],
}

function resolveDashboard({
  summaryData = summary,
  productData = products,
  lowStockData = lowStock,
  warrantyData = warrantyAlerts,
} = {}) {
  getDashboardSummary.mockResolvedValue(summaryData)
  listProducts.mockResolvedValue(productData)
  listAlerts.mockResolvedValue(lowStockData)
  listWarrantyAlerts.mockResolvedValue(warrantyData)
}

function renderDashboard() {
  return render(
    <AuthContext.Provider value={{ user, loading: false }}>
      <MemoryRouter initialEntries={['/']}>
        <DashboardPage />
      </MemoryRouter>
    </AuthContext.Provider>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
})

afterEach(() => {
  cleanup()
})

describe('dashboard page', () => {
  it('renders live summary, inventory, alerts, and recent activity', async () => {
    resolveDashboard()

    renderDashboard()

    expect(
      await screen.findByRole('heading', { name: 'Welcome back, owner' }),
    ).toBeInTheDocument()

    const lowStockCard = screen.getByRole('link', {
      name: /Low-stock products/,
    })
    const inventoryCard = screen.getByRole('link', {
      name: /Inventory value/,
    })
    const shortageCard = screen.getByRole('link', {
      name: /Invoice shortages/,
    })
    const warrantyCard = screen.getByRole('link', {
      name: /Warranty alerts/,
    })

    expect(within(lowStockCard).getByText('1')).toBeInTheDocument()
    expect(within(lowStockCard).getByText('At or below their threshold')).toBeInTheDocument()
    expect(within(inventoryCard).getByText('1,234.50')).toBeInTheDocument()
    expect(within(shortageCard).getByText('1')).toBeInTheDocument()
    expect(within(warrantyCard).getByText('2')).toBeInTheDocument()

    expect(inventoryCard).toHaveAttribute('href', '/inventory')
    expect(lowStockCard).toHaveAttribute('href', '/inventory')
    expect(warrantyCard).toHaveAttribute('href', '/warranties?alerts=1')

    const inventoryPanel = screen.getByRole('region', {
      name: 'Inventory overview',
    })
    expect(within(inventoryPanel).getByText('Solar Panel')).toBeInTheDocument()
    expect(within(inventoryPanel).getByText('Inverter')).toBeInTheDocument()
    expect(
      within(inventoryPanel).getByRole('link', { name: 'View inventory' }),
    ).toHaveAttribute('href', '/inventory')

    const lowStockPanel = screen.getByRole('region', {
      name: 'Low-stock alerts',
    })
    expect(within(lowStockPanel).getByText('Inverter')).toBeInTheDocument()
    expect(within(lowStockPanel).getByText('2 available')).toBeInTheDocument()
    expect(within(lowStockPanel).getByText('Reorder at 1')).toBeInTheDocument()

    const warrantyPanel = screen.getByRole('region', {
      name: 'Warranty alerts',
    })
    expect(within(warrantyPanel).getByText('Solar Panel')).toBeInTheDocument()
    expect(
      within(warrantyPanel).getByText('Alice Green · INS-0001'),
    ).toBeInTheDocument()
    expect(within(warrantyPanel).getByText('Expiring soon')).toBeInTheDocument()
    expect(
      within(warrantyPanel).getByRole('link', { name: 'View alerts' }),
    ).toHaveAttribute('href', '/warranties?alerts=1')

    const activityPanel = screen.getByRole('region', {
      name: 'Recent activity',
    })
    expect(
      within(activityPanel).getByText('Invoice INV-2026-0001 was voided'),
    ).toBeInTheDocument()
    expect(
      within(activityPanel).getByText('Received 10 × Solar Panel'),
    ).toBeInTheDocument()
    expect(
      within(activityPanel).getByRole('link', { name: 'View invoice' }),
    ).toHaveAttribute('href', '/invoices/9')
    expect(
      within(activityPanel).getByRole('link', { name: 'View inventory' }),
    ).toHaveAttribute('href', '/inventory')

    expect(getDashboardSummary).toHaveBeenCalledWith({ limit: 10 })
    expect(listProducts).toHaveBeenCalledWith({ page: 1, limit: 5 })
    expect(listAlerts).toHaveBeenCalledTimes(1)
    expect(listWarrantyAlerts).toHaveBeenCalledWith({ page: 1, limit: 5 })
  })

  it('shows empty states when there is no live data yet', async () => {
    resolveDashboard({
      summaryData: emptySummary,
      productData: { items: [], total: 0 },
      lowStockData: { items: [], total: 0 },
      warrantyData: { items: [], total: 0 },
    })

    renderDashboard()

    expect(await screen.findByText('No products yet')).toBeInTheDocument()
    expect(screen.getByText('No low-stock alerts')).toBeInTheDocument()
    expect(screen.getByText('No warranty alerts')).toBeInTheDocument()
    expect(screen.getByText('No recent activity')).toBeInTheDocument()
  })

  it('shows an error and retries all dashboard requests', async () => {
    getDashboardSummary.mockRejectedValueOnce(
      new Error('Dashboard service is offline'),
    )
    listProducts.mockResolvedValueOnce({ items: [], total: 0 })
    listAlerts.mockResolvedValueOnce({ items: [], total: 0 })
    listWarrantyAlerts.mockResolvedValueOnce({ items: [], total: 0 })

    renderDashboard()

    expect(await screen.findByText('Dashboard unavailable')).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Dashboard service is offline',
    )

    resolveDashboard({
      summaryData: emptySummary,
      productData: { items: [], total: 0 },
      lowStockData: { items: [], total: 0 },
      warrantyData: { items: [], total: 0 },
    })

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))

    expect(await screen.findByText('No recent activity')).toBeInTheDocument()
    expect(getDashboardSummary).toHaveBeenCalledTimes(2)
    expect(listProducts).toHaveBeenCalledTimes(2)
    expect(listAlerts).toHaveBeenCalledTimes(2)
    expect(listWarrantyAlerts).toHaveBeenCalledTimes(2)
  })

  it('refreshes the live figures on demand', async () => {
    resolveDashboard()
    renderDashboard()

    const lowStockCard = await screen.findByRole('link', {
      name: /Low-stock products/,
    })
    expect(within(lowStockCard).getByText('1')).toBeInTheDocument()

    getDashboardSummary.mockResolvedValueOnce({
      ...summary,
      lowStockCount: 0,
      recentActivity: [],
    })
    listProducts.mockResolvedValueOnce({ items: [], total: 0 })
    listAlerts.mockResolvedValueOnce({ items: [], total: 0 })
    listWarrantyAlerts.mockResolvedValueOnce({ items: [], total: 0 })

    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))

    await waitFor(() => {
      expect(getDashboardSummary).toHaveBeenCalledTimes(2)
    })

    const refreshedLowStockCard = screen.getByRole('link', {
      name: /Low-stock products/,
    })
    expect(within(refreshedLowStockCard).getByText('0')).toBeInTheDocument()
    expect(screen.getByText('No recent activity')).toBeInTheDocument()
  })
})
