import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'

import EmptyState from '../components/EmptyState.jsx'
import ErrorState from '../components/ErrorState.jsx'
import LoadingState from '../components/LoadingState.jsx'
import PageHeader from '../components/PageHeader.jsx'
import StatusBadge from '../components/StatusBadge.jsx'
import InstallationFormModal from '../components/installations/InstallationFormModal.jsx'
import {
  formatInstallationDate,
  installationStatusLabel,
  installationStatusTone,
  summarizeInstallation,
} from '../lib/installationForm.js'
import { listCustomers } from '../services/customers.js'
import { listInstallations } from '../services/installations.js'

const PAGE_SIZE = 20

const STATUS_OPTIONS = [
  { value: '', label: 'All statuses' },
  { value: 'PENDING', label: 'Pending' },
  { value: 'SCHEDULED', label: 'Scheduled' },
  { value: 'IN_PROGRESS', label: 'In progress' },
  { value: 'COMPLETED', label: 'Completed' },
  { value: 'CANCELLED', label: 'Cancelled' },
]

export default function InstallationsPage() {
  const [filters, setFilters] = useState({
    customerId: '',
    status: '',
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
  const [showCreate, setShowCreate] = useState(false)
  const [successMessage, setSuccessMessage] = useState('')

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

    async function loadInstallations() {
      setState((current) => ({ ...current, status: 'loading', error: '' }))

      try {
        const result = await listInstallations({
          customerId: filters.customerId || undefined,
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
            error:
              error?.message ||
              'Unable to load installations. Please try again.',
          })
        }
      }
    }

    loadInstallations()

    return () => {
      active = false
    }
  }, [filters, refreshKey])

  const totalPages = Math.max(1, Math.ceil(state.total / PAGE_SIZE))
  const hasFilters = Boolean(filters.customerId || filters.status)
  const refresh = () => setRefreshKey((key) => key + 1)

  function updateFilter(field, value) {
    setFilters((current) => ({ ...current, [field]: value, page: 1 }))
  }

  function clearFilters() {
    setFilters({ customerId: '', status: '', page: 1 })
  }

  function changePage(nextPage) {
    setFilters((current) => ({
      ...current,
      page: Math.min(Math.max(1, nextPage), totalPages),
    }))
  }

  function handleCreated(installation) {
    setSuccessMessage(
      `Installation ${installation.number} created and ready to schedule.`,
    )
    refresh()
  }

  return (
    <>
      <PageHeader
        actions={
          <button
            className="primary-button"
            onClick={() => setShowCreate(true)}
            type="button"
          >
            New installation
          </button>
        }
        description="Plan invoice-backed or standalone installations, then release, consume, and reconcile stock."
        eyebrow="Workspace"
        title="Installations"
      />

      {successMessage ? (
        <div className="success-banner" role="status">
          <span>{successMessage}</span>
          <button
            aria-label="Dismiss notification"
            className="success-dismiss"
            onClick={() => setSuccessMessage('')}
            type="button"
          >
            ×
          </button>
        </div>
      ) : null}

      <section
        className="panel inventory-toolbar"
        aria-label="Installation filters"
      >
        <div className="toolbar-form">
          <label className="form-field installation-customer-filter">
            <span>Customer</span>
            <select
              name="customerId"
              onChange={(event) =>
                updateFilter('customerId', event.target.value)
              }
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
          <label className="form-field installation-status-filter">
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
          {hasFilters ? (
            <button className="text-button" onClick={clearFilters} type="button">
              Clear
            </button>
          ) : null}
        </div>
      </section>

      <section className="panel" aria-busy={state.status === 'loading'}>
        {state.status === 'loading' ? (
          <LoadingState message="Loading installations…" />
        ) : null}

        {state.status === 'error' ? (
          <ErrorState
            message={state.error}
            onRetry={refresh}
            title="Installations unavailable"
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
                <button
                  className="primary-button inline-button"
                  onClick={() => setShowCreate(true)}
                  type="button"
                >
                  New installation
                </button>
              )
            }
            message={
              hasFilters
                ? 'No installations match the current customer and status filters.'
                : 'Create an installation from an invoice or for standalone stock.'
            }
            title={
              hasFilters ? 'No matching installations' : 'No installations yet'
            }
          />
        ) : null}

        {state.status === 'ready' && state.items.length > 0 ? (
          <>
            <div className="table-scroll">
              <table className="data-table installations-table">
                <caption className="sr-only">
                  Installations, their source, status, and stock progress
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Installation</th>
                    <th scope="col">Customer</th>
                    <th scope="col">Source</th>
                    <th scope="col">Status</th>
                    <th scope="col">Scheduled</th>
                    <th scope="col" className="numeric">Planned</th>
                    <th scope="col" className="numeric">Released</th>
                    <th scope="col" className="numeric">Outstanding</th>
                    <th scope="col">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {state.items.map((installation) => {
                    const summary = summarizeInstallation(installation)

                    return (
                      <tr key={installation.id}>
                        <td>
                          <div className="table-product">
                            <strong>{installation.number}</strong>
                            <span>
                              {installation.items?.length ?? 0} line(s)
                            </span>
                          </div>
                        </td>
                        <td>{installation.customer?.name ?? '—'}</td>
                        <td>
                          {installation.invoice ? (
                            <span className="installation-source">
                              {installation.invoice.number}
                            </span>
                          ) : (
                            <StatusBadge tone="info">Standalone</StatusBadge>
                          )}
                        </td>
                        <td>
                          <StatusBadge
                            tone={installationStatusTone(installation.status)}
                          >
                            {installationStatusLabel(installation.status)}
                          </StatusBadge>
                        </td>
                        <td>{formatInstallationDate(installation.scheduledFor)}</td>
                        <td className="numeric">{summary.quantity}</td>
                        <td className="numeric">{summary.released}</td>
                        <td className="numeric">
                          {summary.outstanding > 0 ? (
                            <StatusBadge tone="warning">
                              {summary.outstanding}
                            </StatusBadge>
                          ) : (
                            summary.outstanding
                          )}
                        </td>
                        <td>
                          <div className="table-actions">
                            <Link
                              aria-label={`View installation ${installation.number}`}
                              className="table-button"
                              to={`/installations/${installation.id}`}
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
                {state.total === 1 ? 'installation' : 'installations'}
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

      {showCreate ? (
        <InstallationFormModal
          onClose={() => setShowCreate(false)}
          onCreated={handleCreated}
        />
      ) : null}
    </>
  )
}
