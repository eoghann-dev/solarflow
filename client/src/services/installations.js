import { apiRequest } from './api.js'
import { buildQueryString } from './query.js'

export function listInstallations(params = {}) {
  return apiRequest(`/api/installations${buildQueryString(params)}`)
}

export function getInstallation(id) {
  return apiRequest(`/api/installations/${encodeURIComponent(id)}`)
}

export function createInstallation(payload) {
  return apiRequest('/api/installations', {
    method: 'POST',
    body: payload,
  })
}

export function updateInstallation(id, payload) {
  return apiRequest(`/api/installations/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: payload,
  })
}

export function releaseInstallation(id, payload) {
  return apiRequest(
    `/api/installations/${encodeURIComponent(id)}/release`,
    {
      method: 'POST',
      body: payload,
    },
  )
}

export function consumeInstallation(id, payload) {
  return apiRequest(
    `/api/installations/${encodeURIComponent(id)}/consume`,
    {
      method: 'POST',
      body: payload,
    },
  )
}

export function returnInstallation(id, payload) {
  return apiRequest(`/api/installations/${encodeURIComponent(id)}/return`, {
    method: 'POST',
    body: payload,
  })
}

export function damageInstallation(id, payload) {
  return apiRequest(`/api/installations/${encodeURIComponent(id)}/damage`, {
    method: 'POST',
    body: payload,
  })
}

export function completeInstallation(id) {
  return apiRequest(
    `/api/installations/${encodeURIComponent(id)}/complete`,
    {
      method: 'POST',
    },
  )
}

export function cancelInstallation(id, payload = {}) {
  return apiRequest(`/api/installations/${encodeURIComponent(id)}/cancel`, {
    method: 'POST',
    body: payload,
  })
}
