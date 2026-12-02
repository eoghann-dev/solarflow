import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'

import ConfirmDialog from '../components/ConfirmDialog.jsx'
import ErrorState from '../components/ErrorState.jsx'
import LoadingState from '../components/LoadingState.jsx'
import PageHeader from '../components/PageHeader.jsx'
import StatusBadge from '../components/StatusBadge.jsx'
import ApproveQuotationModal from '../components/quotations/ApproveQuotationModal.jsx'
import QuotationBuilder from '../components/quotations/QuotationBuilder.jsx'
import ValidityModal from '../components/quotations/ValidityModal.jsx'
import {
  canRenewQuotation,
  formatMoney,
  formatQuotationDate,
  formatQuotationDateTime,
  isQuotationExpired,
  quotationStatusLabel,
  quotationStatusTone,
} from '../lib/quotationForm.js'
import {
  approveQuotation,
  convertQuotation,
  getQuotation,
  quotationPdfUrl,
  rejectQuotation,
  updateQuotationValidity,
} from '../services/quotations.js'

export default function QuotationDetailPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const location = useLocation()
  const [refreshKey, setRefreshKey] = useState(0)
  const [state, setState] = useState({
    status: 'loading',
    quotation: null,
    error: '',
  })
  const [successMessage, setSuccessMessage] = useState(
    location.state?.message ?? '',
  )
  const [modal, setModal] = useState(null)
  const [confirm, setConfirm] = useState(null)
  const [editing, setEditing] = useState(false)

  useEffect(() => {
    let active = true

    async function loadQuotation() {
      setState((current) => ({
        ...current,
        status: 'loading',
        error: '',
      }))

      try {
        const quotation = await getQuotation(id)

        if (active) {
          setState({ status: 'ready', quotation, error: '' })
        }
      } catch (error) {
        if (active) {
          setState({
            status: 'error',
            quotation: null,
            error:
              error?.message ||
              'Unable to load this quotation. Please try again.',
          })
        }
      }
    }

    loadQuotation()

    return () => {
      active = false
    }
  }, [id, refreshKey])

  if (state.status === 'loading') {
    return (
      <>
        <PageHeader
          actions={
            <Link className="secondary-button" to="/quotations">
              Back to quotations
            </Link>
          }
          eyebrow="Quotations"
          title="Quotation"
        />
        <section className="panel">
          <LoadingState message="Loading quotation…" />
        </section>
      </>
    )
  }

  if (state.status === 'error') {
    return (
      <>
        <PageHeader
          actions={
            <Link className="secondary-button" to="/quotations">
              Back to quotations
            </Link>
          }
          eyebrow="Quotations"
          title="Quotation"
        />
        <section className="panel">
          <ErrorState
            message={state.error}
            onRetry={() => setRefreshKey((key) => key + 1)}
            title="Quotation unavailable"
          />
        </section>
      </>
    )
  }

  const quotation = state.quotation
  const expired = isQuotationExpired(quotation)
  const isDraft = quotation.status === 'DRAFT'
  const canApprove = isDraft
  const canReject = quotation.status === 'DRAFT' || quotation.status === 'APPROVED'
  const canConvert = quotation.status === 'APPROVED' && !expired
  const canRenew = canRenewQuotation(quotation)
  const items = quotation.items ?? []

  function handleSaved(updated) {
    setState({ status: 'ready', quotation: updated, error: '' })
    setEditing(false)
    setSuccessMessage(`Quotation ${updated.number} saved.`)
  }

  async function handleApprove(payload) {
    const updated = await approveQuotation(quotation.id, payload)
    setState({ status: 'ready', quotation: updated, error: '' })
    setSuccessMessage(`Quotation ${updated.number} approved.`)
    setModal(null)
  }

  async function handleValidity(payload) {
    const updated = await updateQuotationValidity(quotation.id, payload)
    setState({ status: 'ready', quotation: updated, error: '' })
    setSuccessMessage(`Validity for ${updated.number} was updated.`)
    setModal(null)
  }

  function openConfirm(type) {
    setConfirm({ type, busy: false, error: '' })
  }

  function closeConfirm() {
    if (confirm?.busy) return

    setConfirm(null)
  }

  async function handleConfirm() {
    if (!confirm) return

    setConfirm((current) => ({ ...current, busy: true, error: '' }))

    try {
      if (confirm.type === 'reject') {
        const updated = await rejectQuotation(quotation.id)
        setState({ status: 'ready', quotation: updated, error: '' })
        setSuccessMessage(`Quotation ${updated.number} was rejected.`)
      } else {
        const result = await convertQuotation(quotation.id)
        const invoice = result?.invoice ?? result

        setSuccessMessage(`Quotation ${quotation.number} was converted.`)
        setConfirm(null)

        if (invoice?.id) {
          navigate(`/invoices/${invoice.id}`)
        }

        return
      }

      setConfirm(null)
    } catch (error) {
      setConfirm((current) => ({
        ...current,
        busy: false,
        error: getActionError(error, confirm.type),
      }))
    }
  }

  const confirmContent =
    confirm?.type === 'reject'
      ? {
          title: 'Reject quotation',
          message: `Reject ${quotation.number}? Rejection is terminal and cannot be undone.`,
          confirmLabel: 'Reject quotation',
          variant: 'danger',
        }
      : {
          title: 'Convert to invoice',
          message: `Convert ${quotation.number} into a pending invoice? This can only happen once.`,
          confirmLabel: 'Convert quotation',
          variant: 'primary',
        }

  if (editing) {
    return (
      <>
        <PageHeader
          actions={
            <Link className="secondary-button" to="/quotations">
              Back to quotations
            </Link>
          }
          description={`Editing ${quotation.number} for ${quotation.customer?.name ?? 'customer'}.`}
          eyebrow="Quotations"
          title="Edit draft"
        />
        <QuotationBuilder
          onCancel={() => setEditing(false)}
          onSaved={handleSaved}
          quotation={quotation}
        />
      </>
    )
  }

  return (
    <>
      <PageHeader
        actions={
          <div className="quotation-detail-actions">
            <Link className="secondary-button" to="/quotations">
              Back
            </Link>
            <a
              className="secondary-button"
              href={quotationPdfUrl(quotation.id)}
              rel="noreferrer"
              target="_blank"
            >
              Download PDF
            </a>
            {isDraft ? (
              <button
                className="secondary-button"
                onClick={() => setEditing(true)}
                type="button"
              >
                Edit draft
              </button>
            ) : null}
          </div>
        }
        description={`Created for ${quotation.customer?.name ?? 'a customer'}.`}
        eyebrow="Quotations"
        title={quotation.number}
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

      <section className="panel quotation-summary">
        <div className="quotation-summary-head">
          <div className="quotation-badges">
            <StatusBadge tone={quotationStatusTone(quotation.status)}>
              {quotationStatusLabel(quotation.status)}
            </StatusBadge>
            {expired ? <StatusBadge tone="danger">Expired</StatusBadge> : null}
          </div>
          <div className="quotation-total">
            <span className="detail-label">Total</span>
            <strong>{formatMoney(quotation.total)}</strong>
          </div>
        </div>

        {expired ? (
          <p className="quotation-expired-banner" role="alert">
            This quotation expired on {formatQuotationDate(quotation.validUntil)}.
            Extend its validity before approving or converting it.
          </p>
        ) : null}

        <dl className="quotation-meta">
          <div>
            <dt className="detail-label">Valid until</dt>
            <dd>{formatQuotationDate(quotation.validUntil)}</dd>
          </div>
          <div>
            <dt className="detail-label">Created</dt>
            <dd>{formatQuotationDateTime(quotation.createdAt)}</dd>
          </div>
          <div>
            <dt className="detail-label">Customer approved</dt>
            <dd>{formatQuotationDateTime(quotation.customerApprovedAt)}</dd>
          </div>
          <div>
            <dt className="detail-label">Owner approved</dt>
            <dd>{formatQuotationDateTime(quotation.approvedAt)}</dd>
          </div>
          <div>
            <dt className="detail-label">Items</dt>
            <dd>{quotation.itemCount ?? items.length}</dd>
          </div>
        </dl>
      </section>

      <section className="panel quotation-section">
        <div className="quotation-section-header">
          <h2>Customer</h2>
        </div>
        <div className="customer-contact">
          <div>
            <span className="detail-label">Name</span>
            <p>{quotation.customer?.name ?? '—'}</p>
          </div>
          <div>
            <span className="detail-label">Email</span>
            <p>{quotation.customer?.email ?? '—'}</p>
          </div>
          <div>
            <span className="detail-label">Phone</span>
            <p>{quotation.customer?.phone ?? '—'}</p>
          </div>
        </div>
      </section>

      <section className="panel quotation-section">
        <div className="quotation-section-header">
          <div>
            <h2>Items</h2>
            <p className="muted">
              Prices are snapshotted when the quotation is saved.
            </p>
          </div>
        </div>

        <div className="table-scroll">
          <table className="data-table quotation-items-table">
            <caption className="sr-only">Quotation items and totals</caption>
            <thead>
              <tr>
                <th scope="col">Product</th>
                <th scope="col" className="numeric">Quantity</th>
                <th scope="col" className="numeric">Unit price</th>
                <th scope="col" className="numeric">Line total</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.id}>
                  <td>{item.nameSnapshot}</td>
                  <td className="numeric">{item.quantity}</td>
                  <td className="numeric">{formatMoney(item.unitPrice)}</td>
                  <td className="numeric">{formatMoney(item.lineTotal)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <th className="numeric" colSpan="3" scope="row">
                  Total
                </th>
                <td className="numeric">{formatMoney(quotation.total)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </section>

      {quotation.notes ? (
        <section className="panel quotation-section">
          <div className="quotation-section-header">
            <h2>Notes</h2>
          </div>
          <p className="quotation-notes">{quotation.notes}</p>
        </section>
      ) : null}

      {canApprove || canReject || canConvert || canRenew ? (
        <section className="panel quotation-action-bar" aria-label="Quotation actions">
          <div>
            <h2>Actions</h2>
            <p className="muted">
              {expired
                ? 'Extend the validity date before approving or converting.'
                : 'Approval records the customer approval date and the owner confirmation time.'}
            </p>
          </div>
          <div className="quotation-action-buttons">
            {canRenew ? (
              <button
                className="secondary-button"
                onClick={() => setModal('validity')}
                type="button"
              >
                Extend validity
              </button>
            ) : null}
            {canReject ? (
              <button
                className="secondary-button danger-text"
                onClick={() => openConfirm('reject')}
                type="button"
              >
                Reject
              </button>
            ) : null}
            {canApprove ? (
              <button
                className="primary-button"
                disabled={expired}
                onClick={() => setModal('approve')}
                title={expired ? 'Extend validity before approving' : undefined}
                type="button"
              >
                Approve
              </button>
            ) : null}
            {canConvert ? (
              <button
                className="primary-button"
                onClick={() => openConfirm('convert')}
                type="button"
              >
                Convert to invoice
              </button>
            ) : null}
          </div>
        </section>
      ) : (
        <section className="panel quotation-action-bar">
          <p className="muted">
            No further actions are available for a{' '}
            {quotationStatusLabel(quotation.status).toLowerCase()} quotation.
          </p>
        </section>
      )}

      {modal === 'approve' ? (
        <ApproveQuotationModal
          onClose={() => setModal(null)}
          onSubmit={handleApprove}
          quotation={quotation}
        />
      ) : null}

      {modal === 'validity' ? (
        <ValidityModal
          onClose={() => setModal(null)}
          onSubmit={handleValidity}
          quotation={quotation}
        />
      ) : null}

      {confirm ? (
        <ConfirmDialog
          busy={confirm.busy}
          confirmLabel={confirmContent.confirmLabel}
          confirmVariant={confirmContent.variant}
          error={confirm.error}
          message={confirmContent.message}
          onClose={closeConfirm}
          onConfirm={handleConfirm}
          title={confirmContent.title}
        />
      ) : null}
    </>
  )
}

function getActionError(error, type) {
  if (type === 'convert' && error?.status === 404) {
    return 'Invoice conversion will be available once the invoice module is enabled.'
  }

  return error?.message || 'Unable to complete this action. Please try again.'
}
