import { useId, useState } from 'react'

import FormField from '../FormField.jsx'
import Modal from '../Modal.jsx'
import {
  ACTION_DESCRIPTIONS,
  ACTION_LABELS,
  actionMaxQuantity,
  buildActionPayload,
  hasActionErrors,
  MAX_DAMAGE_REASON,
  validateActionForm,
} from '../../lib/installationForm.js'

const SUBMIT_LABELS = {
  release: 'Release stock',
  consume: 'Record installed quantities',
  return: 'Return undamaged units',
  damage: 'Record damage',
}

export default function InstallationActionModal({
  installation,
  action,
  onClose,
  onSubmit,
}) {
  const fieldId = useId()
  const [quantities, setQuantities] = useState({})
  const [reason, setReason] = useState('')
  const [errors, setErrors] = useState({})
  const [formError, setFormError] = useState('')
  const [busy, setBusy] = useState(false)

  const label = ACTION_LABELS[action] ?? action
  const items = installation?.items ?? []
  const actionable = items.filter(
    (item) => actionMaxQuantity(item, action) > 0,
  )

  function updateQuantity(itemId, value) {
    setQuantities((current) => ({ ...current, [itemId]: value }))
    setErrors((current) => {
      if (!current[itemId] && !current.form) return current

      const next = { ...current }
      delete next[itemId]
      delete next.form
      return next
    })
  }

  async function handleSubmit(event) {
    event.preventDefault()
    setFormError('')

    const nextErrors = validateActionForm(
      action,
      installation,
      quantities,
      reason,
    )

    if (hasActionErrors(nextErrors)) {
      setErrors(nextErrors)
      return
    }

    setBusy(true)

    try {
      await onSubmit(
        buildActionPayload(action, installation, quantities, reason),
      )
      onClose()
    } catch (error) {
      setFormError(
        error?.message || `Unable to ${label.toLowerCase()}. Please try again.`,
      )
      setBusy(false)
    }
  }

  return (
    <Modal
      onClose={busy ? () => {} : onClose}
      title={`${label} · ${installation.number}`}
    >
      <form className="modal-form" noValidate onSubmit={handleSubmit}>
        <p className="muted modal-intro">{ACTION_DESCRIPTIONS[action]}</p>

        {actionable.length === 0 ? (
          <p className="form-field-error" role="alert">
            No lines currently allow this action.
          </p>
        ) : (
          <div className="installation-action-lines">
            {actionable.map((item) => {
              const max = actionMaxQuantity(item, action)

              return (
                <div className="installation-action-line" key={item.id}>
                  <div>
                    <strong>{item.product?.name ?? `Product ${item.productId}`}</strong>
                    <span className="muted">
                      {' '}
                      · {item.isStandalone ? 'Standalone' : 'Invoice-backed'}
                    </span>
                    <p className="muted">
                      Max {max} unit(s) · Released {item.releasedQty} · Outstanding{' '}
                      {item.outstandingReleased}
                    </p>
                  </div>

                  <FormField
                    error={errors[item.id]}
                    htmlFor={`${fieldId}-qty-${item.id}`}
                    label={`Quantity for ${item.product?.name ?? item.productId}`}
                  >
                    <input
                      id={`${fieldId}-qty-${item.id}`}
                      max={max}
                      min="0"
                      name={`quantity-${item.id}`}
                      onChange={(event) =>
                        updateQuantity(item.id, event.target.value)
                      }
                      placeholder="0"
                      step="1"
                      type="number"
                      value={quantities[item.id] ?? ''}
                    />
                  </FormField>
                </div>
              )
            })}
          </div>
        )}

        {action === 'damage' ? (
          <FormField
            error={errors.reason}
            hint={`${reason.length}/${MAX_DAMAGE_REASON} characters`}
            htmlFor={`${fieldId}-damage-reason`}
            label="Damage reason"
          >
            <textarea
              id={`${fieldId}-damage-reason`}
              maxLength={MAX_DAMAGE_REASON}
              name="reason"
              onChange={(event) => {
                setReason(event.target.value)
                setErrors((current) => {
                  if (!current.reason) return current

                  const next = { ...current }
                  delete next.reason
                  return next
                })
              }}
              placeholder="Describe the damage"
              rows={3}
              value={reason}
            />
          </FormField>
        ) : null}

        {errors.form ? (
          <p className="form-field-error" role="alert">
            {errors.form}
          </p>
        ) : null}

        {formError ? (
          <p className="form-error" role="alert">
            {formError}
          </p>
        ) : null}

        <div className="form-actions">
          <button
            className="secondary-button"
            disabled={busy}
            onClick={onClose}
            type="button"
          >
            Cancel
          </button>
          <button
            className={
              action === 'damage' ? 'danger-button' : 'primary-button'
            }
            disabled={busy || actionable.length === 0}
            type="submit"
          >
            {busy ? 'Working…' : SUBMIT_LABELS[action] ?? label}
          </button>
        </div>
      </form>
    </Modal>
  )
}
