import { useId, useState } from 'react'

import FormField from '../FormField.jsx'
import Modal from '../Modal.jsx'
import {
  buildCustomerPayload,
  customerToForm,
  hasErrors,
  validateCustomerForm,
} from '../../lib/customerForm.js'

export default function CustomerFormModal({ customer, onClose, onSubmit }) {
  const isEdit = Boolean(customer)
  const fieldId = useId()
  const [values, setValues] = useState(() => customerToForm(customer))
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

    const nextErrors = validateCustomerForm(values)

    if (hasErrors(nextErrors)) {
      setErrors(nextErrors)
      return
    }

    setSubmitting(true)

    try {
      await onSubmit(buildCustomerPayload(values))
      onClose()
    } catch (error) {
      setFormError(
        error?.message || 'Unable to save the customer. Please try again.',
      )
      setSubmitting(false)
    }
  }

  return (
    <Modal
      onClose={onClose}
      title={isEdit ? `Edit ${customer.name}` : 'New customer'}
    >
      <form className="modal-form" noValidate onSubmit={handleSubmit}>
        <div className="form-grid">
          <FormField
            error={errors.name}
            htmlFor={`${fieldId}-name`}
            label="Name"
          >
            <input
              id={`${fieldId}-name`}
              name="name"
              onChange={(event) => updateField('name', event.target.value)}
              type="text"
              value={values.name}
            />
          </FormField>

          <FormField
            error={errors.email}
            htmlFor={`${fieldId}-email`}
            label="Email"
          >
            <input
              id={`${fieldId}-email`}
              name="email"
              onChange={(event) => updateField('email', event.target.value)}
              type="email"
              value={values.email}
            />
          </FormField>

          <FormField
            error={errors.phone}
            htmlFor={`${fieldId}-phone`}
            label="Phone"
          >
            <input
              id={`${fieldId}-phone`}
              name="phone"
              onChange={(event) => updateField('phone', event.target.value)}
              type="tel"
              value={values.phone}
            />
          </FormField>

          <FormField
            className="span-2"
            error={errors.address}
            hint="Installation address for this customer."
            htmlFor={`${fieldId}-address`}
            label="Address"
          >
            <textarea
              id={`${fieldId}-address`}
              name="address"
              onChange={(event) => updateField('address', event.target.value)}
              rows={3}
              value={values.address}
            />
          </FormField>
        </div>

        {formError ? (
          <p className="form-error" role="alert">
            {formError}
          </p>
        ) : null}

        <div className="form-actions">
          <button className="secondary-button" onClick={onClose} type="button">
            Cancel
          </button>
          <button className="primary-button" disabled={submitting} type="submit">
            {submitting
              ? 'Saving…'
              : isEdit
                ? 'Save changes'
                : 'Create customer'}
          </button>
        </div>
      </form>
    </Modal>
  )
}
