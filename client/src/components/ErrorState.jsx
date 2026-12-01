export default function ErrorState({
  title = 'Something went wrong',
  message = 'The requested data could not be loaded. Please try again.',
  onRetry,
  retryLabel = 'Try again',
}) {
  return (
    <div className="state-panel state-panel-error" role="alert">
      <span className="state-icon" aria-hidden="true">!</span>
      <div>
        <h2>{title}</h2>
        <p>{message}</p>
        {onRetry ? (
          <button className="secondary-button" onClick={onRetry} type="button">
            {retryLabel}
          </button>
        ) : null}
      </div>
    </div>
  )
}
