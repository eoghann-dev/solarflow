import { useId, useState } from 'react'

import FormField from '../FormField.jsx'
import Modal from '../Modal.jsx'
import {
  buildStockInPayload,
  hasErrors,
  validateStockInForm,
} from '../../lib/inventoryForm.js'

export default function StockInModal({ product, onClose, onSubmit }) {
  const fieldId = useId()
  const [values, setValues] = useState({ quantity: '', reference: '', notes: '' })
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

    const nextErrors = validateStockInForm(values)

    if (hasErrors(nextErrors)) {
      setErrors(nextErrors)
      return
    }

    setSubmitting(true)

    try {
      await onSubmit(buildStockInPayload(product.id, values))
      onClose()
    } catch (error) {
      setFormError(error?.message || 'Unable to receive stock. Please try again.')
      setSubmitting(false)
    }
  }

  return (
    <Modal onClose={onClose} title={`Receive stock · ${product.name}`}>
      <form className="modal-form" noValidate onSubmit={handleSubmit}>
        <p className="muted modal-intro">
          On hand: {product.onHand} · Reserved: {product.reserved} · Available: {product.available}
        </p>

        <div className="form-grid">
          <FormField error={errors.quantity} htmlFor={`${fieldId}-quantity`} label="Quantity received">
            <input
              id={`${fieldId}-quantity`}
              inputMode="numeric"
              name="quantity"
              onChange={(event) => updateField('quantity', event.target.value)}
              type="number"
              value={values.quantity}
            />
          </FormField>

          <FormField
            error={errors.reference}
            hint="Optional supplier reference or delivery note."
            htmlFor={`${fieldId}-reference`}
            label="Reference"
          >
            <input
              id={`${fieldId}-reference`}
              name="reference"
              onChange={(event) => updateField('reference', event.target.value)}
              type="text"
              value={values.reference}
            />
          </FormField>

          <FormField
            className="span-2"
            error={errors.notes}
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

        {formError ? <p className="form-error" role="alert">{formError}</p> : null}

        <div className="form-actions">
          <button className="secondary-button" onClick={onClose} type="button">
            Cancel
          </button>
          <button className="primary-button" disabled={submitting} type="submit">
            {submitting ? 'Receiving…' : 'Receive stock'}
          </button>
        </div>
      </form>
    </Modal>
  )
}
