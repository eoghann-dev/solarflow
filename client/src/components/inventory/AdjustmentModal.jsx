import { useId, useState } from 'react'

import FormField from '../FormField.jsx'
import Modal from '../Modal.jsx'
import {
  buildAdjustmentPayload,
  hasErrors,
  validateAdjustmentForm,
} from '../../lib/inventoryForm.js'

export default function AdjustmentModal({ product, onClose, onSubmit }) {
  const fieldId = useId()
  const [values, setValues] = useState({ delta: '', reason: '' })
  const [errors, setErrors] = useState({})
  const [formError, setFormError] = useState('')
  const [submitting, setSubmitting] = useState(false)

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

    const nextErrors = validateAdjustmentForm(values)

    if (hasErrors(nextErrors)) {
      setErrors(nextErrors)
      return
    }

    setSubmitting(true)

    try {
      await onSubmit(buildAdjustmentPayload(product.id, values))
      onClose()
    } catch (error) {
      setFormError(error?.message || 'Unable to adjust stock. Please try again.')
      setSubmitting(false)
    }
  }

  return (
    <Modal onClose={onClose} title={`Adjust stock · ${product.name}`}>
      <form className="modal-form" noValidate onSubmit={handleSubmit}>
        <p className="muted modal-intro">
          On hand: {product.onHand} · Reserved: {product.reserved} · Available: {product.available}
        </p>

        <div className="form-grid">
          <FormField
            error={errors.delta}
            hint="Use a negative number to reduce stock (for example -2)."
            htmlFor={`${fieldId}-delta`}
            label="Delta"
          >
            <input
              id={`${fieldId}-delta`}
              inputMode="numeric"
              name="delta"
              onChange={(event) => updateField('delta', event.target.value)}
              type="number"
              value={values.delta}
            />
          </FormField>

          <FormField
            className="span-2"
            error={errors.reason}
            hint="Required for every adjustment and shown in the movement history."
            htmlFor={`${fieldId}-reason`}
            label="Reason"
          >
            <textarea
              id={`${fieldId}-reason`}
              name="reason"
              onChange={(event) => updateField('reason', event.target.value)}
              rows={3}
              value={values.reason}
            />
          </FormField>
        </div>

        {formError ? <p className="form-error" role="alert">{formError}</p> : null}

        <div className="form-actions">
          <button className="secondary-button" onClick={onClose} type="button">
            Cancel
          </button>
          <button className="primary-button" disabled={submitting} type="submit">
            {submitting ? 'Saving…' : 'Save adjustment'}
          </button>
        </div>
      </form>
    </Modal>
  )
}
