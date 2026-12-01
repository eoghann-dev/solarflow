import { apiRequest } from './api.js'
import { buildQueryString } from './query.js'

export function listProducts(params = {}) {
  return apiRequest(`/api/products${buildQueryString(params)}`)
}

export function getProduct(id) {
  return apiRequest(`/api/products/${encodeURIComponent(id)}`)
}

export function createProduct(payload) {
  return apiRequest('/api/products', {
    method: 'POST',
    body: payload,
  })
}

export function updateProduct(id, payload) {
  return apiRequest(`/api/products/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: payload,
  })
}

export function deleteProduct(id) {
  return apiRequest(`/api/products/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })
}
