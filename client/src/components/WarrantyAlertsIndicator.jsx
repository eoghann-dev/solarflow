import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'

import { listWarrantyAlerts } from '../services/warranties.js'

export default function WarrantyAlertsIndicator() {
  const [count, setCount] = useState(0)

  useEffect(() => {
    let active = true

    async function loadAlerts() {
      try {
        const result = await listWarrantyAlerts({ limit: 1 })

        if (active) {
          setCount(Number(result?.total ?? 0))
        }
      } catch {
        if (active) {
          setCount(0)
        }
      }
    }

    loadAlerts()

    return () => {
      active = false
    }
  }, [])

  return (
    <Link
      aria-label={
        count > 0 ? `Warranty alerts: ${count}` : 'Warranty alerts'
      }
      className="topbar-alert"
      title="Warranty alerts"
      to="/warranties?alerts=1"
    >
      <span aria-hidden="true">♢</span>
      {count > 0 ? (
        <span className="topbar-alert-badge" aria-hidden="true">
          {count > 99 ? '99+' : count}
        </span>
      ) : null}
    </Link>
  )
}
