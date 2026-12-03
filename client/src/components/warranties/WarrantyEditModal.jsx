import { useId, useState } from 'react'

import FormField from '../FormField.jsx'
import Modal from '../Modal.jsx'
import {
  buildWarrantyPayload,
  formatWarrantyDate,
  hasWarrantyErrors,
  MAX_WARRANTY_DURATION_MONTHS,
  MAX_WARRANTY_NOTES,
  MAX_WARRANTY_SERIAL_NUMBER,
  validateWarrantyForm,
  warrantyFormValues,
} from '../../lib/warrantyForm.js'

export default function WarrantyEditModal({ warranty, onClose, onSubmit }) {
  const fieldId = useId()
  const [values, setValues] = useState(() => warrantyFormValues(warranty))
  const [errors, setErrors] = useState({})
  const [formError, setFormError] = useState('')
  const [busy, setBusy] = useState(false)

  function updateField(field, value) {
    setValues((current) => ({ ...current, [field]: value }))
    setErrors((current) => {
      if (!current[field]) return current

      const next = { ...current }
      delete next[field]
      return next
    })
  }

  async function handleSubmit(event) {
    event.preventDefault()
    setFormError('')

    const nextErrors = validateWarrantyForm(values)

    if (hasWarrantyErrors(nextErrors)) {
      setErrors(nextErrors)
      return
    }

    setBusy(true)

    try {
      await onSubmit(buildWarrantyPayload(values))
      onClose()
    } catch (error) {
      setFormError(
        error?.message || 'Unable to update this warranty. Please try again.',
      )
      setBusy(false)
    }
  }

  return (
    <Modal
      onClose={busy ? () => {} : onClose}
      title={`Edit warranty ${warranty.id}`}
    >
      <div className="warranty-modal-summary">
        <div>
          <span className="detail-label">Product</span>
          <p>{warranty.product?.name ?? `Product ${warranty.productId}`}</p>
        </div>
        <div>
          <span className="detail-label">Current expiry</span>
          <p>{formatWarrantyDate(warranty.expiresAt)}</p>
        </div>
      </div>

      <form className="modal-form" noValidate onSubmit={handleSubmit}>
        <div className="form-grid">
          <FormField
            error={errors.startDate}
            hint="Expiry is recomputed from the start date and duration."
            htmlFor={`${fieldId}-start`}
            label="Start date"
          >
            <input
              id={`${fieldId}-start`}
              name="startDate"
              onChange={(event) => updateField('startDate', event.target.value)}
              type="date"
              value={values.startDate}
            />
          </FormField>

          <FormField
            error={errors.durationMonths}
            hint={`0–${MAX_WARRANTY_DURATION_MONTHS} months`}
            htmlFor={`${fieldId}-duration`}
            label="Duration (months)"
          >
            <input
              id={`${fieldId}-duration`}
              min="0"
              name="durationMonths"
              onChange={(event) =>
                updateField('durationMonths', event.target.value)
              }
              step="1"
              type="number"
              value={values.durationMonths}
            />
          </FormField>

          <FormField
            className="span-2"
            error={errors.serialNumber}
            hint={`${values.serialNumber.length}/${MAX_WARRANTY_SERIAL_NUMBER} characters`}
            htmlFor={`${fieldId}-serial`}
            label="Serial number"
          >
            <input
              id={`${fieldId}-serial`}
              name="serialNumber"
              onChange={(event) =>
                updateField('serialNumber', event.target.value)
              }
              value={values.serialNumber}
            />
          </FormField>

          <FormField
            className="span-2"
            error={errors.notes}
            hint={`${values.notes.length}/${MAX_WARRANTY_NOTES} characters`}
            htmlFor={`${fieldId}-notes`}
            label="Notes"
          >
            <textarea
              id={`${fieldId}-notes`}
              name="notes"
              onChange={(event) => updateField('notes', event.target.value)}
              rows={3}
              value={values.notes}
            />
          </FormField>
        </div>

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
          <button className="primary-button" disabled={busy} type="submit">
            {busy ? 'Saving…' : 'Save changes'}
          </button>
        </div>
      </form>
    </Modal>
  )
}
