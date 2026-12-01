import { Link } from 'react-router-dom'

import PageHeader from '../components/PageHeader.jsx'

export default function NotFoundPage() {
  return (
    <>
      <PageHeader
        description="The page you requested does not exist or may have moved."
        eyebrow="Not found"
        title="Page not found"
      />
      <section className="panel">
        <div className="state-panel state-panel-empty">
          <span className="state-icon" aria-hidden="true">?</span>
          <div>
            <h2>We could not find that page</h2>
            <p>Check the address or return to the dashboard to continue working.</p>
            <Link className="primary-button inline-button" to="/">Back to dashboard</Link>
          </div>
        </div>
      </section>
    </>
  )
}
