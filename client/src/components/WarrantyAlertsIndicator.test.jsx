import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../services/warranties.js', () => ({
  listWarrantyAlerts: vi.fn(),
}))

import WarrantyAlertsIndicator from './WarrantyAlertsIndicator.jsx'
import { listWarrantyAlerts } from '../services/warranties.js'

function renderIndicator() {
  return render(
    <MemoryRouter>
      <WarrantyAlertsIndicator />
    </MemoryRouter>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
})

afterEach(() => {
  cleanup()
})

describe('warranty alerts indicator', () => {
  it('shows the alert count and links to the warranty alert list', async () => {
    listWarrantyAlerts.mockResolvedValue({ items: [], total: 3 })

    renderIndicator()

    const link = await screen.findByRole('link', {
      name: 'Warranty alerts: 3',
    })

    expect(link).toHaveAttribute('href', '/warranties?alerts=1')
    expect(link).toHaveTextContent('3')
    expect(listWarrantyAlerts).toHaveBeenCalledWith({ limit: 1 })
  })

  it('hides the badge when no warranties need attention', async () => {
    listWarrantyAlerts.mockResolvedValue({ items: [], total: 0 })

    renderIndicator()

    const link = await screen.findByRole('link', { name: 'Warranty alerts' })

    expect(link).toHaveAttribute('href', '/warranties?alerts=1')
    expect(link).not.toHaveTextContent('0')
  })

  it('still renders the link when the alert request fails', async () => {
    listWarrantyAlerts.mockRejectedValue(new Error('Alerts unavailable'))

    renderIndicator()

    expect(
      await screen.findByRole('link', { name: 'Warranty alerts' }),
    ).toHaveAttribute('href', '/warranties?alerts=1')
  })
})
