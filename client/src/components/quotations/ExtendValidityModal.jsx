import { useState } from 'react'

import FormField from '../FormField.jsx'
import Modal from '../Modal.jsx'
import {
  dateInputToEndOfDayIso,
  toDateInput,
  todayDateInput,
} from '../../lib/quotationForm.js'

export default function ExtendValidityModal({ quotation, onClose, onSubmit }) {
  const [validUntil, setValidUntil] = useState(
    () => toDateInput(quotation.validUntil) || todayDateInput(),
  )
  const [error, setError] = useState('')
  const [formError, setFormError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  async function handleSubmit(event) {
    event.preventDefault()
    setFormError('')

    const iso = dateInputToEndOfDayIso(validUntil)

    if (!iso) {
      setError('Enter a valid validity date')
      return
    }

    if (new Date(iso).getTime() < Date.now()) {
      setError('Validity must be in the future to unlock approval')
      return
    }

    setError('')
    setSubmitting(true)

    try {
      await onSubmit(iso)
      onClose()
    } catch (submitError) {
      setFormError(
        submitError?.message ||
          'Unable to extend this quotation. Please try again.',
      )
      setSubmitting(false)
    }
  }

  return (
    <Modal onClose={submitting ? () => {} : onClose} title="Extend validity">
      <form className="modal-form" noValidate onSubmit={handleSubmit}>
        <p className="muted modal-intro">
          Set a future validity date for {quotation.number}. Extending validity
          does not create a new quotation.
        </p>

        <FormField
          error={error}
          htmlFor="quotation-extended-valid-until"
          label="New valid-until date"
        >
          <input
            id="quotation-extended-valid-until"
            name="validUntil"
            onChange={(event) => {
              setValidUntil(event.target.value)
              setError('')
            }}
            type="date"
            value={validUntil}
          />
        </FormField>

        {formError ? (
          <p className="form-error" role="alert">
            {formError}
          </p>
        ) : null}

        <div className="form-actions">
          <button
            className="secondary-button"
            disabled={submitting}
            onClick={onClose}
            type="button"
          >
            Cancel
          </button>
          <button className="primary-button" disabled={submitting} type="submit">
            {submitting ? 'Saving…' : 'Extend validity'}
          </button>
        </div>
      </form>
    </Modal>
  )
}
