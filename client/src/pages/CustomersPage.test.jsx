import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../services/customers.js', () => ({
  createCustomer: vi.fn(),
  deleteCustomer: vi.fn(),
  getCustomer: vi.fn(),
  listCustomers: vi.fn(),
  updateCustomer: vi.fn(),
}))

import CustomersPage from './CustomersPage.jsx'
import {
  createCustomer,
  deleteCustomer,
  getCustomer,
  listCustomers,
  updateCustomer,
} from '../services/customers.js'

const alice = {
  id: 1,
  name: 'Alice Green',
  email: 'alice@example.com',
  phone: '555-0100',
  address: '12 Solar Way',
  quotationCount: 2,
  invoiceCount: 1,
  installationCount: 1,
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
}

const bob = {
  id: 2,
  name: 'Bob Watts',
  email: null,
  phone: null,
  address: '48 Panel Road',
  quotationCount: 0,
  invoiceCount: 0,
  installationCount: 0,
  createdAt: '2026-12-01T11:00:00.000Z',
  updatedAt: '2026-12-01T11:00:00.000Z',
}

beforeEach(() => {
  vi.clearAllMocks()
})

afterEach(() => {
  cleanup()
})

describe('customers page', () => {
  it('renders customers with their related document counts', async () => {
    listCustomers.mockResolvedValue({ items: [alice, bob], total: 2 })

    render(<CustomersPage />)

    expect(await screen.findByText('Alice Green')).toBeInTheDocument()
    expect(screen.getByText('Bob Watts')).toBeInTheDocument()

    const aliceRow = screen.getByText('Alice Green').closest('tr')
    const bobRow = screen.getByText('Bob Watts').closest('tr')

    expect(within(aliceRow).getByText('alice@example.com')).toBeInTheDocument()
    expect(within(aliceRow).getByText('2')).toBeInTheDocument()
    expect(within(aliceRow).getAllByText('1')).toHaveLength(2)
    expect(within(bobRow).getByText('No email')).toBeInTheDocument()
    expect(within(bobRow).getAllByText('0')).toHaveLength(3)

    expect(listCustomers).toHaveBeenCalledWith({
      search: undefined,
      page: 1,
      limit: 20,
    })
  })

  it('sends the trimmed search term to the API', async () => {
    listCustomers.mockResolvedValue({ items: [alice], total: 1 })

    render(<CustomersPage />)

    await screen.findByText('Alice Green')

    fireEvent.change(screen.getByLabelText('Search customers'), {
      target: { value: '  alice  ' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Search' }))

    await waitFor(() => {
      expect(listCustomers).toHaveBeenLastCalledWith({
        search: 'alice',
        page: 1,
        limit: 20,
      })
    })
  })

  it('validates required fields before creating a customer', async () => {
    listCustomers.mockResolvedValue({ items: [], total: 0 })

    render(<CustomersPage />)

    await screen.findByText('No customers yet')

    fireEvent.click(screen.getByRole('button', { name: 'New customer' }))
    fireEvent.click(screen.getByRole('button', { name: 'Create customer' }))

    expect(await screen.findByText('Name is required')).toBeInTheDocument()
    expect(screen.getByText('Address is required')).toBeInTheDocument()
    expect(createCustomer).not.toHaveBeenCalled()
  })

  it('creates a customer and refreshes the list', async () => {
    const created = {
      id: 3,
      name: 'Carol Sun',
      email: 'carol@example.com',
      phone: '555-0199',
      address: '1 Sun Street',
      quotationCount: 0,
      invoiceCount: 0,
      installationCount: 0,
      createdAt: '2026-12-02T09:00:00.000Z',
      updatedAt: '2026-12-02T09:00:00.000Z',
    }

    listCustomers
      .mockResolvedValueOnce({ items: [], total: 0 })
      .mockResolvedValue({ items: [created], total: 1 })
    createCustomer.mockResolvedValue(created)

    render(<CustomersPage />)

    await screen.findByText('No customers yet')
    fireEvent.click(screen.getByRole('button', { name: 'Add your first customer' }))

    fireEvent.change(await screen.findByLabelText('Name'), {
      target: { value: 'Carol Sun' },
    })
    fireEvent.change(screen.getByLabelText('Email'), {
      target: { value: 'carol@example.com' },
    })
    fireEvent.change(screen.getByLabelText('Phone'), {
      target: { value: '555-0199' },
    })
    fireEvent.change(screen.getByLabelText('Address'), {
      target: { value: '1 Sun Street' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Create customer' }))

    expect(await screen.findByText('"Carol Sun" was created.')).toBeInTheDocument()
    expect(createCustomer).toHaveBeenCalledWith({
      name: 'Carol Sun',
      email: 'carol@example.com',
      phone: '555-0199',
      address: '1 Sun Street',
    })
    expect(await screen.findByText('Carol Sun')).toBeInTheDocument()
  })

  it('validates an edit before saving and then updates the customer', async () => {
    listCustomers.mockResolvedValue({ items: [alice], total: 1 })
    updateCustomer.mockResolvedValue({ ...alice, name: 'Alice Updated' })

    render(<CustomersPage />)

    await screen.findByText('Alice Green')
    fireEvent.click(screen.getByRole('button', { name: 'Edit Alice Green' }))

    fireEvent.change(await screen.findByLabelText('Name'), {
      target: { value: '   ' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))

    expect(await screen.findByText('Name is required')).toBeInTheDocument()
    expect(updateCustomer).not.toHaveBeenCalled()

    fireEvent.change(screen.getByLabelText('Name'), {
      target: { value: 'Alice Updated' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))

    expect(await screen.findByText('"Alice Updated" was updated.')).toBeInTheDocument()
    expect(updateCustomer).toHaveBeenCalledWith(1, {
      name: 'Alice Updated',
      email: 'alice@example.com',
      phone: '555-0100',
      address: '12 Solar Way',
    })
  })

  it('clears optional contact fields when they are emptied', async () => {
    listCustomers.mockResolvedValue({ items: [alice], total: 1 })
    updateCustomer.mockResolvedValue({ ...alice, email: null, phone: null })

    render(<CustomersPage />)

    await screen.findByText('Alice Green')
    fireEvent.click(screen.getByRole('button', { name: 'Edit Alice Green' }))

    fireEvent.change(await screen.findByLabelText('Email'), {
      target: { value: '' },
    })
    fireEvent.change(screen.getByLabelText('Phone'), {
      target: { value: '' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))

    await waitFor(() => {
      expect(updateCustomer).toHaveBeenCalledWith(1, {
        name: 'Alice Green',
        email: null,
        phone: null,
        address: '12 Solar Way',
      })
    })
  })

  it('loads and displays related documents on the detail view', async () => {
    listCustomers.mockResolvedValue({ items: [alice], total: 1 })
    getCustomer.mockResolvedValue({
      ...alice,
      quotations: [
        {
          id: 10,
          number: 'QT-2026-0001',
          status: 'APPROVED',
          validUntil: '2026-12-31T00:00:00.000Z',
          createdAt: '2026-12-01T10:00:00.000Z',
        },
      ],
      invoices: [
        {
          id: 20,
          number: 'INV-2026-0001',
          status: 'PENDING',
          approvedAt: null,
          createdAt: '2026-12-01T12:00:00.000Z',
        },
      ],
      installations: [
        {
          id: 30,
          number: 'INS-0001',
          status: 'COMPLETED',
          scheduledFor: null,
          completedAt: '2026-12-02T08:00:00.000Z',
          createdAt: '2026-12-01T13:00:00.000Z',
        },
      ],
    })

    render(<CustomersPage />)

    await screen.findByText('Alice Green')
    fireEvent.click(screen.getByRole('button', { name: 'View Alice Green' }))

    const dialog = await screen.findByRole('dialog')

    await waitFor(() => {
      expect(getCustomer).toHaveBeenCalledWith(1)
    })

    expect(within(dialog).getByText('QT-2026-0001')).toBeInTheDocument()
    expect(within(dialog).getByText('INV-2026-0001')).toBeInTheDocument()
    expect(within(dialog).getByText('INS-0001')).toBeInTheDocument()
    expect(within(dialog).getByText('Approved')).toBeInTheDocument()
    expect(within(dialog).getByText('Pending')).toBeInTheDocument()
    expect(within(dialog).getByText('Completed')).toBeInTheDocument()
  })

  it('shows an error state and retries the customer request', async () => {
    listCustomers.mockRejectedValue(new Error('Customer service is offline'))

    render(<CustomersPage />)

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Customer service is offline',
    )

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))

    await waitFor(() => {
      expect(listCustomers).toHaveBeenCalledTimes(2)
    })
  })

  it('keeps a referenced customer and explains why deletion failed', async () => {
    listCustomers.mockResolvedValue({ items: [alice], total: 1 })
    deleteCustomer.mockRejectedValue(
      new Error(
        'Customer is referenced by existing records and cannot be deleted',
      ),
    )

    render(<CustomersPage />)

    await screen.findByText('Alice Green')
    fireEvent.click(screen.getByRole('button', { name: 'Delete Alice Green' }))

    const dialog = await screen.findByRole('dialog')
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Delete customer' }),
    )

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'referenced by existing records',
    )
    expect(deleteCustomer).toHaveBeenCalledWith(1)
    expect(screen.getByText('Alice Green')).toBeInTheDocument()
  })

  it('deletes an unreferenced customer after confirmation', async () => {
    listCustomers
      .mockResolvedValueOnce({ items: [alice], total: 1 })
      .mockResolvedValue({ items: [], total: 0 })
    deleteCustomer.mockResolvedValue({ message: 'Customer deleted' })

    render(<CustomersPage />)

    await screen.findByText('Alice Green')
    fireEvent.click(screen.getByRole('button', { name: 'Delete Alice Green' }))

    const dialog = await screen.findByRole('dialog')
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Delete customer' }),
    )

    expect(await screen.findByText('"Alice Green" was deleted.')).toBeInTheDocument()
    expect(await screen.findByText('No customers yet')).toBeInTheDocument()
    expect(deleteCustomer).toHaveBeenCalledWith(1)
  })
})
