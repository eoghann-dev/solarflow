import { useId, useState } from 'react'

import FormField from '../FormField.jsx'
import Modal from '../Modal.jsx'
import {
  hasFormErrors,
  MAX_INSTALLATION_NOTES,
  toDateTimeLocal,
  validateInstallationSchedule,
} from '../../lib/installationForm.js'

export default function InstallationEditModal({
  installation,
  onClose,
  onSubmit,
}) {
  const fieldId = useId()
  const [values, setValues] = useState({
    customerId: String(installation.customerId),
    mode: installation.invoiceId ? 'invoice' : 'standalone',
    scheduledFor: toDateTimeLocal(installation.scheduledFor),
    notes: installation.notes ?? '',
  })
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

    const nextErrors = validateInstallationSchedule(values)

    if (hasFormErrors(nextErrors)) {
      setErrors(nextErrors)
      return
    }

    setBusy(true)

    try {
      await onSubmit({
        scheduledFor: values.scheduledFor
          ? new Date(values.scheduledFor).toISOString()
          : null,
        notes: values.notes?.trim() ? values.notes.trim() : null,
      })
      onClose()
    } catch (error) {
      setFormError(
        error?.message ||
          'Unable to update the installation. Please try again.',
      )
      setBusy(false)
    }
  }

  return (
    <Modal
      onClose={busy ? () => {} : onClose}
      title={`Edit ${installation.number}`}
    >
      <form className="modal-form" noValidate onSubmit={handleSubmit}>
        <div className="form-grid">
          <FormField
            error={errors.scheduledFor}
            htmlFor={`${fieldId}-schedule`}
            label="Scheduled for"
          >
            <input
              id={`${fieldId}-schedule`}
              name="scheduledFor"
              onChange={(event) =>
                updateField('scheduledFor', event.target.value)
              }
              type="datetime-local"
              value={values.scheduledFor}
            />
          </FormField>

          <FormField
            className="span-2"
            error={errors.notes}
            hint={`${values.notes.length}/${MAX_INSTALLATION_NOTES} characters`}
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
