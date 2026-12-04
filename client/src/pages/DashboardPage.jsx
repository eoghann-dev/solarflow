import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'

import EmptyState from '../components/EmptyState.jsx'
import ErrorState from '../components/ErrorState.jsx'
import LoadingState from '../components/LoadingState.jsx'
import PageHeader from '../components/PageHeader.jsx'
import StatusBadge from '../components/StatusBadge.jsx'
import { useAuth } from '../app/useAuth.js'
import {
  activityEntityLink,
  activityTypeLabel,
  activityTypeTone,
  formatDashboardTimestamp,
} from '../lib/dashboardForm.js'
import { formatMoney } from '../lib/invoiceForm.js'
import {
  formatWarrantyDate,
  warrantyStatusLabel,
  warrantyStatusTone,
} from '../lib/warrantyForm.js'
import { getDashboardSummary } from '../services/dashboard.js'
import { listAlerts } from '../services/inventory.js'
import { listProducts } from '../services/products.js'
import { listWarrantyAlerts } from '../services/warranties.js'

const ACTIVITY_LIMIT = 10
const OVERVIEW_LIMIT = 5
const ALERT_PREVIEW_LIMIT = 5

function alertTone(count, activeTone) {
  return Number(count ?? 0) > 0 ? activeTone : 'success'
}

