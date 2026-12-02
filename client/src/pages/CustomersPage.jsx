import { useEffect, useState } from 'react'

import ConfirmDialog from '../components/ConfirmDialog.jsx'
import EmptyState from '../components/EmptyState.jsx'
import ErrorState from '../components/ErrorState.jsx'
import LoadingState from '../components/LoadingState.jsx'
import PageHeader from '../components/PageHeader.jsx'
import CustomerDetailModal from '../components/customers/CustomerDetailModal.jsx'
import CustomerFormModal from '../components/customers/CustomerFormModal.jsx'
import {
  createCustomer,
  deleteCustomer,
  listCustomers,
  updateCustomer,
} from '../services/customers.js'

const PAGE_SIZE = 20

export default function CustomersPage() {
  const [searchInput, setSearchInput] = useState('')
  const [filters, setFilters] = useState({ search: '', page: 1 })
  const [refreshKey, setRefreshKey] = useState(0)
  const [state, setState] = useState({
    status: 'loading',
    items: [],
    total: 0,
    error: '',
  })
  const [successMessage, setSuccessMessage] = useState('')
  const [modal, setModal] = useState(null)
  const [deleteTarget, setDeleteTarget] = useState(null)
  const [deleteState, setDeleteState] = useState({ busy: false, error: '' })

  useEffect(() => {
    let active = true

    async function loadCustomers() {
      setState((current) => ({ ...current, status: 'loading', error: '' }))

      try {
        const result = await listCustomers({
          search: filters.search || undefined,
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
              error?.message || 'Unable to load customers. Please try again.',
          })
        }
      }
    }

    loadCustomers()

    return () => {
      active = false
    }
  }, [filters, refreshKey])

  const totalPages = Math.max(1, Math.ceil(state.total / PAGE_SIZE))
  const hasFilters = Boolean(filters.search)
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

  function clearFilters() {
    setSearchInput('')
    setFilters({ search: '', page: 1 })
  }

  function changePage(nextPage) {
    setFilters((current) => ({
      ...current,
      page: Math.min(Math.max(1, nextPage), totalPages),
    }))
  }

  async function handleCustomerSubmit(payload) {
    if (modal?.type === 'form' && modal.customer) {
      const updated = await updateCustomer(modal.customer.id, payload)
      setSuccessMessage(`"${updated?.name ?? payload.name}" was updated.`)
    } else {
      const created = await createCustomer(payload)
      setSuccessMessage(`"${created?.name ?? payload.name}" was created.`)
    }

    refresh()
  }

  function openDelete(customer) {
    setDeleteState({ busy: false, error: '' })
    setDeleteTarget(customer)
  }

  function closeDelete() {
    if (deleteState.busy) return

    setDeleteTarget(null)
    setDeleteState({ busy: false, error: '' })
  }

  async function confirmDelete() {
    if (!deleteTarget) return

    setDeleteState({ busy: true, error: '' })

    try {
      await deleteCustomer(deleteTarget.id)
      setSuccessMessage(`"${deleteTarget.name}" was deleted.`)
      setDeleteTarget(null)
      setDeleteState({ busy: false, error: '' })
      refresh()
    } catch (error) {
      setDeleteState({
        busy: false,
        error:
          error?.message || 'Unable to delete this customer. Please try again.',
      })
    }
  }

  function openEdit(customer) {
    setModal({ type: 'form', customer })
  }

  return (
    <>
      <PageHeader
        actions={
          <button
            className="primary-button"
            onClick={() => setModal({ type: 'form', customer: null })}
            type="button"
          >
            New customer
          </button>
        }
        description="Manage customer contact details and review their quotations, invoices, and installations."
        eyebrow="Workspace"
        title="Customers"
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

      <section className="panel inventory-toolbar" aria-label="Customer filters">
        <form className="toolbar-form" onSubmit={handleSearchSubmit}>
          <label className="form-field search-field">
            <span>Search customers</span>
            <input
              name="search"
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder="Search by name, email, or phone"
              type="search"
              value={searchInput}
            />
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
          <LoadingState message="Loading customers…" />
        ) : null}

        {state.status === 'error' ? (
          <ErrorState
            message={state.error}
            onRetry={refresh}
            title="Customers unavailable"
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
                  className="secondary-button inline-button"
                  onClick={() => setModal({ type: 'form', customer: null })}
                  type="button"
                >
                  Add your first customer
                </button>
              )
            }
            message={
              hasFilters
                ? 'No customers match the current search.'
                : 'Create a customer to start building quotations and installations.'
            }
            title={hasFilters ? 'No matching customers' : 'No customers yet'}
          />
        ) : null}

        {state.status === 'ready' && state.items.length > 0 ? (
          <>
            <div className="table-scroll">
              <table className="data-table customers-table">
                <caption className="sr-only">
                  Customers and their related documents
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Customer</th>
                    <th scope="col">Phone</th>
                    <th scope="col">Address</th>
                    <th scope="col" className="numeric">Quotations</th>
                    <th scope="col" className="numeric">Invoices</th>
                    <th scope="col" className="numeric">Installations</th>
                    <th scope="col">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {state.items.map((customer) => (
                    <tr key={customer.id}>
                      <td>
                        <div className="table-product">
                          <strong>{customer.name}</strong>
                          <span>{customer.email || 'No email'}</span>
                        </div>
                      </td>
                      <td>{customer.phone || '—'}</td>
                      <td className="customer-address">{customer.address}</td>
                      <td className="numeric">{customer.quotationCount ?? 0}</td>
                      <td className="numeric">{customer.invoiceCount ?? 0}</td>
                      <td className="numeric">{customer.installationCount ?? 0}</td>
                      <td>
                        <div className="table-actions">
                          <button
                            aria-label={`View ${customer.name}`}
                            className="table-button"
                            onClick={() => setModal({ type: 'detail', customer })}
                            type="button"
                          >
                            View
                          </button>
                          <button
                            aria-label={`Edit ${customer.name}`}
                            className="table-button"
                            onClick={() => openEdit(customer)}
                            type="button"
                          >
                            Edit
                          </button>
                          <button
                            aria-label={`Delete ${customer.name}`}
                            className="table-button danger-text"
                            onClick={() => openDelete(customer)}
                            type="button"
                          >
                            Delete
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
                {state.total === 1 ? 'customer' : 'customers'}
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

      {modal?.type === 'form' ? (
        <CustomerFormModal
          customer={modal.customer}
          onClose={closeModal}
          onSubmit={handleCustomerSubmit}
        />
      ) : null}

      {modal?.type === 'detail' ? (
        <CustomerDetailModal
          customer={modal.customer}
          onClose={closeModal}
          onEdit={(customer) => setModal({ type: 'form', customer })}
        />
      ) : null}

      {deleteTarget ? (
        <ConfirmDialog
          busy={deleteState.busy}
          confirmLabel="Delete customer"
          error={deleteState.error}
          message={`Delete "${deleteTarget.name}"? Customers referenced by quotations, invoices, or installations cannot be deleted.`}
          onClose={closeDelete}
          onConfirm={confirmDelete}
          title="Delete customer"
        />
      ) : null}
    </>
  )
}
