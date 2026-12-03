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

vi.mock('../services/warranties.js', () => ({
  listWarranties: vi.fn(),
  listWarrantyAlerts: vi.fn(),
  updateWarranty: vi.fn(),
}))

import WarrantiesPage from './WarrantiesPage.jsx'
import { formatWarrantyDate } from '../lib/warrantyForm.js'
import {
  listWarranties,
  listWarrantyAlerts,
  updateWarranty,
} from '../services/warranties.js'

const active = {
  id: 1,
  installationId: 10,
  installation: {
    id: 10,
    number: 'INS-0001',
    status: 'COMPLETED',
    customerId: 1,
    customer: { id: 1, name: 'Alice Green' },
  },
  productId: 3,
  product: { id: 3, name: 'Solar Panel', sku: 'PANEL-1' },
  quantity: 2,
  serialNumber: 'SN-100',
  startDate: '2026-01-01T00:00:00.000Z',
  durationMonths: 24,
  expiresAt: '2028-01-01T00:00:00.000Z',
  status: 'ACTIVE',
  notes: 'Roof array',
}

const expiring = {
  ...active,
  id: 2,
  serialNumber: 'SN-200',
  startDate: '2025-12-20T00:00:00.000Z',
  durationMonths: 12,
  expiresAt: '2026-12-20T00:00:00.000Z',
  status: 'EXPIRING_SOON',
  installationId: 11,
  installation: {
    ...active.installation,
    id: 11,
    number: 'INS-0002',
  },
}

const expired = {
  ...active,
  id: 3,
  serialNumber: 'SN-300',
  startDate: '2025-01-01T00:00:00.000Z',
  durationMonths: 12,
  expiresAt: '2026-01-01T00:00:00.000Z',
  status: 'EXPIRED',
  installationId: 12,
  installation: {
    ...active.installation,
    id: 12,
    number: 'INS-0003',
  },
}

function renderPage(initialEntries = ['/warranties']) {
  return render(
    <MemoryRouter initialEntries={initialEntries}>
      <WarrantiesPage />
    </MemoryRouter>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
})

afterEach(() => {
  cleanup()
})

describe('warranties page', () => {
  it('renders warranty context, coverage, and computed status badges', async () => {
    listWarranties.mockResolvedValue({
      items: [active, expiring, expired],
      total: 3,
    })

    renderPage()

    expect(await screen.findByText('SN-100')).toBeInTheDocument()

    const activeRow = screen.getByText('SN-100').closest('tr')
    const expiringRow = screen.getByText('SN-200').closest('tr')
    const expiredRow = screen.getByText('SN-300').closest('tr')

    expect(within(activeRow).getByText('Alice Green')).toBeInTheDocument()
    expect(within(activeRow).getByText('INS-0001')).toBeInTheDocument()
    expect(within(activeRow).getByText('Active')).toBeInTheDocument()
    expect(within(activeRow).getByText('24 months')).toBeInTheDocument()
    expect(
      within(activeRow).getByText(formatWarrantyDate(active.expiresAt)),
    ).toBeInTheDocument()

    expect(within(expiringRow).getByText('Expiring soon')).toBeInTheDocument()
    expect(within(expiredRow).getByText('Expired')).toBeInTheDocument()

    expect(listWarranties).toHaveBeenCalledWith({
      status: undefined,
      page: 1,
      limit: 20,
    })
  })

  it('sends the status filter to the API', async () => {
    listWarranties.mockResolvedValue({ items: [expired], total: 1 })

    renderPage()

    await screen.findByText('SN-300')

    fireEvent.change(screen.getByLabelText('Status'), {
      target: { value: 'EXPIRED' },
    })

    await waitFor(() => {
      expect(listWarranties).toHaveBeenLastCalledWith({
        status: 'EXPIRED',
        page: 1,
        limit: 20,
      })
    })
  })

  it('loads alert-mode warranties and links back to the full list', async () => {
    listWarrantyAlerts.mockResolvedValue({
      items: [expiring, expired],
      total: 2,
    })

    renderPage(['/warranties?alerts=1'])

    expect(await screen.findByText('SN-200')).toBeInTheDocument()
    expect(screen.getByText('SN-300')).toBeInTheDocument()
    expect(screen.getByText('Warranty alerts')).toBeInTheDocument()
    expect(screen.queryByLabelText('Status')).not.toBeInTheDocument()

    expect(listWarrantyAlerts).toHaveBeenCalledWith({ page: 1, limit: 20 })
    expect(listWarranties).not.toHaveBeenCalled()

    fireEvent.click(
      screen.getByRole('button', { name: 'Show all warranties' }),
    )

    await waitFor(() => {
      expect(listWarranties).toHaveBeenCalledWith({
        status: undefined,
        page: 1,
        limit: 20,
      })
    })
  })

  it('updates the displayed expiry after editing start date and duration', async () => {
    listWarranties.mockResolvedValue({ items: [active], total: 1 })
    updateWarranty.mockResolvedValue({
      ...active,
      startDate: '2026-02-01T00:00:00.000Z',
      durationMonths: 12,
      expiresAt: '2027-02-01T00:00:00.000Z',
    })

    renderPage()

    await screen.findByText('SN-100')
    fireEvent.click(screen.getByRole('button', { name: 'Edit warranty 1' }))

    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('Solar Panel')).toBeInTheDocument()

    fireEvent.change(within(dialog).getByLabelText('Start date'), {
      target: { value: '2026-02-01' },
    })
    fireEvent.change(within(dialog).getByLabelText('Duration (months)'), {
      target: { value: '12' },
    })
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Save changes' }),
    )

    await waitFor(() => {
      expect(updateWarranty).toHaveBeenCalledWith(1, {
        startDate: '2026-02-01T00:00:00.000Z',
        durationMonths: 12,
        serialNumber: 'SN-100',
        notes: 'Roof array',
      })
    })

    expect(
      await screen.findByText(/Warranty 1 updated\. New expiry:/),
    ).toBeInTheDocument()
    expect(
      screen.getByText(formatWarrantyDate('2027-02-01T00:00:00.000Z')),
    ).toBeInTheDocument()
  })

  it('rejects an invalid duration before calling the API', async () => {
    listWarranties.mockResolvedValue({ items: [active], total: 1 })

    renderPage()

    await screen.findByText('SN-100')
    fireEvent.click(screen.getByRole('button', { name: 'Edit warranty 1' }))

    const dialog = await screen.findByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText('Duration (months)'), {
      target: { value: '-1' },
    })
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Save changes' }),
    )

    expect(
      await within(dialog).findByText(
        'Duration must be a whole number of months',
      ),
    ).toBeInTheDocument()
    expect(updateWarranty).not.toHaveBeenCalled()
  })

  it('shows the empty state when no warranties exist', async () => {
    listWarranties.mockResolvedValue({ items: [], total: 0 })

    renderPage()

    expect(await screen.findByText('No warranties yet')).toBeInTheDocument()
    expect(
      screen.getByRole('link', { name: 'Go to installations' }),
    ).toBeInTheDocument()
  })

  it('shows an error state and retries the request', async () => {
    listWarranties.mockRejectedValue(new Error('Warranty service is offline'))

    renderPage()

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Warranty service is offline',
    )

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))

    await waitFor(() => {
      expect(listWarranties).toHaveBeenCalledTimes(2)
    })
  })
})
