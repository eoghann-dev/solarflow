import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'

import ConfirmDialog from '../components/ConfirmDialog.jsx'
import ErrorState from '../components/ErrorState.jsx'
import LoadingState from '../components/LoadingState.jsx'
import PageHeader from '../components/PageHeader.jsx'
import StatusBadge from '../components/StatusBadge.jsx'
import VoidInvoiceModal from '../components/invoices/VoidInvoiceModal.jsx'
import {
  canApproveInvoice,
  canVoidInvoice,
  formatInvoiceDateTime,
  formatMoney,
  getShortageItems,
  getVoidBlockers,
  invoiceStatusLabel,
  invoiceStatusTone,
  reservationProgress,
  summarizeReservation,
} from '../lib/invoiceForm.js'
import {
  approveInvoice,
  getInvoice,
  invoicePdfUrl,
  voidInvoice,
} from '../services/invoices.js'

export default function InvoiceDetailPage() {
  const { id } = useParams()
  const [refreshKey, setRefreshKey] = useState(0)
  const [state, setState] = useState({
    status: 'loading',
    invoice: null,
    error: '',
  })
  const [successMessage, setSuccessMessage] = useState('')
  const [modal, setModal] = useState(null)
  const [confirm, setConfirm] = useState(null)

  useEffect(() => {
    let active = true

    async function loadInvoice() {
      setState((current) => ({
        ...current,
        status: 'loading',
        error: '',
      }))

      try {
        const invoice = await getInvoice(id)

        if (active) {
          setState({ status: 'ready', invoice, error: '' })
        }
      } catch (error) {
        if (active) {
          setState({
            status: 'error',
            invoice: null,
            error:
              error?.message || 'Unable to load this invoice. Please try again.',
          })
        }
      }
    }

    loadInvoice()

    return () => {
      active = false
    }
  }, [id, refreshKey])

  if (state.status === 'loading') {
    return (
      <>
        <PageHeader
          actions={
            <Link className="secondary-button" to="/invoices">
              Back to invoices
            </Link>
          }
          eyebrow="Invoices"
          title="Invoice"
        />
        <section className="panel">
          <LoadingState message="Loading invoice…" />
        </section>
      </>
    )
  }

  if (state.status === 'error') {
    return (
      <>
        <PageHeader
          actions={
            <Link className="secondary-button" to="/invoices">
              Back to invoices
            </Link>
          }
          eyebrow="Invoices"
          title="Invoice"
        />
        <section className="panel">
          <ErrorState
            message={state.error}
            onRetry={() => setRefreshKey((key) => key + 1)}
            title="Invoice unavailable"
          />
        </section>
      </>
    )
  }

  const invoice = state.invoice
  const items = invoice.items ?? []
  const shortageItems = getShortageItems(invoice)
  const reservation = summarizeReservation(invoice)
  const progress = reservationProgress(invoice)
  const voidBlockers = getVoidBlockers(invoice)
  const canApprove = canApproveInvoice(invoice)
  const canVoid = canVoidInvoice(invoice)
  const isVoidableStatus =
    invoice.status === 'PENDING' || invoice.status === 'APPROVED'

  function replaceInvoice(updated, message) {
    setState({ status: 'ready', invoice: updated, error: '' })
    setSuccessMessage(message)
  }

  async function handleApprove() {
    if (!confirm) return

    setConfirm((current) => ({ ...current, busy: true, error: '' }))

    try {
      const result = await approveInvoice(invoice.id)
      const updated = result?.invoice ?? result
      const reserved = (result?.allocation?.allocated ?? []).reduce(
        (total, entry) => total + Number(entry.quantity ?? 0),
        0,
      )

      replaceInvoice(
        updated,
        `Invoice ${updated.number} approved. ${reserved} unit(s) reserved.${
          updated.hasShortage ? ' Some lines still have a shortage.' : ''
        }`,
      )
      setConfirm(null)
    } catch (error) {
      setConfirm((current) => ({
        ...current,
        busy: false,
        error:
          error?.message || 'Unable to approve this invoice. Please try again.',
      }))
    }
  }

  async function handleVoid(payload) {
    const result = await voidInvoice(invoice.id, payload)
    const updated = result?.invoice ?? result

    replaceInvoice(updated, `Invoice ${updated.number} was voided.`)
    setModal(null)
  }

  return (
    <>
      <PageHeader
        actions={
          <div className="invoice-detail-actions">
            <Link className="secondary-button" to="/invoices">
              Back
            </Link>
            <a
              className="secondary-button"
              href={invoicePdfUrl(invoice.id)}
              rel="noreferrer"
              target="_blank"
            >
              Download PDF
            </a>
          </div>
        }
        description={`Issued to ${invoice.customer?.name ?? 'a customer'}.`}
        eyebrow="Invoices"
        title={invoice.number}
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

      <p className="invoice-immutable-banner">
        This invoice is read-only. Issued items, prices, and totals cannot be
        edited; the only available actions are approval and voiding.
      </p>

      <section className="panel invoice-summary">
        <div className="invoice-summary-head">
          <div className="invoice-badges">
            <StatusBadge tone={invoiceStatusTone(invoice.status)}>
              {invoiceStatusLabel(invoice.status)}
            </StatusBadge>
            {invoice.hasShortage ? (
              <StatusBadge tone="danger">Shortage</StatusBadge>
            ) : null}
            {invoice.status === 'APPROVED' && !invoice.hasShortage ? (
              <StatusBadge tone="success">Fully reserved</StatusBadge>
            ) : null}
          </div>
          <div className="invoice-total">
            <span className="detail-label">Total</span>
            <strong>{formatMoney(invoice.total)}</strong>
          </div>
        </div>

        {invoice.status === 'VOID' ? (
          <div className="invoice-void-banner" role="status">
            <strong>Voided {formatInvoiceDateTime(invoice.voidedAt)}</strong>
            <span>{invoice.voidReason ?? 'No reason recorded.'}</span>
          </div>
        ) : null}

        <dl className="invoice-meta">
          <div>
            <dt className="detail-label">Created</dt>
            <dd>{formatInvoiceDateTime(invoice.createdAt)}</dd>
          </div>
          <div>
            <dt className="detail-label">Approved</dt>
            <dd>{formatInvoiceDateTime(invoice.approvedAt)}</dd>
          </div>
          <div>
            <dt className="detail-label">Items</dt>
            <dd>{invoice.itemCount ?? items.length}</dd>
          </div>
          <div>
            <dt className="detail-label">Quotation</dt>
            <dd>
              {invoice.quotationId ? (
                <Link
                  className="text-link"
                  to={`/quotations/${invoice.quotationId}`}
                >
                  {invoice.quotationNumber ?? 'View quotation'}
                </Link>
              ) : (
                '—'
              )}
            </dd>
          </div>
        </dl>
      </section>

      <section className="panel invoice-section">
        <div className="invoice-section-header">
          <h2>Customer</h2>
        </div>
        <div className="customer-contact">
          <div>
            <span className="detail-label">Name</span>
            <p>{invoice.customer?.name ?? '—'}</p>
          </div>
          <div>
            <span className="detail-label">Email</span>
            <p>{invoice.customer?.email ?? '—'}</p>
          </div>
          <div>
            <span className="detail-label">Phone</span>
            <p>{invoice.customer?.phone ?? '—'}</p>
          </div>
        </div>
      </section>

      {invoice.hasShortage ? (
        <section className="invoice-shortage-banner" role="alert">
          <h2>Stock shortage</h2>
          <p>
            This invoice is approved but {reservation.remainingDemand} unit(s)
            are not reserved yet. Add stock or run allocation from inventory;
            reservations always serve the oldest approved invoice first.
          </p>
          <ul>
            {shortageItems.map((item) => (
              <li key={item.id}>
                {item.nameSnapshot}: {item.remainingDemand} of {item.quantity}{' '}
                unit(s) still needed
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="panel invoice-section">
        <div className="invoice-section-header">
          <div>
            <h2>Reservation progress</h2>
            <p className="muted">
              Reserved stock is held for this invoice. Consumption is applied
              when linked installations are completed.
            </p>
          </div>
        </div>

        <div
          aria-label="Reservation progress"
          aria-valuemax={100}
          aria-valuemin={0}
          aria-valuenow={progress}
          className="invoice-progress"
          role="progressbar"
        >
          <span style={{ width: `${progress}%` }} />
        </div>

        <dl className="invoice-progress-meta">
          <div>
            <dt className="detail-label">Ordered</dt>
            <dd>{reservation.quantity}</dd>
          </div>
          <div>
            <dt className="detail-label">Reserved</dt>
            <dd>{reservation.reserved}</dd>
          </div>
          <div>
            <dt className="detail-label">Consumed</dt>
            <dd>{reservation.consumed}</dd>
          </div>
          <div>
            <dt className="detail-label">Returned</dt>
            <dd>{reservation.returned}</dd>
          </div>
          <div>
            <dt className="detail-label">Damaged</dt>
            <dd>{reservation.damaged}</dd>
          </div>
          <div>
            <dt className="detail-label">Still needed</dt>
            <dd>{reservation.remainingDemand}</dd>
          </div>
        </dl>
      </section>

      <section className="panel invoice-section">
        <div className="invoice-section-header">
          <div>
            <h2>Items</h2>
            <p className="muted">
              Product names and prices are snapshotted when the invoice is
              issued.
            </p>
          </div>
        </div>

        <div className="table-scroll">
          <table className="data-table invoice-items-table">
            <caption className="sr-only">
              Invoice items, reservation state, and totals
            </caption>
            <thead>
              <tr>
                <th scope="col">Product</th>
                <th scope="col" className="numeric">Quantity</th>
                <th scope="col" className="numeric">Reserved</th>
                <th scope="col" className="numeric">Consumed</th>
                <th scope="col" className="numeric">Returned</th>
                <th scope="col" className="numeric">Damaged</th>
                <th scope="col" className="numeric">Still needed</th>
                <th scope="col" className="numeric">Unit price</th>
                <th scope="col" className="numeric">Line total</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.id}>
                  <td>{item.nameSnapshot}</td>
                  <td className="numeric">{item.quantity}</td>
                  <td className="numeric">{item.reservedQty}</td>
                  <td className="numeric">{item.consumedQty}</td>
                  <td className="numeric">{item.returnedQty}</td>
                  <td className="numeric">{item.damagedQty}</td>
                  <td className="numeric">
                    {item.hasShortage ? (
                      <StatusBadge tone="danger">
                        {item.remainingDemand}
                      </StatusBadge>
                    ) : (
                      item.remainingDemand
                    )}
                  </td>
                  <td className="numeric">{formatMoney(item.unitPrice)}</td>
                  <td className="numeric">{formatMoney(item.lineTotal)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <th className="numeric" colSpan="8" scope="row">
                  Total
                </th>
                <td className="numeric">{formatMoney(invoice.total)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </section>

      {canApprove || isVoidableStatus ? (
        <section className="panel invoice-action-bar" aria-label="Invoice actions">
          <div>
            <h2>Actions</h2>
            <p className="muted">
              Approval reserves stock in FIFO order. Voiding releases remaining
              reservations and preserves history.
            </p>
            {isVoidableStatus && !canVoid && voidBlockers.length > 0 ? (
              <ul className="invoice-void-blockers" role="status">
                {voidBlockers.map((blocker) => (
                  <li key={`${blocker.type}-${blocker.installationId}-${blocker.installationItemId ?? ''}`}>
                    {blocker.message}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
          <div className="invoice-action-buttons">
            {canApprove ? (
              <button
                className="primary-button"
                onClick={() => setConfirm({ busy: false, error: '' })}
                type="button"
              >
                Approve invoice
              </button>
            ) : null}
            {isVoidableStatus ? (
              <button
                className="danger-button"
                disabled={!canVoid}
                onClick={() => setModal('void')}
                title={
                  canVoid
                    ? undefined
                    : 'Resolve the listed installation or released-stock blockers first'
                }
                type="button"
              >
                Void invoice
              </button>
            ) : null}
          </div>
        </section>
      ) : (
        <section className="panel invoice-action-bar">
          <p className="muted">
            No further actions are available for a voided invoice.
          </p>
        </section>
      )}

      {confirm ? (
        <ConfirmDialog
          busy={confirm.busy}
          confirmLabel="Approve invoice"
          confirmVariant="primary"
          error={confirm.error}
          message={`Approve ${invoice.number}? Stock will be reserved for this invoice in FIFO order.`}
          onClose={() => {
            if (!confirm.busy) setConfirm(null)
          }}
          onConfirm={handleApprove}
          title={`Approve ${invoice.number}`}
        />
      ) : null}

      {modal === 'void' ? (
        <VoidInvoiceModal
          invoice={invoice}
          onClose={() => setModal(null)}
          onSubmit={handleVoid}
        />
      ) : null}
    </>
  )
}
