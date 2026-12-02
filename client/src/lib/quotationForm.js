export const MAX_QUOTATION_NOTES = 2000

export const QUOTATION_STATUS_LABELS = Object.freeze({
  DRAFT: 'Draft',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
  CONVERTED: 'Converted',
})

const STATUS_TONES = Object.freeze({
  DRAFT: 'neutral',
  APPROVED: 'success',
  REJECTED: 'danger',
  CONVERTED: 'info',
})

const RENEWABLE_STATUSES = new Set(['DRAFT', 'APPROVED'])

let lineSequence = 0

export function quotationStatusLabel(status) {
  return QUOTATION_STATUS_LABELS[status] ?? status ?? 'Unknown'
}

export function quotationStatusTone(status) {
  return STATUS_TONES[status] ?? 'neutral'
}

export function isQuotationExpired(quotation, now = new Date()) {
  if (!quotation?.validUntil) return false

  const expiry = new Date(quotation.validUntil).getTime()

  return Number.isFinite(expiry) && expiry < now.getTime()
}

export function canRenewQuotation(quotation) {
  return RENEWABLE_STATUSES.has(quotation?.status)
}

export function createQuotationLine() {
  lineSequence += 1

  return {
    key: `line-${lineSequence}`,
    productId: '',
    quantity: '1',
    unitPrice: '',
  }
}

export function emptyQuotationForm() {
  return {
    customerId: '',
    validUntil: '',
    notes: '',
    items: [createQuotationLine()],
  }
}

export function quotationToForm(quotation) {
  const items = quotation?.items?.length ? quotation.items : []

  return {
    customerId: quotation?.customerId ? String(quotation.customerId) : '',
    validUntil: isoToDateInput(quotation?.validUntil),
    notes: quotation?.notes ?? '',
    items:
      items.length > 0
        ? items.map((item, index) => ({
            key: item.id ? `item-${item.id}` : `item-${index}`,
            productId: item.productId ? String(item.productId) : '',
            quantity: item.quantity ? String(item.quantity) : '1',
            unitPrice: item.unitPrice ?? '',
          }))
        : [createQuotationLine()],
  }
}

export function getLineUnitPrice(item, product) {
  const override = String(item?.unitPrice ?? '').trim()
  const source = override || product?.unitPrice

  if (source === null || source === undefined || source === '') {
    return 0
  }

  const numeric = Number(source)

  return Number.isFinite(numeric) ? numeric : 0
}

export function computeLineTotal(item, product) {
  const quantity = Number(item?.quantity)

  if (!Number.isFinite(quantity) || quantity <= 0) {
    return 0
  }

  return getLineUnitPrice(item, product) * quantity
}

export function computeBuilderTotal(items = [], products = []) {
  const byId = new Map(products.map((product) => [String(product.id), product]))

  return items.reduce(
    (total, item) => total + computeLineTotal(item, byId.get(String(item.productId))),
    0,
  )
}

export function validateQuotationForm(values) {
  const errors = {}
  const customerId = String(values?.customerId ?? '').trim()
  const notes = String(values?.notes ?? '')

  if (!customerId) {
    errors.customerId = 'Select a customer'
  }

  if (values?.validUntil) {
    const parsed = new Date(`${values.validUntil}T00:00:00.000Z`)

    if (Number.isNaN(parsed.getTime())) {
      errors.validUntil = 'Valid until must be a valid date'
    }
  }

  if (notes.length > MAX_QUOTATION_NOTES) {
    errors.notes = `Notes must be ${MAX_QUOTATION_NOTES} characters or fewer`
  }

  const items = Array.isArray(values?.items) ? values.items : []

  if (items.length === 0) {
    errors.items = 'Add at least one item'
  }

  const seenProductIds = new Set()
  const itemErrors = items.map((item) => {
    const row = {}
    const productId = String(item?.productId ?? '').trim()
    const quantity = String(item?.quantity ?? '').trim()
    const unitPrice = String(item?.unitPrice ?? '').trim()

    if (!productId) {
      row.productId = 'Select a product'
    } else if (seenProductIds.has(productId)) {
      row.productId = 'Each product can only appear once'
    } else {
      seenProductIds.add(productId)
    }

    if (!quantity) {
      row.quantity = 'Quantity is required'
    } else if (!/^\d+$/.test(quantity) || Number(quantity) < 1) {
      row.quantity = 'Quantity must be a positive whole number'
    }

    if (unitPrice && !/^\d+(\.\d{1,2})?$/.test(unitPrice)) {
      row.unitPrice =
        'Unit price must be a non-negative amount with at most 2 decimal places'
    }

    return row
  })

  if (itemErrors.some((row) => Object.keys(row).length > 0)) {
    errors.itemErrors = itemErrors
  }

  return errors
}

export function hasFormErrors(errors) {
  return Object.keys(errors ?? {}).length > 0
}

export function buildQuotationPayload(values) {
  return {
    customerId: Number(values.customerId),
    validUntil: values.validUntil ? dateInputToEndOfDayIso(values.validUntil) : null,
    notes: String(values.notes ?? '').trim() || null,
    items: values.items.map((item) => ({
      productId: Number(item.productId),
      quantity: Number(item.quantity),
      unitPrice: String(item.unitPrice ?? '').trim() || null,
    })),
  }
}

/**
 * A date-only "valid until" value is treated as the end of that UTC day, so a
 * quotation remains valid through the date the owner selected.
 */
export function dateInputToEndOfDayIso(value) {
  if (!value) return null

  const date = new Date(`${value}T00:00:00.000Z`)

  if (Number.isNaN(date.getTime())) {
    return null
  }

  date.setUTCHours(23, 59, 59, 999)

  return date.toISOString()
}

export function isoToDateInput(value) {
  if (!value) return ''

  const date = new Date(value)

  if (Number.isNaN(date.getTime())) {
    return ''
  }

  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`
}

export function datetimeLocalValue(date = new Date()) {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000)

  return local.toISOString().slice(0, 16)
}

export function formatQuotationDate(value) {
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

export function formatQuotationDateTime(value) {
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

function pad(value) {
  return String(value).padStart(2, '0')
}
