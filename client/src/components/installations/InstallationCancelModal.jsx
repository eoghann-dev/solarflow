import { useId, useState } from 'react'

import FormField from '../FormField.jsx'
import Modal from '../Modal.jsx'

const MAX_CANCEL_REASON = 500

export default function InstallationCancelModal({
  installation,
  onClose,
  onSubmit,
}) {
  const fieldId = useId()
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function handleSubmit(event) {
    event.preventDefault()
    setError('')

    const trimmed = reason.trim()

    if (trimmed.length > MAX_CANCEL_REASON) {
      setError(`Reason must be ${MAX_CANCEL_REASON} characters or fewer`)
      return
    }

    setBusy(true)

    try {
      await onSubmit({ reason: trimmed || null })
      onClose()
    } catch (submitError) {
      setError(
        submitError?.message ||
          'Unable to cancel this installation. Please try again.',
      )
      setBusy(false)
    }
  }

  return (
    <Modal
      onClose={busy ? () => {} : onClose}
      title={`Cancel ${installation.number}`}
    >
      <form className="modal-form" noValidate onSubmit={handleSubmit}>
        <p className="muted modal-intro">
          Cancellation is final. Consumed quantities stay installed, usable
          released stock returns to the warehouse, and any invoice-backed
          consumption is deducted from stock.
        </p>

        <FormField
          error={error}
          hint={`${reason.length}/${MAX_CANCEL_REASON} characters`}
          htmlFor={`${fieldId}-cancel-reason`}
          label="Reason (optional)"
        >
          <textarea
            id={`${fieldId}-cancel-reason`}
            maxLength={MAX_CANCEL_REASON}
            name="reason"
            onChange={(event) => setReason(event.target.value)}
            placeholder="Explain why this installation is being cancelled"
            rows={3}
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
            Keep installation
          </button>
          <button className="danger-button" disabled={busy} type="submit">
            {busy ? 'Cancelling…' : 'Cancel installation'}
          </button>
        </div>
      </form>
    </Modal>
  )
}
