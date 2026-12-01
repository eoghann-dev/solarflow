import { apiRequest } from './api.js'

export function fetchCurrentUser() {
  return apiRequest('/api/auth/me')
}

export function loginUser(credentials) {
  return apiRequest('/api/auth/login', {
    method: 'POST',
    body: credentials,
  })
}

export function logoutUser() {
  return apiRequest('/api/auth/logout', {
    method: 'POST',
  })
}

export function updatePassword(passwords) {
  return apiRequest('/api/auth/password', {
    method: 'PATCH',
    body: passwords,
  })
}
