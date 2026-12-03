import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'

import EmptyState from '../components/EmptyState.jsx'
import ErrorState from '../components/ErrorState.jsx'
import LoadingState from '../components/LoadingState.jsx'
import PageHeader from '../components/PageHeader.jsx'
import StatusBadge from '../components/StatusBadge.jsx'
import WarrantyEditModal from '../components/warranties/WarrantyEditModal.jsx'
import {
  formatWarrantyDate,
  isAlertStatus,
  warrantyStatusLabel,
  warrantyStatusTone,
} from '../lib/warrantyForm.js'
import {
  listWarranties,
  listWarrantyAlerts,
  updateWarranty,
} from '../services/warranties.js'

const PAGE_SIZE = 20

const STATUS_OPTIONS = [
  { value: '', label: 'All statuses' },
  { value: 'ACTIVE', label: 'Active' },
  { value: 'EXPIRING_SOON', label: 'Expiring soon' },
  { value: 'EXPIRED', label: 'Expired' },
]

export default function WarrantiesPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const alertsOnly = searchParams.get('alerts') === '1'
  const [filters, setFilters] = useState({
    status: searchParams.get('status') ?? '',
    page: 1,
  })
  const [refreshKey, setRefreshKey] = useState(0)
  const [state, setState] = useState({
    status: 'loading',
    items: [],
    total: 0,
    error: '',
  })
  const [editing, setEditing] = useState(null)
  const [successMessage, setSuccessMessage] = useState('')

  useEffect(() => {
    let active = true

    async function loadWarranties() {
      setState((current) => ({ ...current, status: 'loading', error: '' }))

      try {
        const result = alertsOnly
          ? await listWarrantyAlerts({ page: filters.page, limit: PAGE_SIZE })
          : await listWarranties({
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
              'Unable to load warranties. Please try again.',
          })
        }
      }
    }

    loadWarranties()

    return () => {
      active = false
    }
  }, [alertsOnly, filters, refreshKey])

  const totalPages = Math.max(1, Math.ceil(state.total / PAGE_SIZE))
  const hasFilters = Boolean(filters.status)
  const refresh = () => setRefreshKey((key) => key + 1)

  function updateFilter(field, value) {
    setFilters((current) => ({ ...current, [field]: value, page: 1 }))
  }

  function clearFilters() {
    setFilters({ status: '', page: 1 })

    if (alertsOnly) {
      setSearchParams({})
    }
  }

  function showAllWarranties() {
    setSearchParams({})
    setFilters({ status: '', page: 1 })
  }

  function changePage(nextPage) {
    setFilters((current) => ({
      ...current,
      page: Math.min(Math.max(1, nextPage), totalPages),
    }))
  }

  function applyUpdatedWarranty(updated) {
    setSuccessMessage(
      `Warranty ${updated.id} updated. New expiry: ${formatWarrantyDate(
        updated.expiresAt,
      )}.`,
    )

    setState((current) => {
      const matchesMode = alertsOnly
        ? isAlertStatus(updated.status)
        : !filters.status || filters.status === updated.status

      if (!matchesMode) {
        return {
          ...current,
          items: current.items.filter((item) => item.id !== updated.id),
          total: Math.max(0, current.total - 1),
        }
      }

      return {
        ...current,
        items: current.items.map((item) =>
          item.id === updated.id ? updated : item,
        ),
      }
    })
  }

  async function handleEditSubmit(payload) {
    const updated = await updateWarranty(editing.id, payload)
    applyUpdatedWarranty(updated)
  }

  return (
    <>
      <PageHeader
        description="Warranties are generated when installations complete. Track expiry, record serial numbers, and adjust coverage."
        eyebrow="Workspace"
        title="Warranties"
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

      {alertsOnly ? (
        <div className="warranty-alert-banner" role="status">
          <div>
            <strong>Warranty alerts</strong>
            <p>
              Showing warranties that are expiring soon or already expired,
              soonest expiry first.
            </p>
          </div>
          <button
            className="secondary-button"
            onClick={showAllWarranties}
            type="button"
          >
            Show all warranties
          </button>
        </div>
      ) : null}

      <section className="panel inventory-toolbar" aria-label="Warranty filters">
        <div className="toolbar-form">
          {alertsOnly ? (
            <span className="warranty-alert-chip">Alerts only</span>
          ) : (
            <label className="form-field warranty-status-filter">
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
          )}
          {hasFilters || alertsOnly ? (
            <button className="text-button" onClick={clearFilters} type="button">
              Clear
            </button>
          ) : null}
        </div>
      </section>

      <section className="panel" aria-busy={state.status === 'loading'}>
        {state.status === 'loading' ? (
          <LoadingState message="Loading warranties…" />
        ) : null}

        {state.status === 'error' ? (
          <ErrorState
            message={state.error}
            onRetry={refresh}
            title="Warranties unavailable"
          />
        ) : null}

        {state.status === 'ready' && state.items.length === 0 ? (
          <EmptyState
            action={
              alertsOnly || hasFilters ? (
                <button
                  className="secondary-button inline-button"
                  onClick={clearFilters}
                  type="button"
                >
                  Show all warranties
                </button>
              ) : (
                <Link
                  className="secondary-button inline-button"
                  to="/installations"
                >
                  Go to installations
                </Link>
              )
            }
            message={
              alertsOnly
                ? 'No warranties are expiring soon or expired right now.'
                : hasFilters
                  ? 'No warranties match the current status filter.'
                  : 'Complete an installation to generate warranties automatically.'
            }
            title={
              alertsOnly
                ? 'No warranty alerts'
                : hasFilters
                  ? 'No matching warranties'
                  : 'No warranties yet'
            }
          />
        ) : null}

        {state.status === 'ready' && state.items.length > 0 ? (
          <>
            <div className="table-scroll">
              <table className="data-table warranties-table">
                <caption className="sr-only">
                  Warranties, their product, customer, coverage dates, and
                  computed status
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Product</th>
                    <th scope="col">Customer</th>
                    <th scope="col">Installation</th>
                    <th scope="col" className="numeric">Qty</th>
                    <th scope="col">Serial</th>
                    <th scope="col">Starts</th>
                    <th scope="col" className="numeric">Duration</th>
                    <th scope="col">Expires</th>
                    <th scope="col">Status</th>
                    <th scope="col">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {state.items.map((warranty) => (
                    <tr key={warranty.id}>
                      <td>
                        <div className="table-product">
                          <strong>
                            {warranty.product?.name ??
                              `Product ${warranty.productId}`}
                          </strong>
                          <span>{warranty.product?.sku ?? '—'}</span>
                        </div>
                      </td>
                      <td>
                        {warranty.installation?.customer?.name ?? '—'}
                      </td>
                      <td>
                        {warranty.installation ? (
                          <Link
                            className="text-link"
                            to={`/installations/${warranty.installationId}`}
                          >
                            {warranty.installation.number}
                          </Link>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="numeric">{warranty.quantity}</td>
                      <td>{warranty.serialNumber ?? '—'}</td>
                      <td>{formatWarrantyDate(warranty.startDate)}</td>
                      <td className="numeric">
                        {warranty.durationMonths} months
                      </td>
                      <td>{formatWarrantyDate(warranty.expiresAt)}</td>
                      <td>
                        <StatusBadge tone={warrantyStatusTone(warranty.status)}>
                          {warrantyStatusLabel(warranty.status)}
                        </StatusBadge>
                      </td>
                      <td>
                        <div className="table-actions">
                          <button
                            aria-label={`Edit warranty ${warranty.id}`}
                            className="table-button"
                            onClick={() => setEditing(warranty)}
                            type="button"
                          >
                            Edit
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="pagination">
              <p className="pagination-info">
                Page {filters.page} of {totalPages} · {state.total}{' '}
                {state.total === 1 ? 'warranty' : 'warranties'}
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

      {editing ? (
        <WarrantyEditModal
          onClose={() => setEditing(null)}
          onSubmit={handleEditSubmit}
          warranty={editing}
        />
      ) : null}
    </>
  )
}
