import EmptyState from '../components/EmptyState.jsx'
import PageHeader from '../components/PageHeader.jsx'
import { useAuth } from '../app/useAuth.js'

export default function DashboardPage() {
  const { user } = useAuth()

  return (
    <>
      <PageHeader
        description="Here is what is happening across your business today."
        eyebrow={new Date().toLocaleDateString(undefined, {
          weekday: 'long',
          month: 'long',
          day: 'numeric',
          year: 'numeric',
        })}
        title={`Welcome back, ${user?.username ?? 'Administrator'}`}
      />

      <section className="panel">
        <EmptyState
          message="Live summaries, low-stock alerts, and recent activity will appear here once the inventory and document modules are connected."
          title="Dashboard data is on its way"
        />
      </section>
    </>
  )
}
