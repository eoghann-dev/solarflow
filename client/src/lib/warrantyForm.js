export const MAX_WARRANTY_DURATION_MONTHS = 1200
export const MAX_WARRANTY_SERIAL_NUMBER = 200
export const MAX_WARRANTY_NOTES = 2000

export const WARRANTY_STATUS_LABELS = Object.freeze({
  ACTIVE: 'Active',
  EXPIRING_SOON: 'Expiring soon',
  EXPIRED: 'Expired',
})

const STATUS_TONES = Object.freeze({
  ACTIVE: 'success',
  EXPIRING_SOON: 'warning',
  EXPIRED: 'danger',
})

export function warrantyStatusLabel(status) {
  return WARRANTY_STATUS_LABELS[status] ?? status ?? 'Unknown'
}

export function warrantyStatusTone(status) {
  return STATUS_TONES[status] ?? 'neutral'
}

export function isAlertStatus(status) {
  return status === 'EXPIRING_SOON' || status === 'EXPIRED'
}

function parseDate(value) {
  if (!value) return null

  const date = new Date(value)

  if (Number.isNaN(date.getTime())) return null

  return date
}

export function formatWarrantyDate(value) {
  const date = parseDate(value)

  if (!date) return '—'

  return date.toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  })
}

export function formatWarrantyDateTime(value) {
  const date = parseDate(value)

  if (!date) return '—'

  return date.toLocaleString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

/**
 * Date-input value in UTC. Warranty dates are stored as calendar dates, so
 * reading them in UTC avoids shifting the day for users west of UTC.
 */
export function toWarrantyDateInput(value) {
  const date = parseDate(value)

  if (!date) return ''

  const pad = (number) => String(number).padStart(2, '0')

  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(
    date.getUTCDate(),
  )}`
}

export function warrantyFormValues(warranty) {
  return {
    startDate: toWarrantyDateInput(warranty?.startDate),
    durationMonths: String(warranty?.durationMonths ?? 0),
    serialNumber: warranty?.serialNumber ?? '',
    notes: warranty?.notes ?? '',
  }
}

function toIsoDate(value) {
  if (!value) return null

  const normalized = value.includes('T') ? value : `${value}T00:00:00.000Z`
  const date = new Date(normalized)

  if (Number.isNaN(date.getTime())) return null

  return date.toISOString()
}

export function validateWarrantyForm(values) {
  const errors = {}

  if (!values.startDate) {
    errors.startDate = 'Choose a start date'
  } else if (!toIsoDate(values.startDate)) {
    errors.startDate = 'Enter a valid start date'
  }

  const duration = Number(values.durationMonths)

  if (
    values.durationMonths === '' ||
    !Number.isInteger(duration) ||
    duration < 0
  ) {
    errors.durationMonths = 'Duration must be a whole number of months'
  } else if (duration > MAX_WARRANTY_DURATION_MONTHS) {
    errors.durationMonths = `Duration must be ${MAX_WARRANTY_DURATION_MONTHS} months or fewer`
  }

  if (values.serialNumber && values.serialNumber.length > MAX_WARRANTY_SERIAL_NUMBER) {
    errors.serialNumber = `Serial number must be ${MAX_WARRANTY_SERIAL_NUMBER} characters or fewer`
  }

  if (values.notes && values.notes.length > MAX_WARRANTY_NOTES) {
    errors.notes = `Notes must be ${MAX_WARRANTY_NOTES} characters or fewer`
  }

  return errors
}

export function hasWarrantyErrors(errors) {
  return Object.keys(errors ?? {}).length > 0
}

export function buildWarrantyPayload(values) {
  return {
    startDate: toIsoDate(values.startDate),
    durationMonths: Number(values.durationMonths),
    serialNumber: values.serialNumber?.trim() ? values.serialNumber.trim() : null,
    notes: values.notes?.trim() ? values.notes.trim() : null,
  }
}
