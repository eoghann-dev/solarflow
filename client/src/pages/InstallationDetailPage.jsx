import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'

import ConfirmDialog from '../components/ConfirmDialog.jsx'
import ErrorState from '../components/ErrorState.jsx'
import LoadingState from '../components/LoadingState.jsx'
import PageHeader from '../components/PageHeader.jsx'
import StatusBadge from '../components/StatusBadge.jsx'
import InstallationActionModal from '../components/installations/InstallationActionModal.jsx'
import InstallationCancelModal from '../components/installations/InstallationCancelModal.jsx'
import InstallationEditModal from '../components/installations/InstallationEditModal.jsx'
import {
  ACTION_LABELS,
  canCancelInstallation,
  canCompleteInstallation,
  formatInstallationDate,
  formatInstallationDateTime,
  installationStatusLabel,
  installationStatusTone,
  isStandaloneInstallation,
  isTerminalStatus,
  nextPatchStatus,
  summarizeInstallation,
} from '../lib/installationForm.js'
import {
  cancelInstallation,
  completeInstallation,
  consumeInstallation,
  damageInstallation,
  getInstallation,
  releaseInstallation,
  returnInstallation,
  updateInstallation,
} from '../services/installations.js'

const NEXT_STATUS_LABELS = {
  SCHEDULED: 'Mark as scheduled',
  IN_PROGRESS: 'Start installation',
}

const ACTION_SUCCESS = {
  release: 'Stock released for this installation.',
  consume: 'Installed quantities recorded.',
  return: 'Undamaged units returned.',
  damage: 'Damaged units recorded.',
}

