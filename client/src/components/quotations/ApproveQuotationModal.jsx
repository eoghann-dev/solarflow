import { useId, useState } from 'react'

import FormField from '../FormField.jsx'
import Modal from '../Modal.jsx'
import { datetimeLocalValue } from '../../lib/quotationForm.js'

export default function ApproveQuotationModal({ quotation, onClose, onSubmit }) {
  const fieldId = useId()
  const [value, setValue] = useState(() => datetimeLocalValue())
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function handleSubmit(event) {
    event.preventDefault()
    setError('')

    const approvedAt = new Date(value)

    if (!value || Number.isNaN(approvedAt.getTime())) {
      setError('Enter the date and time the customer approved the quotation.')
      return
    }

    setBusy(true)

    try {
      await onSubmit({ customerApprovedAt: approvedAt.toISOString() })
    } catch (submitError) {
      setError(
        submitError?.message ||
          'Unable to approve the quotation. Please try again.',
      )
      setBusy(false)
    }
  }

  return (
    <Modal
      onClose={busy ? () => {} : onClose}
      title={`Approve ${quotation.number}`}
    >
      <form className="modal-form" noValidate onSubmit={handleSubmit}>
        <p className="muted modal-intro">
          Record when the customer approved this quotation. The owner approval
          timestamp is captured when you confirm.
        </p>

        <FormField
          error={error}
          hint="This is the customer's approval date and time, not the quote creation date."
          htmlFor={`${fieldId}-approved-at`}
          label="Customer approval date and time"
        >
          <input
            id={`${fieldId}-approved-at`}
            name="customerApprovedAt"
            onChange={(event) => setValue(event.target.value)}
            type="datetime-local"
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
            {busy ? 'Approving…' : 'Approve quotation'}
          </button>
        </div>
      </form>
    </Modal>
  )
}
