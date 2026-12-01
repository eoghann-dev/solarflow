export default function EmptyState({ title, message, action }) {
  return (
    <div className="state-panel state-panel-empty">
      <span className="state-icon" aria-hidden="true">◇</span>
      <div>
        <h2>{title}</h2>
        {message ? <p>{message}</p> : null}
        {action ?? null}
      </div>
    </div>
  )
}
