import { apiRequest } from './api.js'
import { buildQueryString } from './query.js'

export function listWarranties(params = {}) {
  return apiRequest(`/api/warranties${buildQueryString(params)}`)
}

export function getWarranty(id) {
  return apiRequest(`/api/warranties/${encodeURIComponent(id)}`)
}

export function updateWarranty(id, payload) {
  return apiRequest(`/api/warranties/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: payload,
  })
}

export function listWarrantyAlerts(params = {}) {
  return apiRequest(`/api/alerts/warranties${buildQueryString(params)}`)
}
