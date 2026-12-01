export default function FormField({
  label,
  htmlFor,
  hint,
  error,
  children,
  className = '',
}) {
  return (
    <div className={`form-field ${className}`.trim()}>
      <label htmlFor={htmlFor}>{label}</label>
      {children}
      {hint ? <span className="form-hint">{hint}</span> : null}
      {error ? <span className="form-field-error">{error}</span> : null}
    </div>
  )
}
