import { useId, useState } from 'react'

import FormField from '../FormField.jsx'
import Modal from '../Modal.jsx'
import {
  buildProductPayload,
  hasErrors,
  productToForm,
  validateProductForm,
} from '../../lib/inventoryForm.js'

export default function ProductFormModal({ product, onClose, onSubmit }) {
  const isEdit = Boolean(product)
  const fieldId = useId()
  const [values, setValues] = useState(() => productToForm(product))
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

    const nextErrors = validateProductForm(values, { isEdit })

    if (hasErrors(nextErrors)) {
      setErrors(nextErrors)
      return
    }

    setSubmitting(true)

    try {
      await onSubmit(buildProductPayload(values, { isEdit }))
      onClose()
    } catch (error) {
      setFormError(error?.message || 'Unable to save the product. Please try again.')
      setSubmitting(false)
    }
  }

  return (
    <Modal onClose={onClose} title={isEdit ? `Edit ${product.name}` : 'New product'}>
      <form className="modal-form" noValidate onSubmit={handleSubmit}>
        <div className="form-grid">
          <FormField error={errors.name} htmlFor={`${fieldId}-name`} label="Name">
            <input
              id={`${fieldId}-name`}
              name="name"
              onChange={(event) => updateField('name', event.target.value)}
              type="text"
              value={values.name}
            />
          </FormField>

          <FormField error={errors.sku} htmlFor={`${fieldId}-sku`} label="SKU">
            <input
              id={`${fieldId}-sku`}
              name="sku"
              onChange={(event) => updateField('sku', event.target.value)}
              type="text"
              value={values.sku}
            />
          </FormField>

          {!isEdit ? (
            <FormField
              error={errors.onHand}
              hint="Initial stock is recorded as the starting on-hand count."
              htmlFor={`${fieldId}-onHand`}
              label="Opening stock"
            >
              <input
                id={`${fieldId}-onHand`}
                inputMode="numeric"
                name="onHand"
                onChange={(event) => updateField('onHand', event.target.value)}
                type="number"
                value={values.onHand}
              />
            </FormField>
          ) : null}

          <FormField
            error={errors.lowStockThreshold}
            hint="Alerts appear when available is at or below this number. Use 0 to disable."
            htmlFor={`${fieldId}-threshold`}
            label="Low-stock threshold"
          >
            <input
              id={`${fieldId}-threshold`}
              inputMode="numeric"
              name="lowStockThreshold"
              onChange={(event) => updateField('lowStockThreshold', event.target.value)}
              type="number"
              value={values.lowStockThreshold}
            />
          </FormField>

          <FormField error={errors.unitCost} htmlFor={`${fieldId}-cost`} label="Unit cost">
            <input
              id={`${fieldId}-cost`}
              inputMode="decimal"
              name="unitCost"
              onChange={(event) => updateField('unitCost', event.target.value)}
              type="number"
              value={values.unitCost}
            />
          </FormField>

          <FormField error={errors.unitPrice} htmlFor={`${fieldId}-price`} label="Unit price">
            <input
              id={`${fieldId}-price`}
              inputMode="decimal"
              name="unitPrice"
              onChange={(event) => updateField('unitPrice', event.target.value)}
              type="number"
              value={values.unitPrice}
            />
          </FormField>

          <FormField
            error={errors.defaultWarrantyMonths}
            hint="Used when an installation creates a warranty for this product."
            htmlFor={`${fieldId}-warranty`}
            label="Default warranty (months)"
          >
            <input
              id={`${fieldId}-warranty`}
              inputMode="numeric"
              name="defaultWarrantyMonths"
              onChange={(event) => updateField('defaultWarrantyMonths', event.target.value)}
              type="number"
              value={values.defaultWarrantyMonths}
            />
          </FormField>
        </div>

        {formError ? <p className="form-error" role="alert">{formError}</p> : null}

        <div className="form-actions">
          <button className="secondary-button" onClick={onClose} type="button">
            Cancel
          </button>
          <button className="primary-button" disabled={submitting} type="submit">
            {submitting ? 'Saving…' : isEdit ? 'Save changes' : 'Create product'}
          </button>
        </div>
      </form>
    </Modal>
  )
}
