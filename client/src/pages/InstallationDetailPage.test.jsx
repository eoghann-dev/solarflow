import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../services/installations.js', () => ({
  cancelInstallation: vi.fn(),
  completeInstallation: vi.fn(),
  consumeInstallation: vi.fn(),
  damageInstallation: vi.fn(),
  getInstallation: vi.fn(),
  releaseInstallation: vi.fn(),
  returnInstallation: vi.fn(),
  updateInstallation: vi.fn(),
}))

import InstallationDetailPage from './InstallationDetailPage.jsx'
import {
  cancelInstallation,
  completeInstallation,
  damageInstallation,
  getInstallation,
  updateInstallation,
} from '../services/installations.js'

function makeItem(overrides = {}) {
  return {
    id: 11,
    installationId: 1,
    productId: 3,
    product: {
      id: 3,
      name: 'Solar Panel',
      sku: 'PANEL-1',
      onHand: 6,
      reserved: 0,
      available: 6,
      defaultWarrantyMonths: 12,
    },
    invoiceItemId: null,
    isStandalone: true,
    quantity: 4,
    releasedQty: 4,
    consumedQty: 3,
    returnedQty: 0,
    damagedQty: 0,
    outstandingReleased: 1,
    releasable: 0,
    ...overrides,
  }
}

function makeInstallation(overrides = {}) {
  return {
    id: 1,
    number: 'INS-0001',
    status: 'IN_PROGRESS',
    customerId: 1,
    customer: {
      id: 1,
      name: 'Alice Green',
      email: 'alice@example.com',
      phone: '555-0100',
    },
    invoiceId: null,
    invoice: null,
    scheduledFor: '2026-12-10T09:00:00.000Z',
    completedAt: null,
    notes: 'Call ahead',
    items: [makeItem()],
    warranties: [],
    quantity: 4,
    releasedQty: 4,
    consumedQty: 3,
    returnedQty: 0,
    damagedQty: 0,
    outstandingReleased: 1,
    ...overrides,
  }
}

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/installations/1']}>
      <Routes>
        <Route
          element={<InstallationDetailPage />}
          path="/installations/:id"
        />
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

