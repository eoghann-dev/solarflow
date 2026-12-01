import EmptyState from '../components/EmptyState.jsx'
import PageHeader from '../components/PageHeader.jsx'

export default function PlaceholderPage({
  eyebrow = 'Workspace',
  title,
  description,
  emptyTitle,
  emptyMessage,
}) {
  return (
    <>
      <PageHeader description={description} eyebrow={eyebrow} title={title} />
      <section className="panel">
        <EmptyState message={emptyMessage} title={emptyTitle} />
      </section>
    </>
  )
}
