const TONES = new Set(['neutral', 'success', 'warning', 'danger', 'info'])

export default function StatusBadge({ tone = 'neutral', children }) {
  const normalized = TONES.has(tone) ? tone : 'neutral'

  return <span className={`status-badge status-badge-${normalized}`}>{children}</span>
}
