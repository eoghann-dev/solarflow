import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../services/quotations.js', () => ({
  listQuotations: vi.fn(),
}))

import QuotationsPage from './QuotationsPage.jsx'
import { listQuotations } from '../services/quotations.js'

const draft = {
  id: 1,
  number: 'QT-2026-0001',
  status: 'DRAFT',
  customer: { id: 1, name: 'Alice Green' },
  validUntil: '2026-12-31T23:59:59.999Z',
  itemCount: 2,
  total: '500.00',
  createdAt: '2026-12-01T10:00:00.000Z',
}

const expired = {
  id: 2,
  number: 'QT-2026-0002',
  status: 'APPROVED',
  customer: { id: 2, name: 'Bob Watts' },
  validUntil: '2020-01-01T23:59:59.999Z',
  itemCount: 1,
  total: '180.00',
  createdAt: '2026-12-01T11:00:00.000Z',
}

const converted = {
  id: 3,
  number: 'QT-2026-0003',
  status: 'CONVERTED',
  customer: { id: 1, name: 'Alice Green' },
  validUntil: null,
  itemCount: 3,
  total: '900.00',
  createdAt: '2026-12-02T09:00:00.000Z',
}

function renderPage() {
  return render(
    <MemoryRouter>
      <QuotationsPage />
    </MemoryRouter>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
})

afterEach(() => {
  cleanup()
})

describe('quotations page', () => {
  it('renders quotations with status and an expired badge', async () => {
    listQuotations.mockResolvedValue({
      items: [draft, expired, converted],
      total: 3,
    })

    renderPage()

    expect(await screen.findByText('QT-2026-0001')).toBeInTheDocument()
    expect(screen.getByText('QT-2026-0002')).toBeInTheDocument()
    expect(screen.getByText('QT-2026-0003')).toBeInTheDocument()

    const draftRow = screen.getByText('QT-2026-0001').closest('tr')
    const expiredRow = screen.getByText('QT-2026-0002').closest('tr')
    const convertedRow = screen.getByText('QT-2026-0003').closest('tr')

    expect(within(draftRow).getByText('Draft')).toBeInTheDocument()
    expect(within(draftRow).queryByText('Expired')).not.toBeInTheDocument()
    expect(within(expiredRow).getByText('Approved')).toBeInTheDocument()
    expect(within(expiredRow).getByText('Expired')).toBeInTheDocument()
    expect(within(expiredRow).getByText('180.00')).toBeInTheDocument()
    expect(within(convertedRow).getByText('Converted')).toBeInTheDocument()

    expect(listQuotations).toHaveBeenCalledWith({
      search: undefined,
      status: undefined,
      page: 1,
      limit: 20,
    })
  })

  it('sends the trimmed search term and status filter to the API', async () => {
    listQuotations.mockResolvedValue({ items: [draft], total: 1 })

    renderPage()

    await screen.findByText('QT-2026-0001')

    fireEvent.change(screen.getByLabelText('Search quotations'), {
      target: { value: '  alice  ' },
    })
    fireEvent.change(screen.getByLabelText('Status'), {
      target: { value: 'APPROVED' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Search' }))

    await waitFor(() => {
      expect(listQuotations).toHaveBeenLastCalledWith({
        search: 'alice',
        status: 'APPROVED',
        page: 1,
        limit: 20,
      })
    })
  })

  it('shows an empty state when no quotations exist', async () => {
    listQuotations.mockResolvedValue({ items: [], total: 0 })

    renderPage()

    expect(await screen.findByText('No quotations yet')).toBeInTheDocument()
    expect(
      screen.getByRole('link', { name: 'Create your first quotation' }),
    ).toBeInTheDocument()
  })

  it('shows an error state and retries the quotation request', async () => {
    listQuotations.mockRejectedValue(new Error('Quotation service is offline'))

    renderPage()

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Quotation service is offline',
    )

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))

    await waitFor(() => {
      expect(listQuotations).toHaveBeenCalledTimes(2)
    })
  })
})
