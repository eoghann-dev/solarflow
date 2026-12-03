import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'

import EmptyState from '../components/EmptyState.jsx'
import ErrorState from '../components/ErrorState.jsx'
import LoadingState from '../components/LoadingState.jsx'
import PageHeader from '../components/PageHeader.jsx'
import StatusBadge from '../components/StatusBadge.jsx'
import {
  formatInvoiceDate,
  formatMoney,
  invoiceStatusLabel,
  invoiceStatusTone,
  summarizeReservation,
} from '../lib/invoiceForm.js'
import { listCustomers } from '../services/customers.js'
import { listInvoices } from '../services/invoices.js'

const PAGE_SIZE = 20

const STATUS_OPTIONS = [
  { value: '', label: 'All statuses' },
  { value: 'PENDING', label: 'Pending' },
  { value: 'APPROVED', label: 'Approved' },
  { value: 'VOID', label: 'Void' },
]

const SHORTAGE_OPTIONS = [
  { value: '', label: 'Any shortage state' },
  { value: 'true', label: 'Shortage only' },
  { value: 'false', label: 'No shortage' },
]

export default function InvoicesPage() {
  const [filters, setFilters] = useState({
    customerId: '',
    status: '',
    shortage: '',
    page: 1,
  })
  const [refreshKey, setRefreshKey] = useState(0)
  const [state, setState] = useState({
    status: 'loading',
    items: [],
    total: 0,
    error: '',
  })
  const [customers, setCustomers] = useState([])

  useEffect(() => {
    let active = true

    async function loadCustomers() {
      try {
        const result = await listCustomers({ page: 1, limit: 100 })

        if (active) {
          setCustomers(result?.items ?? [])
        }
      } catch {
        if (active) {
          setCustomers([])
        }
      }
    }

    loadCustomers()

    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    let active = true

    async function loadInvoices() {
      setState((current) => ({ ...current, status: 'loading', error: '' }))

      try {
        const result = await listInvoices({
          customerId: filters.customerId || undefined,
          status: filters.status || undefined,
          shortage: filters.shortage || undefined,
          page: filters.page,
          limit: PAGE_SIZE,
        })

        if (active) {
          setState({
            status: 'ready',
            items: result?.items ?? [],
            total: result?.total ?? 0,
            error: '',
          })
        }
      } catch (error) {
        if (active) {
          setState({
            status: 'error',
            items: [],
            total: 0,
            error: error?.message || 'Unable to load invoices. Please try again.',
          })
        }
      }
    }

    loadInvoices()

    return () => {
      active = false
    }
  }, [filters, refreshKey])

  const totalPages = Math.max(1, Math.ceil(state.total / PAGE_SIZE))
  const hasFilters = Boolean(
    filters.customerId || filters.status || filters.shortage,
  )
  const refresh = () => setRefreshKey((key) => key + 1)

  function updateFilter(field, value) {
    setFilters((current) => ({ ...current, [field]: value, page: 1 }))
  }

  function clearFilters() {
    setFilters({ customerId: '', status: '', shortage: '', page: 1 })
  }

  function changePage(nextPage) {
    setFilters((current) => ({
      ...current,
      page: Math.min(Math.max(1, nextPage), totalPages),
    }))
  }

  return (
    <>
      <PageHeader
        description="Invoices are created from approved quotations and become read-only once issued."
        eyebrow="Workspace"
        title="Invoices"
      />

      <section className="panel inventory-toolbar" aria-label="Invoice filters">
        <div className="toolbar-form">
          <label className="form-field invoice-customer-filter">
            <span>Customer</span>
            <select
              name="customerId"
              onChange={(event) => updateFilter('customerId', event.target.value)}
              value={filters.customerId}
            >
              <option value="">All customers</option>
              {customers.map((customer) => (
                <option key={customer.id} value={customer.id}>
                  {customer.name}
                </option>
              ))}
            </select>
          </label>
          <label className="form-field invoice-status-filter">
            <span>Status</span>
            <select
              name="status"
              onChange={(event) => updateFilter('status', event.target.value)}
              value={filters.status}
            >
              {STATUS_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          <label className="form-field invoice-shortage-filter">
            <span>Shortage</span>
            <select
              name="shortage"
              onChange={(event) => updateFilter('shortage', event.target.value)}
              value={filters.shortage}
            >
              {SHORTAGE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          {hasFilters ? (
            <button className="text-button" onClick={clearFilters} type="button">
              Clear
            </button>
          ) : null}
        </div>
      </section>

      <section className="panel" aria-busy={state.status === 'loading'}>
        {state.status === 'loading' ? (
          <LoadingState message="Loading invoices…" />
        ) : null}

        {state.status === 'error' ? (
          <ErrorState
            message={state.error}
            onRetry={refresh}
            title="Invoices unavailable"
          />
        ) : null}

        {state.status === 'ready' && state.items.length === 0 ? (
          <EmptyState
            action={
              hasFilters ? (
                <button
                  className="secondary-button inline-button"
                  onClick={clearFilters}
                  type="button"
                >
                  Clear filters
                </button>
              ) : (
                <Link className="secondary-button inline-button" to="/quotations">
                  Go to quotations
                </Link>
              )
            }
            message={
              hasFilters
                ? 'No invoices match the current customer, status, and shortage filters.'
                : 'Convert an approved quotation to create your first invoice.'
            }
            title={hasFilters ? 'No matching invoices' : 'No invoices yet'}
          />
        ) : null}

        {state.status === 'ready' && state.items.length > 0 ? (
          <>
            <div className="table-scroll">
              <table className="data-table invoices-table">
                <caption className="sr-only">Issued invoices and their status</caption>
                <thead>
                  <tr>
                    <th scope="col">Invoice</th>
                    <th scope="col">Customer</th>
                    <th scope="col">Status</th>
                    <th scope="col">Shortage</th>
                    <th scope="col" className="numeric">Reserved</th>
                    <th scope="col" className="numeric">Total</th>
                    <th scope="col">Created</th>
                    <th scope="col">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {state.items.map((invoice) => {
                    const reservation = summarizeReservation(invoice)

                    return (
                      <tr key={invoice.id}>
                        <td>
                          <div className="table-product">
                            <strong>{invoice.number}</strong>
                            <span>
                              {invoice.quotationNumber
                                ? `From ${invoice.quotationNumber}`
                                : 'Direct invoice'}
                            </span>
                          </div>
                        </td>
                        <td>{invoice.customer?.name ?? '—'}</td>
                        <td>
                          <StatusBadge tone={invoiceStatusTone(invoice.status)}>
                            {invoiceStatusLabel(invoice.status)}
                          </StatusBadge>
                        </td>
                        <td>
                          {invoice.hasShortage ? (
                            <StatusBadge tone="danger">Shortage</StatusBadge>
                          ) : invoice.status === 'APPROVED' ? (
                            <StatusBadge tone="success">Reserved</StatusBadge>
                          ) : (
                            <span className="muted">—</span>
                          )}
                        </td>
                        <td className="numeric">
                          {reservation.reserved} / {reservation.quantity}
                        </td>
                        <td className="numeric">{formatMoney(invoice.total)}</td>
                        <td>{formatInvoiceDate(invoice.createdAt)}</td>
                        <td>
                          <div className="table-actions">
                            <Link
                              aria-label={`View invoice ${invoice.number}`}
                              className="table-button"
                              to={`/invoices/${invoice.id}`}
                            >
                              View
                            </Link>
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>

            <div className="pagination">
              <p className="pagination-info">
                Page {filters.page} of {totalPages} · {state.total}{' '}
                {state.total === 1 ? 'invoice' : 'invoices'}
              </p>
              <div className="pagination-actions">
                <button
                  className="secondary-button"
                  disabled={filters.page <= 1}
                  onClick={() => changePage(filters.page - 1)}
                  type="button"
                >
                  Previous
                </button>
                <button
                  className="secondary-button"
                  disabled={filters.page >= totalPages}
                  onClick={() => changePage(filters.page + 1)}
                  type="button"
                >
                  Next
                </button>
              </div>
            </div>
          </>
        ) : null}
      </section>
    </>
  )
}
