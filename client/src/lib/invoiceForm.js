export const MAX_VOID_REASON = 500

export const INVOICE_STATUS_LABELS = Object.freeze({
  PENDING: 'Pending',
  APPROVED: 'Approved',
  VOID: 'Void',
})

const STATUS_TONES = Object.freeze({
  PENDING: 'warning',
  APPROVED: 'success',
  VOID: 'neutral',
})

const VOIDABLE_STATUSES = new Set(['PENDING', 'APPROVED'])

export function invoiceStatusLabel(status) {
  return INVOICE_STATUS_LABELS[status] ?? status ?? 'Unknown'
}

export function invoiceStatusTone(status) {
  return STATUS_TONES[status] ?? 'neutral'
}

export function canApproveInvoice(invoice) {
  return invoice?.status === 'PENDING'
}

export function getVoidBlockers(invoice) {
  return Array.isArray(invoice?.voidBlockers) ? invoice.voidBlockers : []
}

/**
 * The detail API supplies `canVoid` after checking linked installations. If a
 * caller only has a list row, fall back to the status rule; the server still
 * enforces the installation and released-stock guards.
 */
export function canVoidInvoice(invoice) {
  if (!VOIDABLE_STATUSES.has(invoice?.status)) return false
  if (invoice?.canVoid === false) return false

  return true
}

export function validateVoidReason(value) {
  const reason = String(value ?? '').trim()

  if (!reason) {
    return 'A reason is required to void an invoice'
  }

  if (reason.length > MAX_VOID_REASON) {
    return `Reason must be ${MAX_VOID_REASON} characters or fewer`
  }

  return ''
}

export function summarizeReservation(invoice) {
  const items = Array.isArray(invoice?.items) ? invoice.items : []

  return items.reduce(
    (summary, item) => {
      const quantity = Number(item?.quantity ?? 0)

      summary.quantity += quantity
      summary.reserved += Number(item?.reservedQty ?? 0)
      summary.consumed += Number(item?.consumedQty ?? 0)
      summary.returned += Number(item?.returnedQty ?? 0)
      summary.damaged += Number(item?.damagedQty ?? 0)
      summary.remainingDemand += Number(item?.remainingDemand ?? 0)

      return summary
    },
    {
      quantity: 0,
      reserved: 0,
      consumed: 0,
      returned: 0,
      damaged: 0,
      remainingDemand: 0,
    },
  )
}

export function getShortageItems(invoice) {
  if (!invoice?.hasShortage) return []

  return (invoice.items ?? []).filter(
    (item) => Number(item?.remainingDemand ?? 0) > 0,
  )
}

export function reservationProgress(invoice) {
  const summary = summarizeReservation(invoice)

  if (summary.quantity <= 0) return 0

  return Math.min(100, Math.round((summary.reserved / summary.quantity) * 100))
}

export function formatInvoiceDate(value) {
  if (!value) return '—'

  const date = new Date(value)

  if (Number.isNaN(date.getTime())) {
    return '—'
  }

  return date.toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  })
}

export function formatInvoiceDateTime(value) {
  if (!value) return '—'

  const date = new Date(value)

  if (Number.isNaN(date.getTime())) {
    return '—'
  }

  return date.toLocaleString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export function formatMoney(value) {
  if (value === null || value === undefined || value === '') {
    return '—'
  }

  const numeric = Number(value)

  if (!Number.isFinite(numeric)) {
    return String(value)
  }

  return numeric.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
}
