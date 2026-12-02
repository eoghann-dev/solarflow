import { apiRequest } from './api.js'
import { buildQueryString } from './query.js'

export function listCustomers(params = {}) {
  return apiRequest(`/api/customers${buildQueryString(params)}`)
}

export function getCustomer(id) {
  return apiRequest(`/api/customers/${encodeURIComponent(id)}`)
}

export function createCustomer(payload) {
  return apiRequest('/api/customers', {
    method: 'POST',
    body: payload,
  })
}

export function updateCustomer(id, payload) {
  return apiRequest(`/api/customers/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: payload,
  })
}

export function deleteCustomer(id) {
  return apiRequest(`/api/customers/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })
}
