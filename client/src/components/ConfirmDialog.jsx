import Modal from './Modal.jsx'

export default function ConfirmDialog({
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  confirmVariant = 'danger',
  busy = false,
  error = '',
  onConfirm,
  onClose,
}) {
  return (
    <Modal onClose={busy ? () => {} : onClose} title={title}>
      <p className="muted modal-intro">{message}</p>

      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}

      <div className="form-actions">
        <button
          className="secondary-button"
          disabled={busy}
          onClick={onClose}
          type="button"
        >
          {cancelLabel}
        </button>
        <button
          className={
            confirmVariant === 'primary' ? 'primary-button' : 'danger-button'
          }
          disabled={busy}
          onClick={onConfirm}
          type="button"
        >
          {busy ? 'Working…' : confirmLabel}
        </button>
      </div>
    </Modal>
  )
}
