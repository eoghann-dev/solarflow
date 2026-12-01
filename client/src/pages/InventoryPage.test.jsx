import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../services/products.js', () => ({
  createProduct: vi.fn(),
  deleteProduct: vi.fn(),
  getProduct: vi.fn(),
  listProducts: vi.fn(),
  updateProduct: vi.fn(),
}))

vi.mock('../services/inventory.js', () => ({
  adjustStock: vi.fn(),
  allocateReservations: vi.fn(),
  listAlerts: vi.fn(),
  listMovements: vi.fn(),
  stockIn: vi.fn(),
}))

import InventoryPage from './InventoryPage.jsx'
import { adjustStock, listMovements } from '../services/inventory.js'
import { createProduct, listProducts } from '../services/products.js'

const inStockProduct = {
  id: 1,
  name: 'Solar Panel 400W',
  sku: 'SP-400',
  onHand: 10,
  reserved: 2,
  available: 8,
  lowStockThreshold: 5,
  isLowStock: false,
  unitCost: '120.00',
  unitPrice: '180.00',
  defaultWarrantyMonths: 12,
}

const lowStockProduct = {
  id: 2,
  name: 'Inverter 5kW',
  sku: 'INV-5K',
  onHand: 3,
  reserved: 1,
  available: 2,
  lowStockThreshold: 4,
  isLowStock: true,
  unitCost: '900.00',
  unitPrice: '1250.00',
  defaultWarrantyMonths: 24,
}

beforeEach(() => {
  vi.clearAllMocks()
  listMovements.mockResolvedValue({ items: [], total: 0 })
})

afterEach(() => {
  cleanup()
})

describe('inventory page', () => {
  it('renders products with API availability and low-stock badges', async () => {
    listProducts.mockResolvedValue({
      items: [inStockProduct, lowStockProduct],
      total: 2,
    })

    render(<InventoryPage />)

    expect(await screen.findByText('Solar Panel 400W')).toBeInTheDocument()
    expect(screen.getByText('Inverter 5kW')).toBeInTheDocument()

    const inStockRow = screen.getByText('Solar Panel 400W').closest('tr')
    const lowStockRow = screen.getByText('Inverter 5kW').closest('tr')

    expect(within(inStockRow).getByText('8')).toBeInTheDocument()
    expect(within(inStockRow).getByText('In stock')).toBeInTheDocument()
    expect(within(lowStockRow).getByText('Low stock')).toBeInTheDocument()

    expect(listProducts).toHaveBeenCalledWith({
      search: undefined,
      lowStock: undefined,
      page: 1,
      limit: 20,
    })
  })

  it('sends the search and low-stock filters to the API', async () => {
    listProducts.mockResolvedValue({ items: [inStockProduct], total: 1 })

    render(<InventoryPage />)

    await screen.findByText('Solar Panel 400W')

    fireEvent.change(screen.getByLabelText('Search products'), {
      target: { value: '  panel  ' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Search' }))

    await waitFor(() => {
      expect(listProducts).toHaveBeenLastCalledWith({
        search: 'panel',
        lowStock: undefined,
        page: 1,
        limit: 20,
      })
    })

    fireEvent.click(screen.getByLabelText('Low stock only'))

    await waitFor(() => {
      expect(listProducts).toHaveBeenLastCalledWith({
        search: 'panel',
        lowStock: true,
        page: 1,
        limit: 20,
      })
    })
  })

  it('validates required product fields before creating a product', async () => {
    listProducts.mockResolvedValue({ items: [], total: 0 })

    render(<InventoryPage />)

    await screen.findByText('No products yet')

    fireEvent.click(screen.getByRole('button', { name: 'New product' }))
    fireEvent.click(screen.getByRole('button', { name: 'Create product' }))

    expect(await screen.findByText('Name is required')).toBeInTheDocument()
    expect(screen.getByText('SKU is required')).toBeInTheDocument()
    expect(createProduct).not.toHaveBeenCalled()
  })

  it('cannot submit an adjustment without a reason', async () => {
    listProducts.mockResolvedValue({ items: [inStockProduct], total: 1 })

    render(<InventoryPage />)

    await screen.findByText('Solar Panel 400W')
    fireEvent.click(screen.getByRole('button', { name: 'Adjust stock for Solar Panel 400W' }))

    fireEvent.change(await screen.findByLabelText('Delta'), {
      target: { value: '2' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save adjustment' }))

    expect(await screen.findByText('Reason is required for an adjustment')).toBeInTheDocument()
    expect(adjustStock).not.toHaveBeenCalled()
  })

  it('shows a product movement history and its reasons', async () => {
    listProducts.mockResolvedValue({ items: [inStockProduct], total: 1 })
    listMovements.mockResolvedValue({
      items: [
        {
          id: 11,
          productId: 1,
          type: 'STOCK_IN',
          quantity: 5,
          reason: 'Delivery note 42',
          referenceType: 'MANUAL',
          referenceId: null,
          createdAt: '2026-12-02T10:00:00.000Z',
        },
      ],
      total: 1,
    })

    render(<InventoryPage />)

    await screen.findByText('Solar Panel 400W')
    fireEvent.click(screen.getByRole('button', { name: 'View movement history for Solar Panel 400W' }))

    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('Stock in')).toBeInTheDocument()
    expect(within(dialog).getByText('Delivery note 42')).toBeInTheDocument()
    expect(listMovements).toHaveBeenCalledWith({
      productId: 1,
      page: 1,
      limit: 10,
    })
  })

  it('shows an error state and retries the product request', async () => {
    listProducts.mockRejectedValue(new Error('Inventory service is offline'))

    render(<InventoryPage />)

    expect(await screen.findByRole('alert')).toHaveTextContent('Inventory service is offline')

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))

    await waitFor(() => {
      expect(listProducts).toHaveBeenCalledTimes(2)
    })
  })

  it('shows a success message and refreshes the list after creating a product', async () => {
    const created = {
      ...inStockProduct,
      id: 3,
      name: 'New Panel',
      sku: 'NP-1',
      onHand: 5,
      reserved: 0,
      available: 5,
      lowStockThreshold: 2,
      unitCost: '100.00',
      unitPrice: '150.00',
    }

    listProducts
      .mockResolvedValueOnce({ items: [], total: 0 })
      .mockResolvedValue({ items: [created], total: 1 })
    createProduct.mockResolvedValue(created)

    render(<InventoryPage />)

    await screen.findByText('No products yet')
    fireEvent.click(screen.getByRole('button', { name: 'Add your first product' }))

    fireEvent.change(await screen.findByLabelText('Name'), {
      target: { value: 'New Panel' },
    })
    fireEvent.change(screen.getByLabelText('SKU'), {
      target: { value: 'NP-1' },
    })
    fireEvent.change(screen.getByLabelText('Opening stock'), {
      target: { value: '5' },
    })
    fireEvent.change(screen.getByLabelText('Low-stock threshold'), {
      target: { value: '2' },
    })
    fireEvent.change(screen.getByLabelText('Unit cost'), {
      target: { value: '100.00' },
    })
    fireEvent.change(screen.getByLabelText('Unit price'), {
      target: { value: '150.00' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Create product' }))

    expect(await screen.findByText('"New Panel" was created.')).toBeInTheDocument()
    expect(createProduct).toHaveBeenCalledWith({
      name: 'New Panel',
      sku: 'NP-1',
      onHand: 5,
      lowStockThreshold: 2,
      unitCost: '100.00',
      unitPrice: '150.00',
      defaultWarrantyMonths: 12,
    })
    expect(await screen.findByText('New Panel')).toBeInTheDocument()
  })
})
