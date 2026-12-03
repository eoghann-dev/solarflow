import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../services/invoices.js', () => ({
  approveInvoice: vi.fn(),
  getInvoice: vi.fn(),
  invoicePdfUrl: vi.fn((id) => `/api/invoices/${id}/pdf`),
  voidInvoice: vi.fn(),
}))

import InvoiceDetailPage from './InvoiceDetailPage.jsx'
import {
  approveInvoice,
  getInvoice,
  voidInvoice,
} from '../services/invoices.js'

const pending = {
  id: 5,
  number: 'INV-2026-0005',
  status: 'PENDING',
  customerId: 1,
  customer: {
    id: 1,
    name: 'Alice Green',
    email: 'alice@example.com',
    phone: '555-0100',
  },
  quotationId: 3,
  quotationNumber: 'QT-2026-0003',
  approvedAt: null,
  voidedAt: null,
  voidReason: null,
  items: [
    {
      id: 11,
      productId: 1,
      nameSnapshot: 'Solar Panel 400W',
      quantity: 2,
      unitPrice: '180.00',
      lineTotal: '360.00',
      reservedQty: 0,
      consumedQty: 0,
      returnedQty: 0,
      damagedQty: 0,
      remainingDemand: 2,
      hasShortage: false,
    },
  ],
  itemCount: 1,
  total: '360.00',
  reservedQty: 0,
  consumedQty: 0,
  returnedQty: 0,
  damagedQty: 0,
  hasShortage: false,
  canVoid: true,
  voidBlockers: [],
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
}

const approved = {
  ...pending,
  status: 'APPROVED',
  approvedAt: '2026-12-02T09:00:00.000Z',
  items: [
    {
      ...pending.items[0],
      reservedQty: 2,
      remainingDemand: 0,
      hasShortage: false,
    },
  ],
  reservedQty: 2,
}

const shortage = {
  ...approved,
  items: [
    {
      ...approved.items[0],
      reservedQty: 1,
      remainingDemand: 1,
      hasShortage: true,
    },
  ],
  reservedQty: 1,
  hasShortage: true,
}

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/invoices/5']}>
      <Routes>
        <Route element={<InvoiceDetailPage />} path="/invoices/:id" />
      </Routes>
    </MemoryRouter>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
})

afterEach(() => {
  cleanup()
})

describe('invoice detail page', () => {
  it('renders an immutable invoice with reservation state and a PDF link', async () => {
    getInvoice.mockResolvedValue(pending)

    renderPage()

    expect(
      await screen.findByRole('heading', { name: 'INV-2026-0005' }),
    ).toBeInTheDocument()
    expect(
      screen.getByText(/This invoice is read-only/i),
    ).toBeInTheDocument()
    expect(screen.getByText('Solar Panel 400W')).toBeInTheDocument()
    expect(screen.getByText('QT-2026-0003')).toBeInTheDocument()
    expect(screen.getAllByText('360.00').length).toBeGreaterThan(0)

    const pdfLink = screen.getByRole('link', { name: 'Download PDF' })
    expect(pdfLink).toHaveAttribute('href', '/api/invoices/5/pdf')
    expect(pdfLink).toHaveAttribute('target', '_blank')

    expect(screen.getByRole('progressbar')).toHaveAttribute(
      'aria-valuenow',
      '0',
    )
    expect(
      screen.queryByRole('button', { name: /edit/i }),
    ).not.toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Approve invoice' }),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Void invoice' })).toBeEnabled()
  })

  it('shows shortage warnings and still-needed quantities', async () => {
    getInvoice.mockResolvedValue(shortage)

    renderPage()

    expect(await screen.findByText('Stock shortage')).toBeInTheDocument()
    expect(
      screen.getByText(/1 unit\(s\)\s+are not reserved yet/i),
    ).toBeInTheDocument()
    expect(
      screen.getByText(/Solar Panel 400W: 1 of 2 unit\(s\) still needed/i),
    ).toBeInTheDocument()
    expect(screen.getAllByText('Shortage').length).toBeGreaterThan(0)
  })

  it('approves an invoice only after confirmation', async () => {
    getInvoice.mockResolvedValue(pending)
    approveInvoice.mockResolvedValue({
      invoice: approved,
      allocation: { allocated: [{ quantity: 2 }], remainingShortages: [] },
    })

    renderPage()

    await screen.findByRole('heading', { name: 'INV-2026-0005' })
    fireEvent.click(screen.getByRole('button', { name: 'Approve invoice' }))

    const dialog = await screen.findByRole('dialog')
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Approve invoice' }),
    )

    await waitFor(() => {
      expect(approveInvoice).toHaveBeenCalledWith(5)
    })

    expect(
      await screen.findByText(
        'Invoice INV-2026-0005 approved. 2 unit(s) reserved.',
      ),
    ).toBeInTheDocument()
    expect(screen.getByText('Fully reserved')).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'Approve invoice' }),
    ).not.toBeInTheDocument()
  })

  it('requires a reason before voiding and sends the confirmation payload', async () => {
    getInvoice.mockResolvedValue(approved)
    voidInvoice.mockResolvedValue({
      invoice: {
        ...approved,
        status: 'VOID',
        voidedAt: '2026-12-03T12:00:00.000Z',
        voidReason: 'Customer cancelled the order',
        canVoid: false,
      },
      allocation: { allocated: [], remainingShortages: [] },
    })

    renderPage()

    await screen.findByRole('heading', { name: 'INV-2026-0005' })
    fireEvent.click(screen.getByRole('button', { name: 'Void invoice' }))

    const dialog = await screen.findByRole('dialog')

    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Void invoice' }),
    )

    expect(
      await within(dialog).findByText('A reason is required to void an invoice'),
    ).toBeInTheDocument()
    expect(voidInvoice).not.toHaveBeenCalled()

    fireEvent.change(within(dialog).getByLabelText('Reason for voiding'), {
      target: { value: 'Customer cancelled the order' },
    })
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Void invoice' }),
    )

    await waitFor(() => {
      expect(voidInvoice).toHaveBeenCalledWith(5, {
        reason: 'Customer cancelled the order',
      })
    })

    expect(
      await screen.findByText('Invoice INV-2026-0005 was voided.'),
    ).toBeInTheDocument()
    expect(screen.getByText('Customer cancelled the order')).toBeInTheDocument()
  })

  it('disables void and explains active installation blockers', async () => {
    getInvoice.mockResolvedValue({
      ...approved,
      canVoid: false,
      voidBlockers: [
        {
          type: 'ACTIVE_INSTALLATION',
          installationId: 9,
          status: 'SCHEDULED',
          message:
            'Invoice cannot be voided while installation INS-0009 is SCHEDULED',
        },
      ],
    })

    renderPage()

    await screen.findByRole('heading', { name: 'INV-2026-0005' })

    expect(screen.getByRole('button', { name: 'Void invoice' })).toBeDisabled()
    expect(
      screen.getByText(
        'Invoice cannot be voided while installation INS-0009 is SCHEDULED',
      ),
    ).toBeInTheDocument()
  })

  it('shows an error state and retries the invoice request', async () => {
    getInvoice.mockRejectedValue(new Error('Invoice service is offline'))

    renderPage()

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Invoice service is offline',
    )

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))

    await waitFor(() => {
      expect(getInvoice).toHaveBeenCalledTimes(2)
    })
  })
})
