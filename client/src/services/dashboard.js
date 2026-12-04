import { apiRequest } from './api.js'
import { buildQueryString } from './query.js'

export function getDashboardSummary(params = {}) {
  return apiRequest(`/api/dashboard/summary${buildQueryString(params)}`)
}
