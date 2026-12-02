import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../services/quotations.js', () => ({
  approveQuotation: vi.fn(),
  convertQuotation: vi.fn(),
  createQuotation: vi.fn(),
  getQuotation: vi.fn(),
  quotationPdfUrl: vi.fn((id) => `/api/quotations/${id}/pdf`),
  rejectQuotation: vi.fn(),
  updateQuotation: vi.fn(),
  updateQuotationValidity: vi.fn(),
}))

vi.mock('../services/customers.js', () => ({
  listCustomers: vi.fn(),
}))

vi.mock('../services/products.js', () => ({
  listProducts: vi.fn(),
}))

import QuotationDetailPage from './QuotationDetailPage.jsx'
import { listCustomers } from '../services/customers.js'
import { listProducts } from '../services/products.js'
import {
  approveQuotation,
  convertQuotation,
  getQuotation,
  rejectQuotation,
  updateQuotation,
  updateQuotationValidity,
} from '../services/quotations.js'

const draft = {
  id: 1,
  number: 'QT-2026-0001',
  status: 'DRAFT',
  customerId: 1,
  customer: {
    id: 1,
    name: 'Alice Green',
    email: 'alice@example.com',
    phone: '555-0100',
  },
  customerApprovedAt: null,
  approvedAt: null,
  validUntil: '2026-12-31T23:59:59.999Z',
  notes: 'Install after inspection',
  items: [
    {
      id: 11,
      productId: 1,
      nameSnapshot: 'Solar Panel 400W',
      quantity: 2,
      unitPrice: '180.00',
      lineTotal: '360.00',
    },
  ],
  itemCount: 1,
  total: '360.00',
  createdAt: '2026-12-01T10:00:00.000Z',
}

const approved = {
  ...draft,
  status: 'APPROVED',
  customerApprovedAt: '2026-12-02T09:00:00.000Z',
  approvedAt: '2026-12-02T09:05:00.000Z',
}

const customer = {
  id: 1,
  name: 'Alice Green',
  email: 'alice@example.com',
  phone: '555-0100',
  address: '12 Solar Way',
}

const panel = {
  id: 1,
  name: 'Solar Panel 400W',
  sku: 'SP-400',
  unitPrice: '180.00',
}

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/quotations/1']}>
      <Routes>
        <Route element={<QuotationDetailPage />} path="/quotations/:id" />
        <Route element={<div>Invoice detail</div>} path="/invoices/:id" />
      </Routes>
    </MemoryRouter>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  getQuotation.mockResolvedValue(draft)
  listCustomers.mockResolvedValue({ items: [customer], total: 1 })
  listProducts.mockResolvedValue({ items: [panel], total: 1 })
})

afterEach(() => {
  cleanup()
})

