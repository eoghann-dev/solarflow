import { useEffect, useState } from 'react'

import EmptyState from '../EmptyState.jsx'
import ErrorState from '../ErrorState.jsx'
import LoadingState from '../LoadingState.jsx'
import Modal from '../Modal.jsx'
import StatusBadge from '../StatusBadge.jsx'
import { getCustomer } from '../../services/customers.js'

export default function CustomerDetailModal({ customer, onClose, onEdit }) {
  const [reloadKey, setReloadKey] = useState(0)
  const [state, setState] = useState({
    status: 'loading',
    customer: null,
    error: '',
  })

  useEffect(() => {
    let active = true

    async function load() {
      setState((current) => ({ ...current, status: 'loading', error: '' }))

      try {
        const result = await getCustomer(customer.id)

        if (active) {
          setState({ status: 'ready', customer: result, error: '' })
        }
      } catch (error) {
        if (active) {
          setState({
            status: 'error',
            customer: null,
            error:
              error?.message || 'Unable to load this customer. Please try again.',
          })
        }
      }
    }

    load()

    return () => {
      active = false
    }
  }, [customer.id, reloadKey])

  const detail = state.customer

  return (
    <Modal onClose={onClose} title={customer.name}>
      {state.status === 'loading' ? (
        <LoadingState message="Loading customer details…" />
      ) : null}

      {state.status === 'error' ? (
        <ErrorState
          message={state.error}
          onRetry={() => setReloadKey((key) => key + 1)}
          title="Customer unavailable"
        />
      ) : null}

      {state.status === 'ready' && detail ? (
        <div className="customer-detail">
          <div className="customer-contact">
            <div>
              <span className="detail-label">Email</span>
              <p>{detail.email || '—'}</p>
            </div>
            <div>
              <span className="detail-label">Phone</span>
              <p>{detail.phone || '—'}</p>
            </div>
            <div className="span-2">
              <span className="detail-label">Address</span>
              <p>{detail.address || '—'}</p>
            </div>
            <div>
              <span className="detail-label">Created</span>
              <p>{formatDate(detail.createdAt)}</p>
            </div>
            <div>
              <span className="detail-label">Last updated</span>
              <p>{formatDate(detail.updatedAt)}</p>
            </div>
          </div>

          <div className="document-counts" aria-label="Related document counts">
            <CountCard label="Quotations" value={detail.quotationCount} />
            <CountCard label="Invoices" value={detail.invoiceCount} />
            <CountCard label="Installations" value={detail.installationCount} />
          </div>

          <p className="document-note">
            Related document links will become available as the quotation,
            invoice, and installation modules are delivered.
          </p>

          <DocumentSection
            emptyMessage="No quotations have been created for this customer."
            items={detail.quotations}
            renderItem={(quotation) => (
              <>
                <span className="document-number">{quotation.number}</span>
                <StatusBadge tone={statusTone(quotation.status)}>
                  {formatStatus(quotation.status)}
                </StatusBadge>
                <span className="document-date">
                  {quotation.validUntil
                    ? `Valid until ${formatDate(quotation.validUntil)}`
                    : `Created ${formatDate(quotation.createdAt)}`}
                </span>
              </>
            )}
            title="Quotations"
          />

          <DocumentSection
            emptyMessage="No invoices have been issued for this customer."
            items={detail.invoices}
            renderItem={(invoice) => (
              <>
                <span className="document-number">{invoice.number}</span>
                <StatusBadge tone={statusTone(invoice.status)}>
                  {formatStatus(invoice.status)}
                </StatusBadge>
                <span className="document-date">
                  {invoice.approvedAt
                    ? `Approved ${formatDate(invoice.approvedAt)}`
                    : `Created ${formatDate(invoice.createdAt)}`}
                </span>
              </>
            )}
            title="Invoices"
          />

          <DocumentSection
            emptyMessage="No installations have been scheduled for this customer."
            items={detail.installations}
            renderItem={(installation) => (
              <>
                <span className="document-number">{installation.number}</span>
                <StatusBadge tone={statusTone(installation.status)}>
                  {formatStatus(installation.status)}
                </StatusBadge>
                <span className="document-date">
                  {installation.scheduledFor
                    ? `Scheduled ${formatDate(installation.scheduledFor)}`
                    : `Created ${formatDate(installation.createdAt)}`}
                </span>
              </>
            )}
            title="Installations"
          />
        </div>
      ) : null}

      <div className="form-actions">
        <button className="secondary-button" onClick={onClose} type="button">
          Close
        </button>
        {state.status === 'ready' ? (
          <button
            className="primary-button"
            onClick={() => onEdit(state.customer)}
            type="button"
          >
            Edit customer
          </button>
        ) : null}
      </div>
    </Modal>
  )
}

function CountCard({ label, value }) {
  return (
    <div className="count-card">
      <span className="detail-label">{label}</span>
      <strong>{Number(value ?? 0)}</strong>
    </div>
  )
}

function DocumentSection({ title, items = [], emptyMessage, renderItem }) {
  return (
    <section className="document-section" aria-label={title}>
      <h3>{title}</h3>
      {items.length === 0 ? (
        <EmptyState message={emptyMessage} title={`No ${title.toLowerCase()}`} />
      ) : (
        <ul className="document-list">
          {items.map((item) => (
            <li key={item.id}>{renderItem(item)}</li>
          ))}
        </ul>
      )}
    </section>
  )
}

const STATUS_TONES = {
  DRAFT: 'neutral',
  APPROVED: 'success',
  REJECTED: 'danger',
  CONVERTED: 'info',
  PENDING: 'warning',
  VOID: 'danger',
  SCHEDULED: 'info',
  IN_PROGRESS: 'warning',
  COMPLETED: 'success',
  CANCELLED: 'danger',
}

function statusTone(status) {
  return STATUS_TONES[status] ?? 'neutral'
}

function formatStatus(status) {
  if (!status) return 'Unknown'

  return status
    .split('_')
    .map((part) => part.charAt(0) + part.slice(1).toLowerCase())
    .join(' ')
}

function formatDate(value) {
  if (!value) return '—'

  const date = new Date(value)

  if (Number.isNaN(date.getTime())) {
    return String(value)
  }

  return date.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  })
}