export default function InstallationDetailPage() {
  const { id } = useParams()
  const [refreshKey, setRefreshKey] = useState(0)
  const [state, setState] = useState({
    status: 'loading',
    installation: null,
    error: '',
  })
  const [successMessage, setSuccessMessage] = useState('')
  const [actionError, setActionError] = useState('')
  const [action, setAction] = useState(null)
  const [showEdit, setShowEdit] = useState(false)
  const [showCancel, setShowCancel] = useState(false)
  const [confirmComplete, setConfirmComplete] = useState(null)

  useEffect(() => {
    let active = true

    async function loadInstallation() {
      setState((current) => ({
        ...current,
        status: 'loading',
        error: '',
      }))

      try {
        const installation = await getInstallation(id)

        if (active) {
          setState({ status: 'ready', installation, error: '' })
        }
      } catch (error) {
        if (active) {
          setState({
            status: 'error',
            installation: null,
            error:
              error?.message ||
              'Unable to load this installation. Please try again.',
          })
        }
      }
    }

    loadInstallation()

    return () => {
      active = false
    }
  }, [id, refreshKey])

  if (state.status === 'loading') {
    return (
      <>
        <PageHeader
          actions={
            <Link className="secondary-button" to="/installations">
              Back to installations
            </Link>
          }
          eyebrow="Installations"
          title="Installation"
        />
        <section className="panel">
          <LoadingState message="Loading installation…" />
        </section>
      </>
    )
  }

  if (state.status === 'error') {
    return (
      <>
        <PageHeader
          actions={
            <Link className="secondary-button" to="/installations">
              Back to installations
            </Link>
          }
          eyebrow="Installations"
          title="Installation"
        />
        <section className="panel">
          <ErrorState
            message={state.error}
            onRetry={() => setRefreshKey((key) => key + 1)}
            title="Installation unavailable"
          />
        </section>
      </>
    )
  }

  const installation = state.installation
  const items = installation.items ?? []
  const summary = summarizeInstallation(installation)
  const standalone = isStandaloneInstallation(installation)
  const terminal = isTerminalStatus(installation.status)
  const nextStatus = nextPatchStatus(installation.status)
  const completeEnabled = canCompleteInstallation(installation)
  const cancelEnabled = canCancelInstallation(installation)
  const canRelease = items.some((item) => Number(item.releasable ?? 0) > 0)
  const canReconcile = items.some(
    (item) => Number(item.outstandingReleased ?? 0) > 0,
  )

  function replaceInstallation(updated, message) {
    setState({ status: 'ready', installation: updated, error: '' })
    setSuccessMessage(message)
    setActionError('')
  }

  async function handleAdvanceStatus() {
    if (!nextStatus) return

    try {
      const updated = await updateInstallation(installation.id, {
        status: nextStatus,
      })
      replaceInstallation(
        updated,
        `Installation ${updated.number} moved to ${installationStatusLabel(
          updated.status,
        ).toLowerCase()}.`,
      )
    } catch (error) {
      setActionError(
        error?.message || 'Unable to update the installation status.',
      )
    }
  }

  async function handleEdit(payload) {
    const updated = await updateInstallation(installation.id, payload)
    replaceInstallation(updated, 'Schedule and notes updated.')
  }

  async function handleActionSubmit(payload) {
    const handlers = {
      release: releaseInstallation,
      consume: consumeInstallation,
      return: returnInstallation,
      damage: damageInstallation,
    }

    const updated = await handlers[action](installation.id, payload)
    replaceInstallation(updated, ACTION_SUCCESS[action])
  }

  async function handleComplete() {
    if (!confirmComplete) return

    setConfirmComplete((current) => ({ ...current, busy: true, error: '' }))

    try {
      const updated = await completeInstallation(installation.id)
      replaceInstallation(
        updated,
        `Installation ${updated.number} completed. ${
          updated.warranties?.length ?? 0
        } warranty record(s) created.`,
      )
      setConfirmComplete(null)
    } catch (error) {
      setConfirmComplete((current) => ({
        ...current,
        busy: false,
        error:
          error?.message ||
          'Unable to complete this installation. Please try again.',
      }))
    }
  }

  async function handleCancel(payload) {
    const updated = await cancelInstallation(installation.id, payload)
    replaceInstallation(
      updated,
      `Installation ${updated.number} cancelled. Released stock was reconciled.`,
    )
  }

  return (
    <>
      <PageHeader
        actions={
          <div className="installation-detail-actions">
            <Link className="secondary-button" to="/installations">
              Back
            </Link>
            {installation.invoice ? (
              <Link
                className="secondary-button"
                to={`/invoices/${installation.invoice.id}`}
              >
                View invoice
              </Link>
            ) : null}
            {!terminal ? (
              <button
                className="secondary-button"
                onClick={() => setShowEdit(true)}
                type="button"
              >
                Edit schedule
              </button>
            ) : null}
          </div>
        }
        description={`For ${installation.customer?.name ?? 'a customer'}.`}
        eyebrow="Installations"
        title={installation.number}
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

      {actionError ? (
        <p className="form-error" role="alert">
          {actionError}
        </p>
      ) : null}

      <p className="installation-guidance">
        {standalone
          ? 'Standalone installation: release deducts on-hand stock immediately, return restores it, and completion finalizes the installed quantities without a second deduction.'
          : 'Invoice-backed installation: release moves reserved units onto the installation, consumption is recorded here, and completion deducts the installed quantities from stock.'}
      </p>

      <section className="panel installation-summary">
        <div className="installation-summary-head">
          <div className="installation-badges">
            <StatusBadge tone={installationStatusTone(installation.status)}>
              {installationStatusLabel(installation.status)}
            </StatusBadge>
            <StatusBadge tone={standalone ? 'info' : 'neutral'}>
              {standalone ? 'Standalone' : 'Invoice-backed'}
            </StatusBadge>
            {summary.outstanding > 0 ? (
              <StatusBadge tone="warning">
                {summary.outstanding} outstanding
              </StatusBadge>
            ) : null}
          </div>
          <div className="installation-summary-total">
            <span className="detail-label">Planned units</span>
            <strong>{summary.quantity}</strong>
          </div>
        </div>

        <dl className="installation-meta">
          <div>
            <dt className="detail-label">Customer</dt>
            <dd>{installation.customer?.name ?? '—'}</dd>
          </div>
          <div>
            <dt className="detail-label">Source</dt>
            <dd>
              {installation.invoice ? (
                <Link
                  className="text-link"
                  to={`/invoices/${installation.invoice.id}`}
                >
                  {installation.invoice.number}
                </Link>
              ) : (
                'Standalone'
              )}
            </dd>
          </div>
          <div>
            <dt className="detail-label">Scheduled</dt>
            <dd>{formatInstallationDateTime(installation.scheduledFor)}</dd>
          </div>
          <div>
            <dt className="detail-label">Completed</dt>
            <dd>{formatInstallationDateTime(installation.completedAt)}</dd>
          </div>
        </dl>

        {installation.notes ? (
          <div className="installation-notes">
            <span className="detail-label">Notes</span>
            <p>{installation.notes}</p>
          </div>
        ) : null}
      </section>

      <section className="panel installation-section">
        <div className="installation-section-header">
          <div>
            <h2>Stock progress</h2>
            <p className="muted">
              Released units must be consumed, returned, or damaged before the
              installation can be completed.
            </p>
          </div>
        </div>

        <dl className="installation-progress-meta">
          <div>
            <dt className="detail-label">Planned</dt>
            <dd>{summary.quantity}</dd>
          </div>
          <div>
            <dt className="detail-label">Released</dt>
            <dd>{summary.released}</dd>
          </div>
          <div>
            <dt className="detail-label">Consumed</dt>
            <dd>{summary.consumed}</dd>
          </div>
          <div>
            <dt className="detail-label">Returned</dt>
            <dd>{summary.returned}</dd>
          </div>
          <div>
            <dt className="detail-label">Damaged</dt>
            <dd>{summary.damaged}</dd>
          </div>
          <div>
            <dt className="detail-label">Outstanding</dt>
            <dd>{summary.outstanding}</dd>
          </div>
        </dl>
      </section>

      <section className="panel installation-section">
        <div className="installation-section-header">
          <div>
            <h2>Items</h2>
            <p className="muted">
              {standalone
                ? 'On-hand stock was reduced when these units were released.'
                : 'Released units are a subset of the invoice reservation.'}
            </p>
          </div>
        </div>

        <div className="table-scroll">
          <table className="data-table installation-items-table">
            <caption className="sr-only">
              Installation lines and their released, consumed, returned, and
              damaged quantities
            </caption>
            <thead>
              <tr>
                <th scope="col">Product</th>
                <th scope="col">Type</th>
                <th scope="col" className="numeric">Planned</th>
                <th scope="col" className="numeric">Released</th>
                <th scope="col" className="numeric">Consumed</th>
                <th scope="col" className="numeric">Returned</th>
                <th scope="col" className="numeric">Damaged</th>
                <th scope="col" className="numeric">Outstanding</th>
                <th scope="col" className="numeric">Releasable</th>
                <th scope="col" className="numeric">On hand</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.id}>
                  <td>
                    <div className="table-product">
                      <strong>{item.product?.name ?? `Product ${item.productId}`}</strong>
                      <span>{item.product?.sku ?? '—'}</span>
                    </div>
                  </td>
                  <td>
                    <StatusBadge tone={item.isStandalone ? 'info' : 'neutral'}>
                      {item.isStandalone ? 'Standalone' : 'Invoice'}
                    </StatusBadge>
                  </td>
                  <td className="numeric">{item.quantity}</td>
                  <td className="numeric">{item.releasedQty}</td>
                  <td className="numeric">{item.consumedQty}</td>
                  <td className="numeric">{item.returnedQty}</td>
                  <td className="numeric">{item.damagedQty}</td>
                  <td className="numeric">
                    {Number(item.outstandingReleased ?? 0) > 0 ? (
                      <StatusBadge tone="warning">
                        {item.outstandingReleased}
                      </StatusBadge>
                    ) : (
                      item.outstandingReleased
                    )}
                  </td>
                  <td className="numeric">{item.releasable}</td>
                  <td className="numeric">
                    {item.product?.onHand ?? '—'}
                    {item.isStandalone && item.product ? (
                      <span className="muted">
                        {' '}
                        ({item.product.available} available)
                      </span>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {!terminal ? (
        <section
          className="panel installation-action-bar"
          aria-label="Installation actions"
        >
          <div>
            <h2>Actions</h2>
            <p className="muted">
              {nextStatus
                ? 'Advance the status when the work is ready for the next stage.'
                : 'Release stock, record what was installed, and reconcile any leftovers.'}
            </p>
            {!completeEnabled ? (
              <p className="installation-complete-hint">
                {installation.status !== 'IN_PROGRESS'
                  ? 'Start the installation before completing it.'
                  : `${summary.outstanding} released unit(s) must be consumed, returned, or damaged before completion.`}
              </p>
            ) : null}
          </div>

          <div className="installation-action-groups">
            <div className="installation-action-buttons">
              {nextStatus ? (
                <button
                  className="primary-button"
                  onClick={handleAdvanceStatus}
                  type="button"
                >
                  {NEXT_STATUS_LABELS[nextStatus] ?? nextStatus}
                </button>
              ) : null}
              <button
                className="secondary-button"
                disabled={!canRelease}
                onClick={() => setAction('release')}
                title={
                  canRelease ? undefined : 'No units are currently releasable'
                }
                type="button"
              >
                {ACTION_LABELS.release}
              </button>
              <button
                className="secondary-button"
                disabled={!canReconcile}
                onClick={() => setAction('consume')}
                title={
                  canReconcile
                    ? undefined
                    : 'No released units are outstanding'
                }
                type="button"
              >
                {ACTION_LABELS.consume}
              </button>
              <button
                className="secondary-button"
                disabled={!canReconcile}
                onClick={() => setAction('return')}
                type="button"
              >
                {ACTION_LABELS.return}
              </button>
              <button
                className="secondary-button"
                disabled={!canReconcile}
                onClick={() => setAction('damage')}
                type="button"
              >
                {ACTION_LABELS.damage}
              </button>
            </div>

            <div className="installation-terminal-actions">
              <button
                className="primary-button"
                disabled={!completeEnabled}
                onClick={() =>
                  setConfirmComplete({ busy: false, error: '' })
                }
                title={
                  completeEnabled
                    ? undefined
                    : 'Complete is available only after all released stock is reconciled'
                }
                type="button"
              >
                Complete installation
              </button>
              <button
                className="danger-button"
                disabled={!cancelEnabled}
                onClick={() => setShowCancel(true)}
                type="button"
              >
                Cancel installation
              </button>
            </div>
          </div>
        </section>
      ) : (
        <section className="panel installation-action-bar">
          <p className="muted">
            {installation.status === 'COMPLETED'
              ? `Completed on ${formatInstallationDateTime(
                  installation.completedAt,
                )}.`
              : 'This installation was cancelled; its stock history is preserved.'}
          </p>
        </section>
      )}

      <section className="panel installation-section">
        <div className="installation-section-header">
          <div>
            <h2>Warranties</h2>
            <p className="muted">
              Completion creates one warranty per consumed line using the
              product&apos;s default duration.
            </p>
          </div>
        </div>

        {(installation.warranties ?? []).length === 0 ? (
          <p className="muted">No warranties have been generated yet.</p>
        ) : (
          <div className="table-scroll">
            <table className="data-table installation-warranties-table">
              <caption className="sr-only">
                Warranties generated by this installation
              </caption>
              <thead>
                <tr>
                  <th scope="col">Product</th>
                  <th scope="col" className="numeric">Quantity</th>
                  <th scope="col">Starts</th>
                  <th scope="col">Duration</th>
                  <th scope="col">Expires</th>
                </tr>
              </thead>
              <tbody>
                {installation.warranties.map((warranty) => (
                  <tr key={warranty.id}>
                    <td>{warranty.product?.name ?? `Product ${warranty.productId}`}</td>
                    <td className="numeric">{warranty.quantity}</td>
                    <td>{formatInstallationDate(warranty.startDate)}</td>
                    <td>{warranty.durationMonths} months</td>
                    <td>{formatInstallationDate(warranty.expiresAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {action ? (
        <InstallationActionModal
          action={action}
          installation={installation}
          onClose={() => setAction(null)}
          onSubmit={handleActionSubmit}
        />
      ) : null}

      {showEdit ? (
        <InstallationEditModal
          installation={installation}
          onClose={() => setShowEdit(false)}
          onSubmit={handleEdit}
        />
      ) : null}

      {showCancel ? (
        <InstallationCancelModal
          installation={installation}
          onClose={() => setShowCancel(false)}
          onSubmit={handleCancel}
        />
      ) : null}

      {confirmComplete ? (
        <ConfirmDialog
          busy={confirmComplete.busy}
          confirmLabel="Complete installation"
          confirmVariant="primary"
          error={confirmComplete.error}
          message={`Complete ${installation.number}? Consumed quantities will be finalized, invoice-backed stock will be deducted, and warranties will be created.`}
          onClose={() => {
            if (!confirmComplete.busy) setConfirmComplete(null)
          }}
          onConfirm={handleComplete}
          title={`Complete ${installation.number}`}
        />
      ) : null}
    </>
  )
}