describe('quotation detail page', () => {
  it('renders items, totals, notes, and the PDF link', async () => {
    renderPage()

    expect(
      await screen.findByRole('heading', { name: 'QT-2026-0001' }),
    ).toBeInTheDocument()
    expect(screen.getByText('Solar Panel 400W')).toBeInTheDocument()
    expect(screen.getByText('Install after inspection')).toBeInTheDocument()
    expect(screen.getAllByText('360.00').length).toBeGreaterThan(0)

    const pdfLink = screen.getByRole('link', { name: 'Download PDF' })
    expect(pdfLink).toHaveAttribute('href', '/api/quotations/1/pdf')
    expect(pdfLink).toHaveAttribute('target', '_blank')

    expect(
      screen.queryByRole('button', { name: 'Convert to invoice' }),
    ).not.toBeInTheDocument()
    expect(screen.queryByText('Expired')).not.toBeInTheDocument()
  })

  it('captures the customer approval timestamp when approving', async () => {
    approveQuotation.mockResolvedValue({
      ...draft,
      status: 'APPROVED',
      customerApprovedAt: '2026-12-02T10:30:00.000Z',
      approvedAt: '2026-12-02T10:31:00.000Z',
    })

    renderPage()

    await screen.findByRole('heading', { name: 'QT-2026-0001' })
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }))

    const dialog = await screen.findByRole('dialog')

    fireEvent.change(
      within(dialog).getByLabelText('Customer approval date and time'),
      { target: { value: '2026-12-02T10:30' } },
    )
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Approve quotation' }),
    )

    await waitFor(() => {
      expect(approveQuotation).toHaveBeenCalledWith(1, {
        customerApprovedAt: new Date('2026-12-02T10:30').toISOString(),
      })
    })

    expect(
      await screen.findByText('Quotation QT-2026-0001 approved.'),
    ).toBeInTheDocument()
  })

  it('shows an expired badge, blocks approval, and extends validity', async () => {
    const expiredDraft = {
      ...draft,
      validUntil: '2020-01-01T23:59:59.999Z',
    }
    getQuotation.mockResolvedValue(expiredDraft)
    updateQuotationValidity.mockResolvedValue({
      ...expiredDraft,
      validUntil: '2027-01-31T23:59:59.999Z',
    })

    renderPage()

    await screen.findByRole('heading', { name: 'QT-2026-0001' })

    expect(screen.getAllByText('Expired').length).toBeGreaterThan(0)
    expect(screen.getByRole('button', { name: 'Approve' })).toBeDisabled()
    expect(
      screen.queryByRole('button', { name: 'Convert to invoice' }),
    ).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Extend validity' }))

    const dialog = await screen.findByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText('New valid until date'), {
      target: { value: '2027-01-31' },
    })
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Extend validity' }),
    )

    await waitFor(() => {
      expect(updateQuotationValidity).toHaveBeenCalledWith(1, {
        validUntil: '2027-01-31T23:59:59.999Z',
      })
    })

    expect(
      await screen.findByText('Validity for QT-2026-0001 was updated.'),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Approve' })).not.toBeDisabled()
    expect(screen.queryByText('Expired')).not.toBeInTheDocument()
  })

  it('rejects a quotation only after confirmation', async () => {
    rejectQuotation.mockResolvedValue({ ...draft, status: 'REJECTED' })

    renderPage()

    await screen.findByRole('heading', { name: 'QT-2026-0001' })
    fireEvent.click(screen.getByRole('button', { name: 'Reject' }))

    const dialog = await screen.findByRole('dialog')
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Reject quotation' }),
    )

    await waitFor(() => {
      expect(rejectQuotation).toHaveBeenCalledWith(1)
    })

    expect(
      await screen.findByText('Quotation QT-2026-0001 was rejected.'),
    ).toBeInTheDocument()
  })

  it('converts an approved quotation and opens its invoice', async () => {
    getQuotation.mockResolvedValue(approved)
    convertQuotation.mockResolvedValue({ id: 20, number: 'INV-2026-0001' })

    renderPage()

    await screen.findByRole('heading', { name: 'QT-2026-0001' })
    fireEvent.click(screen.getByRole('button', { name: 'Convert to invoice' }))

    const dialog = await screen.findByRole('dialog')
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Convert quotation' }),
    )

    await waitFor(() => {
      expect(convertQuotation).toHaveBeenCalledWith(1)
    })

    expect(await screen.findByText('Invoice detail')).toBeInTheDocument()
  })

  it('hides conversion when an approved quotation has expired', async () => {
    getQuotation.mockResolvedValue({
      ...approved,
      validUntil: '2020-01-01T23:59:59.999Z',
    })

    renderPage()

    await screen.findByRole('heading', { name: 'QT-2026-0001' })

    expect(screen.getAllByText('Expired').length).toBeGreaterThan(0)
    expect(
      screen.queryByRole('button', { name: 'Convert to invoice' }),
    ).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Extend validity' })).toBeInTheDocument()
  })

  it('edits a draft in place with the quotation builder', async () => {
    updateQuotation.mockResolvedValue({ ...draft, notes: 'Updated notes' })

    renderPage()

    await screen.findByRole('heading', { name: 'QT-2026-0001' })
    fireEvent.click(screen.getByRole('button', { name: 'Edit draft' }))

    fireEvent.change(await screen.findByLabelText('Notes'), {
      target: { value: 'Updated notes' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }))

    await waitFor(() => {
      expect(updateQuotation).toHaveBeenCalledWith(1, {
        customerId: 1,
        validUntil: '2026-12-31T23:59:59.999Z',
        notes: 'Updated notes',
        items: [{ productId: 1, quantity: 2, unitPrice: '180.00' }],
      })
    })

    expect(
      await screen.findByText('Quotation QT-2026-0001 saved.'),
    ).toBeInTheDocument()
  })

  it('shows an error state and retries the quotation request', async () => {
    getQuotation.mockRejectedValue(new Error('Quotation service is offline'))

    renderPage()

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Quotation service is offline',
    )

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))

    await waitFor(() => {
      expect(getQuotation).toHaveBeenCalledTimes(2)
    })
  })
})
