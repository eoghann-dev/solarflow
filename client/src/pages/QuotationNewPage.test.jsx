import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../services/quotations.js', () => ({
  createQuotation: vi.fn(),
  updateQuotation: vi.fn(),
}))

vi.mock('../services/customers.js', () => ({
  listCustomers: vi.fn(),
}))

vi.mock('../services/products.js', () => ({
  listProducts: vi.fn(),
}))

import QuotationNewPage from './QuotationNewPage.jsx'
import { listCustomers } from '../services/customers.js'
import { listProducts } from '../services/products.js'
import { createQuotation } from '../services/quotations.js'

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
  available: 8,
}

const inverter = {
  id: 2,
  name: 'Inverter 5kW',
  sku: 'INV-5K',
  unitPrice: '1250.00',
  available: 2,
}

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/quotations/new']}>
      <Routes>
        <Route element={<QuotationNewPage />} path="/quotations/new" />
        <Route element={<div>Quotation detail</div>} path="/quotations/:id" />
      </Routes>
    </MemoryRouter>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  listCustomers.mockResolvedValue({ items: [customer], total: 1 })
  listProducts.mockResolvedValue({ items: [panel, inverter], total: 2 })
})

afterEach(() => {
  cleanup()
})

describe('new quotation page', () => {
  it('computes a live total and creates the quotation with overrides', async () => {
    createQuotation.mockResolvedValue({ id: 9, number: 'QT-2026-0009' })

    renderPage()

    fireEvent.change(await screen.findByLabelText('Customer'), {
      target: { value: '1' },
    })
    fireEvent.change(screen.getByLabelText('Product 1'), {
      target: { value: '1' },
    })
    fireEvent.change(screen.getByLabelText('Quantity 1'), {
      target: { value: '2' },
    })
    fireEvent.change(screen.getByLabelText('Unit price override 1'), {
      target: { value: '200' },
    })

    const line = screen.getByRole('group', { name: 'Product line 1' })
    expect(within(line).getByText('400.00')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Create quotation' }))

    expect(await screen.findByText('Quotation detail')).toBeInTheDocument()
    expect(createQuotation).toHaveBeenCalledWith({
      customerId: 1,
      validUntil: null,
      notes: null,
      items: [{ productId: 1, quantity: 2, unitPrice: '200' }],
    })
  })

  it('sends the selected validity date as the end of that day', async () => {
    createQuotation.mockResolvedValue({ id: 10, number: 'QT-2026-0010' })

    renderPage()

    fireEvent.change(await screen.findByLabelText('Customer'), {
      target: { value: '1' },
    })
    fireEvent.change(screen.getByLabelText('Product 1'), {
      target: { value: '1' },
    })
    fireEvent.change(screen.getByLabelText('Valid until'), {
      target: { value: '2026-12-31' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Create quotation' }))

    await waitFor(() => {
      expect(createQuotation).toHaveBeenCalledWith(
        expect.objectContaining({
          validUntil: '2026-12-31T23:59:59.999Z',
        }),
      )
    })
  })

  it('validates the customer and product before creating a quotation', async () => {
    renderPage()

    await screen.findByLabelText('Customer')
    fireEvent.click(screen.getByRole('button', { name: 'Create quotation' }))

    expect((await screen.findAllByText('Select a customer')).length).toBeGreaterThan(0)
    expect(screen.getAllByText('Select a product').length).toBeGreaterThan(0)
    expect(createQuotation).not.toHaveBeenCalled()
  })

  it('rejects duplicate product lines', async () => {
    renderPage()

    fireEvent.change(await screen.findByLabelText('Customer'), {
      target: { value: '1' },
    })
    fireEvent.change(screen.getByLabelText('Product 1'), {
      target: { value: '1' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Add line' }))
    fireEvent.change(screen.getByLabelText('Product 2'), {
      target: { value: '1' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Create quotation' }))

    expect(
      await screen.findByText('Each product can only appear once'),
    ).toBeInTheDocument()
    expect(createQuotation).not.toHaveBeenCalled()
  })
})
