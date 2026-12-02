import { API_BASE_URL, apiRequest } from './api.js'
import { buildQueryString } from './query.js'

export function listQuotations(params = {}) {
  return apiRequest(`/api/quotations${buildQueryString(params)}`)
}

export function getQuotation(id) {
  return apiRequest(`/api/quotations/${encodeURIComponent(id)}`)
}

export function createQuotation(payload) {
  return apiRequest('/api/quotations', {
    method: 'POST',
    body: payload,
  })
}

export function updateQuotation(id, payload) {
  return apiRequest(`/api/quotations/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: payload,
  })
}

export function approveQuotation(id, payload) {
  return apiRequest(`/api/quotations/${encodeURIComponent(id)}/approve`, {
    method: 'POST',
    body: payload,
  })
}

export function rejectQuotation(id) {
  return apiRequest(`/api/quotations/${encodeURIComponent(id)}/reject`, {
    method: 'POST',
  })
}

export function updateQuotationValidity(id, payload) {
  return apiRequest(`/api/quotations/${encodeURIComponent(id)}/validity`, {
    method: 'PATCH',
    body: payload,
  })
}

export function convertQuotation(id) {
  return apiRequest(`/api/quotations/${encodeURIComponent(id)}/convert`, {
    method: 'POST',
  })
}

/**
 * The PDF endpoint is opened directly so the browser sends the session cookie
 * and handles the attachment download.
 */
export function quotationPdfUrl(id) {
  return `${API_BASE_URL}/api/quotations/${encodeURIComponent(id)}/pdf`
}
