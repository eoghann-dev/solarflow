import { apiRequest } from './api.js'
import { buildQueryString } from './query.js'

export function stockIn(payload) {
  return apiRequest('/api/inventory/stock-in', {
    method: 'POST',
    body: payload,
  })
}

export function adjustStock(payload) {
  return apiRequest('/api/inventory/adjustments', {
    method: 'POST',
    body: payload,
  })
}

export function listMovements(params = {}) {
  return apiRequest(`/api/inventory/movements${buildQueryString(params)}`)
}

export function listAlerts() {
  return apiRequest('/api/inventory/alerts')
}

export function allocateReservations(payload = {}) {
  return apiRequest('/api/inventory/reservations/allocate', {
    method: 'POST',
    body: payload,
  })
}