export default function DashboardPage() {
  const { user } = useAuth()
  const [refreshKey, setRefreshKey] = useState(0)
  const [state, setState] = useState({
    status: 'loading',
    data: null,
    error: '',
    refreshing: false,
  })

  useEffect(() => {
    let active = true

    async function loadDashboard() {
      setState((current) => ({
        ...current,
        status: current.data ? current.status : 'loading',
        error: '',
        refreshing: Boolean(current.data),
      }))

      try {
        const [summary, products, lowStock, warranties] = await Promise.all([
          getDashboardSummary({ limit: ACTIVITY_LIMIT }),
          listProducts({ page: 1, limit: OVERVIEW_LIMIT }),
          listAlerts(),
          listWarrantyAlerts({ page: 1, limit: ALERT_PREVIEW_LIMIT }),
        ])

        if (!active) return

        setState({
          status: 'ready',
          data: { summary, products, lowStock, warranties },
          error: '',
          refreshing: false,
        })
      } catch (error) {
        if (!active) return

        const message =
          error?.message || 'Unable to load the dashboard. Please try again.'

        setState((current) =>
          current.data
            ? { ...current, refreshing: false, error: message }
            : { status: 'error', data: null, error: message, refreshing: false },
        )
      }
    }

    loadDashboard()

    return () => {
      active = false
    }
  }, [refreshKey])

  const refresh = () => setRefreshKey((key) => key + 1)

  const summary = state.data?.summary ?? {}
  const overviewItems = state.data?.products?.items ?? []
  const overviewTotal = Number(
    state.data?.products?.total ?? overviewItems.length,
  )
  const lowStockItems = state.data?.lowStock?.items ?? []
  const lowStockTotal = Number(
    state.data?.lowStock?.total ?? lowStockItems.length,
  )
  const warrantyItems = state.data?.warranties?.items ?? []
  const warrantyTotal = Number(
    state.data?.warranties?.total ?? warrantyItems.length,
  )
  const recentActivity = Array.isArray(summary.recentActivity)
    ? summary.recentActivity
    : []

  const lowStockPreview = lowStockItems.slice(0, ALERT_PREVIEW_LIMIT)
  const warrantyPreview = warrantyItems.slice(0, ALERT_PREVIEW_LIMIT)

  const summaryCards = [
    {
      key: 'inventory-value',
      label: 'Inventory value',
      value: formatMoney(summary.inventoryValue),
      hint: 'On-hand stock at unit cost',
      to: '/inventory',
      tone: 'brand',
    },
    {
      key: 'low-stock',
      label: 'Low-stock products',
      value: summary.lowStockCount ?? 0,
      hint: 'At or below their threshold',
      to: '/inventory',
      tone: alertTone(summary.lowStockCount, 'danger'),
    },
    {
      key: 'installations',
      label: 'Active installations',
      value: summary.activeInstallations ?? 0,
      hint: 'Pending, scheduled, or in progress',
      to: '/installations',
      tone: 'info',
    },
    {
      key: 'quotations',
      label: 'Pending quotations',
      value: summary.pendingQuotations ?? 0,
      hint: 'Draft or approved, awaiting action',
      to: '/quotations',
      tone: 'info',
    },
    {
      key: 'shortages',
      label: 'Invoice shortages',
      value: summary.invoiceShortages ?? 0,
      hint: 'Approved invoices with unmet demand',
      to: '/invoices',
      tone: alertTone(summary.invoiceShortages, 'danger'),
    },
    {
      key: 'warranties',
      label: 'Warranty alerts',
      value: summary.expiringWarranties ?? 0,
      hint: 'Expiring soon or already expired',
      to: '/warranties?alerts=1',
      tone: alertTone(summary.expiringWarranties, 'warning'),
    },
  ]

  return (
    <>
      <PageHeader
        actions={
          <button
            className="secondary-button"
            disabled={state.refreshing}
            onClick={refresh}
            type="button"
          >
            {state.refreshing ? 'Refreshing…' : 'Refresh'}
          </button>
        }
        description="A live view of stock, documents, installations, and warranties."
        eyebrow={new Date().toLocaleDateString(undefined, {
          weekday: 'long',
          month: 'long',
          day: 'numeric',
          year: 'numeric',
        })}
        title={`Welcome back, ${user?.username ?? 'Administrator'}`}
      />

      {state.error && state.data ? (
        <div className="dashboard-refresh-error" role="alert">
          <span>{state.error}</span>
          <button className="text-button" onClick={refresh} type="button">
            Try again
          </button>
        </div>
      ) : null}

      {state.status === 'loading' ? (
        <section className="panel">
          <LoadingState message="Loading your dashboard…" />
        </section>
      ) : null}

      {state.status === 'error' ? (
        <section className="panel">
          <ErrorState
            message={state.error}
            onRetry={refresh}
            title="Dashboard unavailable"
          />
        </section>
      ) : null}

      {state.status === 'ready' ? (
        <>
          <section aria-label="Business summary" className="dashboard-summary">
            <div className="dashboard-summary-grid">
              {summaryCards.map((card) => (
                <Link
                  className={`summary-card summary-card-${card.tone}`}
                  key={card.key}
                  to={card.to}
                >
                  <span className="summary-card-label">{card.label}</span>
                  <strong className="summary-card-value">{card.value}</strong>
                  <span className="summary-card-hint">{card.hint}</span>
                </Link>
              ))}
            </div>
          </section>

          <div className="dashboard-columns">
            <section
              aria-labelledby="dashboard-inventory-heading"
              className="panel dashboard-panel"
            >
              <div className="dashboard-panel-header">
                <div>
                  <h2 id="dashboard-inventory-heading">Inventory overview</h2>
                  <p>Current stock across your product catalogue.</p>
                </div>
                <Link className="text-link" to="/inventory">
                  View inventory
                </Link>
              </div>

              {overviewItems.length === 0 ? (
                <EmptyState
                  action={
                    <Link
                      className="secondary-button inline-button"
                      to="/inventory"
                    >
                      Go to inventory
                    </Link>
                  }
                  message="Create a product to start receiving and tracking stock."
                  title="No products yet"
                />
              ) : (
                <>
                  <div className="table-scroll">
                    <table className="data-table dashboard-inventory-table">
                      <caption className="sr-only">
                        Inventory overview with on-hand and available stock
                      </caption>
                      <thead>
                        <tr>
                          <th scope="col">Product</th>
                          <th className="numeric" scope="col">
                            On hand
                          </th>
                          <th className="numeric" scope="col">
                            Available
                          </th>
                          <th scope="col">Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {overviewItems.map((product) => (
                          <tr key={product.id}>
                            <td>
                              <div className="table-product">
                                <strong>{product.name}</strong>
                                <span>{product.sku ?? '—'}</span>
                              </div>
                            </td>
                            <td className="numeric">{product.onHand}</td>
                            <td className="numeric available-cell">
                              {product.available}
                            </td>
                            <td>
                              <StatusBadge
                                tone={
                                  product.isLowStock ? 'danger' : 'success'
                                }
                              >
                                {product.isLowStock ? 'Low stock' : 'In stock'}
                              </StatusBadge>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {overviewTotal > overviewItems.length ? (
                    <p className="dashboard-panel-footer">
                      <Link className="text-link" to="/inventory">
                        View all {overviewTotal} products
                      </Link>
                    </p>
                  ) : null}
                </>
              )}
            </section>

            <section
              aria-labelledby="dashboard-low-stock-heading"
              className="panel dashboard-panel"
            >
              <div className="dashboard-panel-header">
                <div>
                  <h2 id="dashboard-low-stock-heading">Low-stock alerts</h2>
                  <p>Products that need replenishing.</p>
                </div>
                <Link className="text-link" to="/inventory">
                  View inventory
                </Link>
              </div>

              {lowStockPreview.length === 0 ? (
                <EmptyState
                  message="Products at or below their reorder threshold will appear here."
                  title="No low-stock alerts"
                />
              ) : (
                <>
                  <ul className="dashboard-list">
                    {lowStockPreview.map((product) => (
                      <li className="dashboard-list-item" key={product.id}>
                        <div className="dashboard-list-main">
                          <strong>{product.name}</strong>
                          <span>{product.sku ?? '—'}</span>
                        </div>
                        <div className="dashboard-list-meta">
                          <span className="dashboard-quantity">
                            {product.available} available
                          </span>
                          <span className="dashboard-detail">
                            Reorder at {product.lowStockThreshold}
                          </span>
                          <StatusBadge tone="danger">Low stock</StatusBadge>
                        </div>
                      </li>
                    ))}
                  </ul>

                  {lowStockTotal > lowStockPreview.length ? (
                    <p className="dashboard-panel-footer">
                      <Link className="text-link" to="/inventory">
                        View all {lowStockTotal} low-stock products
                      </Link>
                    </p>
                  ) : null}
                </>
              )}
            </section>
          </div>

          <div className="dashboard-columns">
            <section
              aria-labelledby="dashboard-warranty-heading"
              className="panel dashboard-panel"
            >
              <div className="dashboard-panel-header">
                <div>
                  <h2 id="dashboard-warranty-heading">Warranty alerts</h2>
                  <p>Coverage that is expiring soon or has expired.</p>
                </div>
                <Link className="text-link" to="/warranties?alerts=1">
                  View alerts
                </Link>
              </div>

              {warrantyPreview.length === 0 ? (
                <EmptyState
                  message="Warranties entering their alert window will appear here."
                  title="No warranty alerts"
                />
              ) : (
                <>
                  <ul className="dashboard-list">
                    {warrantyPreview.map((warranty) => (
                      <li className="dashboard-list-item" key={warranty.id}>
                        <div className="dashboard-list-main">
                          <strong>
                            {warranty.product?.name ??
                              `Product ${warranty.productId}`}
                          </strong>
                          <span>
                            {warranty.installation?.customer?.name ?? 'Customer'}
                            {warranty.installation?.number
                              ? ` · ${warranty.installation.number}`
                              : ''}
                          </span>
                        </div>
                        <div className="dashboard-list-meta">
                          <span className="dashboard-detail">
                            Expires {formatWarrantyDate(warranty.expiresAt)}
                          </span>
                          <StatusBadge
                            tone={warrantyStatusTone(warranty.status)}
                          >
                            {warrantyStatusLabel(warranty.status)}
                          </StatusBadge>
                        </div>
                      </li>
                    ))}
                  </ul>

                  {warrantyTotal > warrantyPreview.length ? (
                    <p className="dashboard-panel-footer">
                      <Link className="text-link" to="/warranties?alerts=1">
                        View all {warrantyTotal} warranty alerts
                      </Link>
                    </p>
                  ) : null}
                </>
              )}
            </section>

            <section
              aria-labelledby="dashboard-activity-heading"
              className="panel dashboard-panel"
            >
              <div className="dashboard-panel-header">
                <div>
                  <h2 id="dashboard-activity-heading">Recent activity</h2>
                  <p>The latest changes across the business.</p>
                </div>
              </div>

              {recentActivity.length === 0 ? (
                <EmptyState
                  message="Document, installation, and inventory events will appear here as you work."
                  title="No recent activity"
                />
              ) : (
                <ul className="dashboard-activity">
                  {recentActivity.map((activity) => {
                    const entityLink = activityEntityLink(activity)

                    return (
                      <li className="dashboard-activity-item" key={activity.id}>
                        <div className="dashboard-activity-head">
                          <StatusBadge tone={activityTypeTone(activity.type)}>
                            {activityTypeLabel(activity.type)}
                          </StatusBadge>
                          <time dateTime={activity.createdAt}>
                            {formatDashboardTimestamp(activity.createdAt)}
                          </time>
                        </div>
                        <p>{activity.summary}</p>
                        {entityLink ? (
                          <Link className="text-link" to={entityLink.to}>
                            {entityLink.label}
                          </Link>
                        ) : null}
                      </li>
                    )
                  })}
                </ul>
              )}
            </section>
          </div>
        </>
      ) : null}
    </>
  )
}
