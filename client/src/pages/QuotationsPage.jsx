import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'

import EmptyState from '../components/EmptyState.jsx'
import ErrorState from '../components/ErrorState.jsx'
import LoadingState from '../components/LoadingState.jsx'
import PageHeader from '../components/PageHeader.jsx'
import StatusBadge from '../components/StatusBadge.jsx'
import {
  formatMoney,
  formatQuotationDate,
  isQuotationExpired,
  quotationStatusLabel,
  quotationStatusTone,
} from '../lib/quotationForm.js'
import { listQuotations } from '../services/quotations.js'

const PAGE_SIZE = 20

const STATUS_OPTIONS = [
  { value: '', label: 'All statuses' },
  { value: 'DRAFT', label: 'Draft' },
  { value: 'APPROVED', label: 'Approved' },
  { value: 'REJECTED', label: 'Rejected' },
  { value: 'CONVERTED', label: 'Converted' },
]

export default function QuotationsPage() {
  const [searchInput, setSearchInput] = useState('')
  const [filters, setFilters] = useState({ search: '', status: '', page: 1 })
  const [refreshKey, setRefreshKey] = useState(0)
  const [state, setState] = useState({
    status: 'loading',
    items: [],
    total: 0,
    error: '',
  })

  useEffect(() => {
    let active = true

    async function loadQuotations() {
      setState((current) => ({ ...current, status: 'loading', error: '' }))

      try {
        const result = await listQuotations({
          search: filters.search || undefined,
          status: filters.status || undefined,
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
            error: error?.message || 'Unable to load quotations. Please try again.',
          })
        }
      }
    }

    loadQuotations()

    return () => {
      active = false
    }
  }, [filters, refreshKey])

  const totalPages = Math.max(1, Math.ceil(state.total / PAGE_SIZE))
  const hasFilters = Boolean(filters.search) || Boolean(filters.status)
  const refresh = () => setRefreshKey((key) => key + 1)

  function handleSearchSubmit(event) {
    event.preventDefault()
    setFilters((current) => ({
      ...current,
      search: searchInput.trim(),
      page: 1,
    }))
  }

  function handleStatusChange(event) {
    setFilters((current) => ({
      ...current,
      status: event.target.value,
      page: 1,
    }))
  }

  function clearFilters() {
    setSearchInput('')
    setFilters({ search: '', status: '', page: 1 })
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
        actions={
          <Link className="primary-button" to="/quotations/new">
            New quotation
          </Link>
        }
        description="Build, approve, renew, and convert customer quotations."
        eyebrow="Workspace"
        title="Quotations"
      />

      <section className="panel inventory-toolbar" aria-label="Quotation filters">
        <form className="toolbar-form" onSubmit={handleSearchSubmit}>
          <label className="form-field search-field">
            <span>Search quotations</span>
            <input
              name="search"
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder="Search by number or customer"
              type="search"
              value={searchInput}
            />
          </label>
          <label className="form-field quotation-status-filter">
            <span>Status</span>
            <select
              name="status"
              onChange={handleStatusChange}
              value={filters.status}
            >
              {STATUS_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          <button className="secondary-button" type="submit">
            Search
          </button>
          {hasFilters ? (
            <button className="text-button" onClick={clearFilters} type="button">
              Clear
            </button>
          ) : null}
        </form>
      </section>

      <section className="panel" aria-busy={state.status === 'loading'}>
        {state.status === 'loading' ? (
          <LoadingState message="Loading quotations…" />
        ) : null}

        {state.status === 'error' ? (
          <ErrorState
            message={state.error}
            onRetry={refresh}
            title="Quotations unavailable"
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
                <Link
                  className="secondary-button inline-button"
                  to="/quotations/new"
                >
                  Create your first quotation
                </Link>
              )
            }
            message={
              hasFilters
                ? 'No quotations match the current search and status filter.'
                : 'Create a quotation for a customer to start the approval workflow.'
            }
            title={hasFilters ? 'No matching quotations' : 'No quotations yet'}
          />
        ) : null}

        {state.status === 'ready' && state.items.length > 0 ? (
          <>
            <div className="table-scroll">
              <table className="data-table quotations-table">
                <caption className="sr-only">Quotations and their status</caption>
                <thead>
                  <tr>
                    <th scope="col">Quotation</th>
                    <th scope="col">Customer</th>
                    <th scope="col">Status</th>
                    <th scope="col">Valid until</th>
                    <th scope="col" className="numeric">Items</th>
                    <th scope="col" className="numeric">Total</th>
                    <th scope="col">Created</th>
                    <th scope="col">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {state.items.map((quotation) => {
                    const expired = isQuotationExpired(quotation)

                    return (
                      <tr key={quotation.id}>
                        <td>
                          <div className="table-product">
                            <strong>{quotation.number}</strong>
                            <span>{quotation.itemCount ?? quotation.items?.length ?? 0} lines</span>
                          </div>
                        </td>
                        <td>{quotation.customer?.name ?? '—'}</td>
                        <td>
                          <StatusBadge tone={quotationStatusTone(quotation.status)}>
                            {quotationStatusLabel(quotation.status)}
                          </StatusBadge>
                        </td>
                        <td>
                          <div className="quotation-expiry-cell">
                            <span>{formatQuotationDate(quotation.validUntil)}</span>
                            {expired ? (
                              <StatusBadge tone="danger">Expired</StatusBadge>
                            ) : null}
                          </div>
                        </td>
                        <td className="numeric">{quotation.itemCount ?? 0}</td>
                        <td className="numeric">{formatMoney(quotation.total)}</td>
                        <td>{formatQuotationDate(quotation.createdAt)}</td>
                        <td>
                          <div className="table-actions">
                            <Link
                              aria-label={`View quotation ${quotation.number}`}
                              className="table-button"
                              to={`/quotations/${quotation.id}`}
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
                {state.total === 1 ? 'quotation' : 'quotations'}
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
