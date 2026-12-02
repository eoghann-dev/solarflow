import { useId, useState } from 'react'

import FormField from '../FormField.jsx'
import Modal from '../Modal.jsx'
import {
  dateInputToEndOfDayIso,
  isoToDateInput,
} from '../../lib/quotationForm.js'

export default function ValidityModal({ quotation, onClose, onSubmit }) {
  const fieldId = useId()
  const [value, setValue] = useState(() => initialValidity(quotation))
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function handleSubmit(event) {
    event.preventDefault()
    setError('')

    const validUntil = dateInputToEndOfDayIso(value)

    if (!validUntil) {
      setError('Enter a valid date.')
      return
    }

    setBusy(true)

    try {
      await onSubmit({ validUntil })
    } catch (submitError) {
      setError(
        submitError?.message ||
          'Unable to update the validity date. Please try again.',
      )
      setBusy(false)
    }
  }

  return (
    <Modal onClose={busy ? () => {} : onClose} title="Extend validity">
      <form className="modal-form" noValidate onSubmit={handleSubmit}>
        <p className="muted modal-intro">
          Extend the validity of {quotation.number}. Approval and conversion
          remain blocked until the new date is in the future.
        </p>

        <FormField
          error={error}
          hint="The quotation stays valid through the selected date."
          htmlFor={`${fieldId}-valid-until`}
          label="New valid until date"
        >
          <input
            id={`${fieldId}-valid-until`}
            name="validUntil"
            onChange={(event) => setValue(event.target.value)}
            type="date"
            value={value}
          />
        </FormField>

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
            {busy ? 'Saving…' : 'Extend validity'}
          </button>
        </div>
      </form>
    </Modal>
  )
}

function initialValidity(quotation) {
  const existing = isoToDateInput(quotation?.validUntil)

  if (existing) {
    return existing
  }

  const future = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000)

  return isoToDateInput(future.toISOString())
}
