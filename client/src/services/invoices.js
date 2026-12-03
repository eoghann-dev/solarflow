import { API_BASE_URL, apiRequest } from './api.js'
import { buildQueryString } from './query.js'

export function listInvoices(params = {}) {
  return apiRequest(`/api/invoices${buildQueryString(params)}`)
}

export function getInvoice(id) {
  return apiRequest(`/api/invoices/${encodeURIComponent(id)}`)
}

export function approveInvoice(id) {
  return apiRequest(`/api/invoices/${encodeURIComponent(id)}/approve`, {
    method: 'POST',
  })
}

export function voidInvoice(id, payload) {
  return apiRequest(`/api/invoices/${encodeURIComponent(id)}/void`, {
    method: 'POST',
    body: payload,
  })
}

/**
 * The PDF endpoint is opened directly so the browser sends the session cookie
 * and handles the attachment download.
 */
export function invoicePdfUrl(id) {
  return `${API_BASE_URL}/api/invoices/${encodeURIComponent(id)}/pdf`
}
