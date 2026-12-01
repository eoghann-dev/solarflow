import { useEffect, useState } from 'react'

import EmptyState from '../components/EmptyState.jsx'
import ErrorState from '../components/ErrorState.jsx'
import LoadingState from '../components/LoadingState.jsx'
import PageHeader from '../components/PageHeader.jsx'
import StatusBadge from '../components/StatusBadge.jsx'
import AdjustmentModal from '../components/inventory/AdjustmentModal.jsx'
import MovementHistoryModal from '../components/inventory/MovementHistoryModal.jsx'
import ProductFormModal from '../components/inventory/ProductFormModal.jsx'
import StockInModal from '../components/inventory/StockInModal.jsx'
import {
  adjustStock,
  stockIn,
} from '../services/inventory.js'
import {
  createProduct,
  listProducts,
  updateProduct,
} from '../services/products.js'

const PAGE_SIZE = 20

export default function InventoryPage() {
  const [searchInput, setSearchInput] = useState('')
  const [filters, setFilters] = useState({ search: '', lowStock: false, page: 1 })
  const [refreshKey, setRefreshKey] = useState(0)
  const [state, setState] = useState({
    status: 'loading',
    items: [],
    total: 0,
    error: '',
  })
  const [successMessage, setSuccessMessage] = useState('')
  const [modal, setModal] = useState(null)

  useEffect(() => {
    let active = true

    async function loadProducts() {
      setState((current) => ({ ...current, status: 'loading', error: '' }))

      try {
        const result = await listProducts({
          search: filters.search || undefined,
          lowStock: filters.lowStock ? true : undefined,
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
            error: error?.message || 'Unable to load inventory. Please try again.',
          })
        }
      }
    }

    loadProducts()

    return () => {
      active = false
    }
  }, [filters, refreshKey])

  const totalPages = Math.max(1, Math.ceil(state.total / PAGE_SIZE))
  const hasFilters = Boolean(filters.search) || filters.lowStock
  const closeModal = () => setModal(null)
  const refresh = () => setRefreshKey((key) => key + 1)

  function handleSearchSubmit(event) {
    event.preventDefault()
    setFilters((current) => ({
      ...current,
      search: searchInput.trim(),
      page: 1,
    }))
  }

  function handleLowStockChange(event) {
    setFilters((current) => ({
      ...current,
      lowStock: event.target.checked,
      page: 1,
    }))
  }

  function clearFilters() {
    setSearchInput('')
    setFilters({ search: '', lowStock: false, page: 1 })
  }

  function changePage(nextPage) {
    setFilters((current) => ({
      ...current,
      page: Math.min(Math.max(1, nextPage), totalPages),
    }))
  }

  async function handleProductSubmit(payload) {
    if (modal?.type === 'product' && modal.product) {
      const updated = await updateProduct(modal.product.id, payload)
      setSuccessMessage(`"${updated?.name ?? payload.name}" was updated.`)
    } else {
      const created = await createProduct(payload)
      setSuccessMessage(`"${created?.name ?? payload.name}" was created.`)
    }

    refresh()
  }

  async function handleStockIn(payload) {
    const result = await stockIn(payload)
    const productName = result?.product?.name ?? modal?.product?.name ?? 'product'
    const reservedUnits = (result?.allocation?.allocated ?? []).reduce(
      (total, entry) => total + Number(entry.quantity ?? 0),
      0,
    )
    const allocationNote =
      reservedUnits > 0
        ? ` ${reservedUnits} ${reservedUnits === 1 ? 'unit was' : 'units were'} reserved for approved invoices.`
        : ''

    setSuccessMessage(`Received ${payload.quantity} × ${productName}.${allocationNote}`)
    refresh()
  }

  async function handleAdjustment(payload) {
    const productName = modal?.product?.name ?? 'product'
    const deltaLabel = payload.delta > 0 ? `+${payload.delta}` : `${payload.delta}`

    await adjustStock(payload)
    setSuccessMessage(`Adjusted ${productName} by ${deltaLabel}.`)
    refresh()
  }

  return (
    <>
      <PageHeader
        actions={
          <button
            className="primary-button"
            onClick={() => setModal({ type: 'product', product: null })}
            type="button"
          >
            New product
          </button>
        }
        description="Manage products, receive stock, adjust counts, and review every movement."
        eyebrow="Workspace"
        title="Inventory"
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

      <section className="panel inventory-toolbar" aria-label="Inventory filters">
        <form className="toolbar-form" onSubmit={handleSearchSubmit}>
          <label className="form-field search-field">
            <span>Search products</span>
            <input
              name="search"
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder="Search by name or SKU"
              type="search"
              value={searchInput}
            />
          </label>
          <button className="secondary-button" type="submit">
            Search
          </button>
          <label className="filter-checkbox">
            <input
              checked={filters.lowStock}
              onChange={handleLowStockChange}
              type="checkbox"
            />
            <span>Low stock only</span>
          </label>
          {hasFilters ? (
            <button className="text-button" onClick={clearFilters} type="button">
              Clear
            </button>
          ) : null}
        </form>
      </section>

      <section className="panel" aria-busy={state.status === 'loading'}>
        {state.status === 'loading' ? (
          <LoadingState message="Loading inventory…" />
        ) : null}

        {state.status === 'error' ? (
          <ErrorState
            message={state.error}
            onRetry={refresh}
            title="Inventory unavailable"
          />
        ) : null}

        {state.status === 'ready' && state.items.length === 0 ? (
          <EmptyState
            action={
              hasFilters ? (
                <button className="secondary-button inline-button" onClick={clearFilters} type="button">
                  Clear filters
                </button>
              ) : (
                <button
                  className="secondary-button inline-button"
                  onClick={() => setModal({ type: 'product', product: null })}
                  type="button"
                >
                  Add your first product
                </button>
              )
            }
            message={
              hasFilters
                ? 'No products match the current search or low-stock filter.'
                : 'Create a product to begin receiving and tracking stock.'
            }
            title={hasFilters ? 'No matching products' : 'No products yet'}
          />
        ) : null}

        {state.status === 'ready' && state.items.length > 0 ? (
          <>
            <div className="table-scroll">
              <table className="data-table inventory-table">
                <caption className="sr-only">Products and stock levels</caption>
                <thead>
                  <tr>
                    <th scope="col">Product</th>
                    <th scope="col" className="numeric">On hand</th>
                    <th scope="col" className="numeric">Reserved</th>
                    <th scope="col" className="numeric">Available</th>
                    <th scope="col" className="numeric">Reorder at</th>
                    <th scope="col" className="numeric">Unit cost</th>
                    <th scope="col" className="numeric">Unit price</th>
                    <th scope="col" className="numeric">Warranty</th>
                    <th scope="col">Status</th>
                    <th scope="col">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {state.items.map((product) => (
                    <tr key={product.id}>
                      <td>
                        <div className="table-product">
                          <strong>{product.name}</strong>
                          <span>{product.sku}</span>
                        </div>
                      </td>
                      <td className="numeric">{product.onHand}</td>
                      <td className="numeric">{product.reserved}</td>
                      <td className="numeric available-cell">{product.available}</td>
                      <td className="numeric">{product.lowStockThreshold}</td>
                      <td className="numeric">{formatMoney(product.unitCost)}</td>
                      <td className="numeric">{formatMoney(product.unitPrice)}</td>
                      <td className="numeric">{formatMonths(product.defaultWarrantyMonths)}</td>
                      <td>
                        <StatusBadge tone={product.isLowStock ? 'danger' : 'success'}>
                          {product.isLowStock ? 'Low stock' : 'In stock'}
                        </StatusBadge>
                      </td>
                      <td>
                        <div className="table-actions">
                          <button
                            aria-label={`Edit ${product.name}`}
                            className="table-button"
                            onClick={() => setModal({ type: 'product', product })}
                            type="button"
                          >
                            Edit
                          </button>
                          <button
                            aria-label={`Receive stock for ${product.name}`}
                            className="table-button"
                            onClick={() => setModal({ type: 'stock-in', product })}
                            type="button"
                          >
                            Receive
                          </button>
                          <button
                            aria-label={`Adjust stock for ${product.name}`}
                            className="table-button"
                            onClick={() => setModal({ type: 'adjustment', product })}
                            type="button"
                          >
                            Adjust
                          </button>
                          <button
                            aria-label={`View movement history for ${product.name}`}
                            className="table-button"
                            onClick={() => setModal({ type: 'history', product })}
                            type="button"
                          >
                            History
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
                {state.total === 1 ? 'product' : 'products'}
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

      {modal?.type === 'product' ? (
        <ProductFormModal
          onClose={closeModal}
          onSubmit={handleProductSubmit}
          product={modal.product}
        />
      ) : null}

      {modal?.type === 'stock-in' ? (
        <StockInModal
          onClose={closeModal}
          onSubmit={handleStockIn}
          product={modal.product}
        />
      ) : null}

      {modal?.type === 'adjustment' ? (
        <AdjustmentModal
          onClose={closeModal}
          onSubmit={handleAdjustment}
          product={modal.product}
        />
      ) : null}

      {modal?.type === 'history' ? (
        <MovementHistoryModal onClose={closeModal} product={modal.product} />
      ) : null}
    </>
  )
}

function formatMoney(value) {
  if (value === null || value === undefined || value === '') {
    return '—'
  }

  const numeric = Number(value)

  if (!Number.isFinite(numeric)) {
    return String(value)
  }

  return numeric.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
}

function formatMonths(value) {
  const numeric = Number(value)

  if (!Number.isFinite(numeric)) {
    return '—'
  }

  return `${numeric} mo`
}
