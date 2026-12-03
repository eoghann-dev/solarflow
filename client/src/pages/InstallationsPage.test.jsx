import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../services/installations.js', () => ({
  createInstallation: vi.fn(),
  listInstallations: vi.fn(),
}))

vi.mock('../services/customers.js', () => ({
  listCustomers: vi.fn(),
}))

vi.mock('../services/products.js', () => ({
  listProducts: vi.fn(),
}))

vi.mock('../services/invoices.js', () => ({
  listInvoices: vi.fn(),
}))

import InstallationsPage from './InstallationsPage.jsx'
import { listCustomers } from '../services/customers.js'
import {
  createInstallation,
  listInstallations,
} from '../services/installations.js'
import { listInvoices } from '../services/invoices.js'
import { listProducts } from '../services/products.js'

const alice = { id: 1, name: 'Alice Green' }

const invoiceInstallation = {
  id: 1,
  number: 'INS-0001',
  status: 'PENDING',
  customer: alice,
  invoice: { id: 9, number: 'INV-2026-0001', status: 'APPROVED' },
  scheduledFor: '2026-12-10T09:00:00.000Z',
  items: [
    {
      id: 11,
      quantity: 2,
      releasedQty: 0,
      consumedQty: 0,
      returnedQty: 0,
      damagedQty: 0,
      outstandingReleased: 0,
    },
  ],
}

const standaloneInstallation = {
  id: 2,
  number: 'INS-0002',
  status: 'IN_PROGRESS',
  customer: { id: 2, name: 'Bob Watts' },
  invoice: null,
  scheduledFor: null,
  items: [
    {
      id: 12,
      quantity: 3,
      releasedQty: 2,
      consumedQty: 1,
      returnedQty: 0,
      damagedQty: 0,
      outstandingReleased: 1,
    },
  ],
}

function renderPage() {
  return render(
    <MemoryRouter>
      <InstallationsPage />
    </MemoryRouter>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  listCustomers.mockResolvedValue({
    items: [alice, { id: 2, name: 'Bob Watts' }],
    total: 2,
  })
  listProducts.mockResolvedValue({
    items: [{ id: 3, name: 'Solar Panel', sku: 'PANEL-1' }],
    total: 1,
  })
  listInvoices.mockResolvedValue({ items: [], total: 0 })
})

afterEach(() => {
  cleanup()
})

describe('installations page', () => {
  it('renders invoice-backed and standalone installations with stock progress', async () => {
    listInstallations.mockResolvedValue({
      items: [invoiceInstallation, standaloneInstallation],
      total: 2,
    })

    renderPage()

    expect(await screen.findByText('INS-0001')).toBeInTheDocument()
    expect(screen.getByText('INS-0002')).toBeInTheDocument()

    const invoiceRow = screen.getByText('INS-0001').closest('tr')
    const standaloneRow = screen.getByText('INS-0002').closest('tr')

    expect(within(invoiceRow).getByText('Alice Green')).toBeInTheDocument()
    expect(within(invoiceRow).getByText('INV-2026-0001')).toBeInTheDocument()
    expect(within(invoiceRow).getByText('Pending')).toBeInTheDocument()

    expect(within(standaloneRow).getByText('Bob Watts')).toBeInTheDocument()
    expect(within(standaloneRow).getByText('Standalone')).toBeInTheDocument()
    expect(within(standaloneRow).getByText('In progress')).toBeInTheDocument()
    expect(within(standaloneRow).getByText('1')).toBeInTheDocument()

    expect(listInstallations).toHaveBeenCalledWith({
      customerId: undefined,
      status: undefined,
      page: 1,
      limit: 20,
    })
  })

  it('sends customer and status filters to the API', async () => {
    listInstallations.mockResolvedValue({
      items: [standaloneInstallation],
      total: 1,
    })

    renderPage()

    await screen.findByText('INS-0002')

    fireEvent.change(screen.getByLabelText('Customer'), {
      target: { value: '2' },
    })
    fireEvent.change(screen.getByLabelText('Status'), {
      target: { value: 'IN_PROGRESS' },
    })

    await waitFor(() => {
      expect(listInstallations).toHaveBeenLastCalledWith({
        customerId: '2',
        status: 'IN_PROGRESS',
        page: 1,
        limit: 20,
      })
    })
  })

  it('shows the empty state', async () => {
    listInstallations.mockResolvedValue({ items: [], total: 0 })

    renderPage()

    expect(await screen.findByText('No installations yet')).toBeInTheDocument()
  })

  it('shows an error state and retries the request', async () => {
    listInstallations.mockRejectedValue(
      new Error('Installation service is offline'),
    )

    renderPage()

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Installation service is offline',
    )

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))

    await waitFor(() => {
      expect(listInstallations).toHaveBeenCalledTimes(2)
    })
  })

  it('creates a standalone installation from the modal', async () => {
    listInstallations.mockResolvedValue({ items: [], total: 0 })
    createInstallation.mockResolvedValue({
      ...standaloneInstallation,
      number: 'INS-0003',
      status: 'PENDING',
    })

    renderPage()

    await screen.findByText('No installations yet')
    fireEvent.click(
      screen.getAllByRole('button', { name: 'New installation' })[0],
    )

    const dialog = await screen.findByRole('dialog')

    fireEvent.change(within(dialog).getByLabelText('Customer'), {
      target: { value: '1' },
    })
    fireEvent.change(within(dialog).getByLabelText('Installation type'), {
      target: { value: 'standalone' },
    })
    fireEvent.change(within(dialog).getByLabelText('Product 1'), {
      target: { value: '3' },
    })
    fireEvent.change(within(dialog).getByLabelText('Quantity 1'), {
      target: { value: '2' },
    })
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Create installation' }),
    )

    await waitFor(() => {
      expect(createInstallation).toHaveBeenCalledWith({
        customerId: 1,
        scheduledFor: null,
        notes: null,
        items: [{ productId: 3, quantity: 2 }],
      })
    })

    expect(
      await screen.findByText(
        'Installation INS-0003 created and ready to schedule.',
      ),
    ).toBeInTheDocument()
  })

  it('creates an invoice-backed installation from the modal', async () => {
    listInstallations.mockResolvedValue({ items: [], total: 0 })
    listInvoices.mockResolvedValue({
      items: [
        {
          id: 9,
          number: 'INV-2026-0001',
          status: 'APPROVED',
          customerId: 1,
          items: [
            {
              id: 55,
              productId: 3,
              nameSnapshot: 'Solar Panel',
              quantity: 4,
            },
          ],
        },
      ],
      total: 1,
    })
    createInstallation.mockResolvedValue({
      ...invoiceInstallation,
      number: 'INS-0004',
    })

    renderPage()

    await screen.findByText('No installations yet')
    fireEvent.click(
      screen.getAllByRole('button', { name: 'New installation' })[0],
    )

    const dialog = await screen.findByRole('dialog')

    fireEvent.change(within(dialog).getByLabelText('Customer'), {
      target: { value: '1' },
    })
    fireEvent.change(within(dialog).getByLabelText('Invoice'), {
      target: { value: '9' },
    })
    fireEvent.change(within(dialog).getByLabelText('Quantity'), {
      target: { value: '3' },
    })
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Create installation' }),
    )

    await waitFor(() => {
      expect(createInstallation).toHaveBeenCalledWith({
        customerId: 1,
        invoiceId: 9,
        scheduledFor: null,
        notes: null,
        items: [{ invoiceItemId: 55, quantity: 3 }],
      })
    })
  })
})
