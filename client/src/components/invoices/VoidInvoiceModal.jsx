import { useId, useState } from 'react'

import FormField from '../FormField.jsx'
import Modal from '../Modal.jsx'
import { MAX_VOID_REASON, validateVoidReason } from '../../lib/invoiceForm.js'

export default function VoidInvoiceModal({ invoice, onClose, onSubmit }) {
  const fieldId = useId()
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function handleSubmit(event) {
    event.preventDefault()
    setError('')

    const validationError = validateVoidReason(reason)

    if (validationError) {
      setError(validationError)
      return
    }

    setBusy(true)

    try {
      await onSubmit({ reason: reason.trim() })
    } catch (submitError) {
      setError(
        submitError?.message ||
          'Unable to void this invoice. Please try again.',
      )
      setBusy(false)
    }
  }

  return (
    <Modal
      onClose={busy ? () => {} : onClose}
      title={`Void ${invoice.number}`}
    >
      <form className="modal-form" noValidate onSubmit={handleSubmit}>
        <p className="muted modal-intro">
          Voiding is permanent. The invoice record is preserved, remaining
          reservations are released, and consumed or returned history stays
          intact.
        </p>

        <FormField
          error={error}
          hint={`${reason.length}/${MAX_VOID_REASON} characters`}
          htmlFor={`${fieldId}-void-reason`}
          label="Reason for voiding"
        >
          <textarea
            id={`${fieldId}-void-reason`}
            maxLength={MAX_VOID_REASON}
            name="reason"
            onChange={(event) => setReason(event.target.value)}
            placeholder="Explain why this invoice is being voided"
            rows={4}
            value={reason}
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
          <button className="danger-button" disabled={busy} type="submit">
            {busy ? 'Voiding…' : 'Void invoice'}
          </button>
        </div>
      </form>
    </Modal>
  )
}