describe('installation detail page', () => {
  it('renders the workflow, stock progress, and standalone guidance', async () => {
    getInstallation.mockResolvedValue(makeInstallation())

    renderPage()

    expect(
      await screen.findByRole('heading', { name: 'INS-0001' }),
    ).toBeInTheDocument()
    expect(
      screen.getByText(/release deducts on-hand stock immediately/i),
    ).toBeInTheDocument()
    expect(screen.getByText('PANEL-1')).toBeInTheDocument()
    expect(screen.getByText('Alice Green')).toBeInTheDocument()
    expect(screen.getByText('Call ahead')).toBeInTheDocument()
    expect(
      screen.getByText('No warranties have been generated yet.'),
    ).toBeInTheDocument()

    expect(
      screen.getByRole('button', { name: 'Complete installation' }),
    ).toBeDisabled()
    expect(
      screen.getByRole('button', { name: 'Record installed' }),
    ).toBeEnabled()
    expect(
      screen.getByRole('button', { name: 'Record damage' }),
    ).toBeEnabled()
    expect(
      screen.getByText(/1 released unit\(s\) must be consumed/i),
    ).toBeInTheDocument()
  })

  it('advances the status through the forward transition', async () => {
    const pending = makeInstallation({
      status: 'PENDING',
      items: [makeItem({ releasedQty: 0, consumedQty: 0, releasable: 4 })],
    })

    getInstallation.mockResolvedValue(pending)
    updateInstallation.mockResolvedValue({
      ...pending,
      status: 'SCHEDULED',
    })

    renderPage()

    await screen.findByRole('heading', { name: 'INS-0001' })
    fireEvent.click(screen.getByRole('button', { name: 'Mark as scheduled' }))

    await waitFor(() => {
      expect(updateInstallation).toHaveBeenCalledWith(1, {
        status: 'SCHEDULED',
      })
    })

    expect(
      await screen.findByText(
        'Installation INS-0001 moved to scheduled.',
      ),
    ).toBeInTheDocument()
  })

  it('derives the completion guard from item progress', async () => {
    getInstallation.mockResolvedValue(
      makeInstallation({
        status: 'IN_PROGRESS',
        outstandingReleased: undefined,
        items: [makeItem({ outstandingReleased: 1 })],
      }),
    )

    renderPage()

    await screen.findByRole('heading', { name: 'INS-0001' })
    expect(
      screen.getByRole('button', { name: 'Complete installation' }),
    ).toBeDisabled()
    expect(
      screen.getByText(/1 released unit\(s\) must be consumed/i),
    ).toBeInTheDocument()
  })

  it('edits the schedule and notes for an invoice-backed installation', async () => {
    const invoiceBacked = makeInstallation({
      invoiceId: 9,
      invoice: { id: 9, number: 'INV-2026-0001', status: 'APPROVED' },
      items: [makeItem({ invoiceItemId: 5, isStandalone: false })],
    })

    getInstallation.mockResolvedValue(invoiceBacked)
    updateInstallation.mockResolvedValue({
      ...invoiceBacked,
      scheduledFor: '2026-12-20T10:30:00.000Z',
      notes: 'Gate code 4321',
    })

    renderPage()

    await screen.findByRole('heading', { name: 'INS-0001' })
    fireEvent.click(screen.getByRole('button', { name: 'Edit schedule' }))

    const dialog = await screen.findByRole('dialog')

    fireEvent.change(within(dialog).getByLabelText('Scheduled for'), {
      target: { value: '2026-12-20T10:30' },
    })
    fireEvent.change(within(dialog).getByLabelText('Notes'), {
      target: { value: 'Gate code 4321' },
    })
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Save changes' }),
    )

    await waitFor(() => {
      expect(updateInstallation).toHaveBeenCalledWith(1, {
        scheduledFor: new Date('2026-12-20T10:30').toISOString(),
        notes: 'Gate code 4321',
      })
    })

    expect(
      await screen.findByText('Schedule and notes updated.'),
    ).toBeInTheDocument()
  })

  it('validates damage quantities and requires a reason', async () => {
    getInstallation.mockResolvedValue(makeInstallation())
    damageInstallation.mockResolvedValue(
      makeInstallation({
        items: [
          makeItem({
            consumedQty: 3,
            damagedQty: 1,
            outstandingReleased: 0,
          }),
        ],
        damagedQty: 1,
        outstandingReleased: 0,
      }),
    )

    renderPage()

    await screen.findByRole('heading', { name: 'INS-0001' })
    fireEvent.click(screen.getByRole('button', { name: 'Record damage' }))

    const dialog = await screen.findByRole('dialog')
    const quantity = within(dialog).getByLabelText('Quantity for Solar Panel')
    const submit = within(dialog).getByRole('button', {
      name: 'Record damage',
    })

    fireEvent.change(quantity, { target: { value: '2' } })
    fireEvent.click(submit)

    expect(
      await within(dialog).findByText('At most 1 unit(s) can be selected'),
    ).toBeInTheDocument()
    expect(damageInstallation).not.toHaveBeenCalled()

    fireEvent.change(quantity, { target: { value: '1' } })
    fireEvent.click(submit)

    expect(
      await within(dialog).findByText(
        'A reason is required to record damage',
      ),
    ).toBeInTheDocument()

    fireEvent.change(within(dialog).getByLabelText('Damage reason'), {
      target: { value: 'Cracked during mounting' },
    })
    fireEvent.click(submit)

    await waitFor(() => {
      expect(damageInstallation).toHaveBeenCalledWith(1, {
        items: [
          {
            itemId: 11,
            quantity: 1,
            reason: 'Cracked during mounting',
          },
        ],
      })
    })

    expect(
      await screen.findByText('Damaged units recorded.'),
    ).toBeInTheDocument()
  })

  it('completes after confirmation and shows generated warranties', async () => {
    const ready = makeInstallation({
      items: [makeItem({ consumedQty: 4, outstandingReleased: 0 })],
      consumedQty: 4,
      outstandingReleased: 0,
    })

    getInstallation.mockResolvedValue(ready)
    completeInstallation.mockResolvedValue({
      ...ready,
      status: 'COMPLETED',
      completedAt: '2026-12-12T15:00:00.000Z',
      warranties: [
        {
          id: 7,
          productId: 3,
          product: { id: 3, name: 'Solar Panel', sku: 'PANEL-1' },
          quantity: 4,
          durationMonths: 12,
          startDate: '2026-12-12T15:00:00.000Z',
          expiresAt: '2027-12-12T15:00:00.000Z',
        },
      ],
    })

    renderPage()

    await screen.findByRole('heading', { name: 'INS-0001' })

    const completeButton = screen.getByRole('button', {
      name: 'Complete installation',
    })
    expect(completeButton).toBeEnabled()
    fireEvent.click(completeButton)

    const dialog = await screen.findByRole('dialog')
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Complete installation' }),
    )

    await waitFor(() => {
      expect(completeInstallation).toHaveBeenCalledWith(1)
    })

    expect(
      await screen.findByText(
        /Installation INS-0001 completed\. 1 warranty record\(s\) created\./,
      ),
    ).toBeInTheDocument()
    expect(screen.getByText('12 months')).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'Complete installation' }),
    ).not.toBeInTheDocument()
  })

  it('cancels with an optional reason', async () => {
    getInstallation.mockResolvedValue(makeInstallation())
    cancelInstallation.mockResolvedValue(
      makeInstallation({
        status: 'CANCELLED',
        items: [makeItem({ consumedQty: 3, outstandingReleased: 0 })],
        outstandingReleased: 0,
      }),
    )

    renderPage()

    await screen.findByRole('heading', { name: 'INS-0001' })
    fireEvent.click(
      screen.getByRole('button', { name: 'Cancel installation' }),
    )

    const dialog = await screen.findByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText('Reason (optional)'), {
      target: { value: 'Weather delay' },
    })
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Cancel installation' }),
    )

    await waitFor(() => {
      expect(cancelInstallation).toHaveBeenCalledWith(1, {
        reason: 'Weather delay',
      })
    })

    expect(
      await screen.findByText(
        'Installation INS-0001 cancelled. Released stock was reconciled.',
      ),
    ).toBeInTheDocument()
  })

  it('shows an error state and retries the request', async () => {
    getInstallation.mockRejectedValue(new Error('Installation service is offline'))

    renderPage()

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Installation service is offline',
    )

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))

    await waitFor(() => {
      expect(getInstallation).toHaveBeenCalledTimes(2)
    })
  })
})
