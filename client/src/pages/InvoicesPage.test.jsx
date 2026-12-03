import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../services/invoices.js', () => ({
  listInvoices: vi.fn(),
}))

vi.mock('../services/customers.js', () => ({
  listCustomers: vi.fn(),
}))

import InvoicesPage from './InvoicesPage.jsx'
import { listCustomers } from '../services/customers.js'
import { listInvoices } from '../services/invoices.js'

const alice = { id: 1, name: 'Alice Green' }

const pending = {
  id: 1,
  number: 'INV-2026-0001',
  status: 'PENDING',
  customer: alice,
  quotationNumber: 'QT-2026-0001',
  items: [{ id: 11, quantity: 2, reservedQty: 0 }],
  reservedQty: 0,
  total: '360.00',
  hasShortage: false,
  createdAt: '2026-12-01T10:00:00.000Z',
}

const shortage = {
  id: 2,
  number: 'INV-2026-0002',
  status: 'APPROVED',
  customer: { id: 2, name: 'Bob Watts' },
  quotationNumber: 'QT-2026-0002',
  items: [{ id: 12, quantity: 5, reservedQty: 2 }],
  reservedQty: 2,
  total: '900.00',
  hasShortage: true,
  createdAt: '2026-12-01T11:00:00.000Z',
}

const voided = {
  id: 3,
  number: 'INV-2026-0003',
  status: 'VOID',
  customer: alice,
  quotationNumber: null,
  items: [{ id: 13, quantity: 1, reservedQty: 0 }],
  reservedQty: 0,
  total: '180.00',
  hasShortage: false,
  createdAt: '2026-12-02T09:00:00.000Z',
}

function renderPage() {
  return render(
    <MemoryRouter>
      <InvoicesPage />
    </MemoryRouter>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  listCustomers.mockResolvedValue({
    items: [alice, { id: 2, name: 'Bob Watts' }],
    total: 2,
  })
})

afterEach(() => {
  cleanup()
})

describe('invoices page', () => {
  it('renders invoices with status, shortage, and reservation progress', async () => {
    listInvoices.mockResolvedValue({
      items: [pending, shortage, voided],
      total: 3,
    })

    renderPage()

    expect(await screen.findByText('INV-2026-0001')).toBeInTheDocument()
    expect(screen.getByText('INV-2026-0002')).toBeInTheDocument()
    expect(screen.getByText('INV-2026-0003')).toBeInTheDocument()

    const pendingRow = screen.getByText('INV-2026-0001').closest('tr')
    const shortageRow = screen.getByText('INV-2026-0002').closest('tr')
    const voidedRow = screen.getByText('INV-2026-0003').closest('tr')

    expect(within(pendingRow).getByText('Pending')).toBeInTheDocument()
    expect(within(pendingRow).getByText('0 / 2')).toBeInTheDocument()
    expect(within(pendingRow).getByText('From QT-2026-0001')).toBeInTheDocument()
    expect(within(shortageRow).getByText('Approved')).toBeInTheDocument()
    expect(within(shortageRow).getByText('Shortage')).toBeInTheDocument()
    expect(within(shortageRow).getByText('2 / 5')).toBeInTheDocument()
    expect(within(voidedRow).getByText('Void')).toBeInTheDocument()
    expect(within(voidedRow).getByText('Direct invoice')).toBeInTheDocument()

    expect(listInvoices).toHaveBeenCalledWith({
      customerId: undefined,
      status: undefined,
      shortage: undefined,
      page: 1,
      limit: 20,
    })
  })

  it('sends the customer, status, and shortage filters to the API', async () => {
    listInvoices.mockResolvedValue({ items: [shortage], total: 1 })

    renderPage()

    await screen.findByText('INV-2026-0002')

    fireEvent.change(screen.getByLabelText('Customer'), {
      target: { value: '1' },
    })
    fireEvent.change(screen.getByLabelText('Status'), {
      target: { value: 'APPROVED' },
    })
    fireEvent.change(screen.getByLabelText('Shortage'), {
      target: { value: 'true' },
    })

    await waitFor(() => {
      expect(listInvoices).toHaveBeenLastCalledWith({
        customerId: '1',
        status: 'APPROVED',
        shortage: 'true',
        page: 1,
        limit: 20,
      })
    })
  })

  it('clears filters and shows the empty state', async () => {
    listInvoices.mockResolvedValue({ items: [], total: 0 })

    renderPage()

    expect(await screen.findByText('No invoices yet')).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText('Status'), {
      target: { value: 'VOID' },
    })

    expect(
      await screen.findByText('No matching invoices'),
    ).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }))

    await waitFor(() => {
      expect(listInvoices).toHaveBeenLastCalledWith({
        customerId: undefined,
        status: undefined,
        shortage: undefined,
        page: 1,
        limit: 20,
      })
    })
  })

  it('shows an error state and retries the request', async () => {
    listInvoices.mockRejectedValue(new Error('Invoice service is offline'))

    renderPage()

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Invoice service is offline',
    )

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))

    await waitFor(() => {
      expect(listInvoices).toHaveBeenCalledTimes(2)
    })
  })
})
