export const MAX_INSTALLATION_NOTES = 2000
export const MAX_DAMAGE_REASON = 500

export const INSTALLATION_STATUS_LABELS = Object.freeze({
  PENDING: 'Pending',
  SCHEDULED: 'Scheduled',
  IN_PROGRESS: 'In progress',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
})

const STATUS_TONES = Object.freeze({
  PENDING: 'warning',
  SCHEDULED: 'info',
  IN_PROGRESS: 'info',
  COMPLETED: 'success',
  CANCELLED: 'neutral',
})

const ACTIVE_STATUSES = new Set(['PENDING', 'SCHEDULED', 'IN_PROGRESS'])

const NEXT_PATCH_STATUS = Object.freeze({
  PENDING: 'SCHEDULED',
  SCHEDULED: 'IN_PROGRESS',
})

export const ACTION_LABELS = Object.freeze({
  release: 'Release stock',
  consume: 'Record installed',
  return: 'Return undamaged',
  damage: 'Record damage',
})

export const ACTION_DESCRIPTIONS = Object.freeze({
  release:
    'Move reserved or planned units onto the installation. Invoice-backed release is audit-only; standalone release deducts on-hand stock.',
  consume:
    'Record the quantities actually installed. This does not deduct stock; invoice-backed completion applies the deduction later.',
  return:
    'Return undamaged released units. Invoice-backed returns release the reservation; standalone returns restore on-hand stock.',
  damage:
    'Write off damaged released units. A reason is required and is kept in the movement history.',
})

export function installationStatusLabel(status) {
  return INSTALLATION_STATUS_LABELS[status] ?? status ?? 'Unknown'
}

export function installationStatusTone(status) {
  return STATUS_TONES[status] ?? 'neutral'
}

export function isTerminalStatus(status) {
  return status === 'COMPLETED' || status === 'CANCELLED'
}

export function isActiveStatus(status) {
  return ACTIVE_STATUSES.has(status)
}

export function nextPatchStatus(status) {
  return NEXT_PATCH_STATUS[status] ?? null
}

export function canCompleteInstallation(installation) {
  if (installation?.status !== 'IN_PROGRESS') return false

  const items = Array.isArray(installation?.items) ? installation.items : null

  const outstanding = items
    ? items.reduce(
        (total, item) => total + Number(item?.outstandingReleased ?? 0),
        0,
      )
    : Number(installation?.outstandingReleased ?? 0)

  return outstanding === 0
}

export function canCancelInstallation(installation) {
  return isActiveStatus(installation?.status)
}

export function summarizeInstallation(installation) {
  const items = Array.isArray(installation?.items) ? installation.items : []

  return items.reduce(
    (summary, item) => {
      summary.quantity += Number(item?.quantity ?? 0)
      summary.released += Number(item?.releasedQty ?? 0)
      summary.consumed += Number(item?.consumedQty ?? 0)
      summary.returned += Number(item?.returnedQty ?? 0)
      summary.damaged += Number(item?.damagedQty ?? 0)
      summary.outstanding += Number(item?.outstandingReleased ?? 0)

      return summary
    },
    {
      quantity: 0,
      released: 0,
      consumed: 0,
      returned: 0,
      damaged: 0,
      outstanding: 0,
    },
  )
}

export function isStandaloneInstallation(installation) {
  if (installation?.invoiceId) return false

  return (installation?.items ?? []).some((item) => item?.isStandalone !== false)
}

export function createProductLine() {
  return {
    key: `line-${Math.random().toString(36).slice(2, 10)}`,
    productId: '',
    quantity: '1',
  }
}

export function emptyInstallationForm() {
  return {
    customerId: '',
    mode: 'invoice',
    invoiceId: '',
    invoiceItems: [],
    productLines: [createProductLine()],
    scheduledFor: '',
    notes: '',
  }
}

function toIsoOrNull(value) {
  if (!value) return null

  const date = new Date(value)

  if (Number.isNaN(date.getTime())) return null

  return date.toISOString()
}

export function toDateTimeLocal(value) {
  if (!value) return ''

  const date = new Date(value)

  if (Number.isNaN(date.getTime())) return ''

  const pad = (number) => String(number).padStart(2, '0')

  return [
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`,
    `${pad(date.getHours())}:${pad(date.getMinutes())}`,
  ].join('T')
}

export function validateInstallationSchedule(values) {
  const errors = {}

  if (values.notes && values.notes.length > MAX_INSTALLATION_NOTES) {
    errors.notes = `Notes must be ${MAX_INSTALLATION_NOTES} characters or fewer`
  }

  if (values.scheduledFor && !toIsoOrNull(values.scheduledFor)) {
    errors.scheduledFor = 'Enter a valid schedule date and time'
  }

  return errors
}

export function validateInstallationForm(values) {
  const errors = validateInstallationSchedule(values)

  if (!values.customerId) {
    errors.customerId = 'Choose a customer'
  }

  if (values.mode === 'invoice') {
    if (!values.invoiceId) {
      errors.invoiceId = 'Choose an invoice'
    }

    const selected = (values.invoiceItems ?? []).filter(
      (item) => item.selected,
    )

    if (selected.length === 0) {
      errors.items = 'Select at least one invoice line'
    }

    const itemErrors = (values.invoiceItems ?? []).map((item) => {
      if (!item.selected) return {}

      const quantity = Number(item.quantity)

      if (!Number.isInteger(quantity) || quantity < 1) {
        return { quantity: 'Quantity must be a positive whole number' }
      }

      if (quantity > Number(item.maxQuantity ?? 0)) {
        return {
          quantity: `Quantity cannot exceed ${item.maxQuantity}`,
        }
      }

      return {}
    })

    if (itemErrors.some((entry) => Object.keys(entry).length > 0)) {
      errors.itemErrors = itemErrors
    }
  } else {
    const lines = (values.productLines ?? []).filter(
      (line) => line.productId,
    )

    if (lines.length === 0) {
      errors.items = 'Add at least one product line'
    }

    const seen = new Set()
    const itemErrors = (values.productLines ?? []).map((line) => {
      const entry = {}

      if (!line.productId) {
        entry.productId = 'Choose a product'
      } else if (seen.has(String(line.productId))) {
        entry.productId = 'Each product can appear only once'
      } else {
        seen.add(String(line.productId))
      }

      const quantity = Number(line.quantity)

      if (!Number.isInteger(quantity) || quantity < 1) {
        entry.quantity = 'Quantity must be a positive whole number'
      }

      return entry
    })

    if (itemErrors.some((entry) => Object.keys(entry).length > 0)) {
      errors.itemErrors = itemErrors
    }
  }

  return errors
}

export function hasFormErrors(errors) {
  if (!errors) return false

  return Object.entries(errors).some(([key, value]) => {
    if (key === 'itemErrors') {
      return Array.isArray(value) && value.some((entry) => Object.keys(entry).length > 0)
    }

    return Boolean(value)
  })
}

export function buildInstallationPayload(values) {
  const items =
    values.mode === 'invoice'
      ? (values.invoiceItems ?? [])
          .filter((item) => item.selected)
          .map((item) => ({
            invoiceItemId: Number(item.invoiceItemId),
            quantity: Number(item.quantity),
          }))
      : (values.productLines ?? [])
          .filter((line) => line.productId)
          .map((line) => ({
            productId: Number(line.productId),
            quantity: Number(line.quantity),
          }))

  return {
    customerId: Number(values.customerId),
    ...(values.mode === 'invoice'
      ? { invoiceId: Number(values.invoiceId) }
      : {}),
    scheduledFor: toIsoOrNull(values.scheduledFor),
    notes: values.notes?.trim() ? values.notes.trim() : null,
    items,
  }
}

/**
 * Maximum quantity a stock action can submit for a line.
 */
export function actionMaxQuantity(item, action) {
  if (action === 'release') {
    return Number(item?.releasable ?? 0)
  }

  return Number(item?.outstandingReleased ?? 0)
}

export function buildActionPayload(action, installation, quantities, reason = '') {
  const items = []

  for (const item of installation?.items ?? []) {
    const quantity = Number(quantities?.[item.id] ?? 0)

    if (!Number.isFinite(quantity) || quantity <= 0) continue

    items.push({
      itemId: item.id,
      quantity,
      ...(action === 'damage' ? { reason: reason.trim() } : {}),
    })
  }

  return { items }
}

export function validateActionForm(action, installation, quantities, reason = '') {
  const errors = {}
  let selected = 0

  for (const item of installation?.items ?? []) {
    const raw = quantities?.[item.id]
    const quantity = Number(raw)

    if (raw === undefined || raw === '' || quantity === 0) continue

    if (!Number.isInteger(quantity) || quantity < 0) {
      errors[item.id] = 'Enter a whole number'
      continue
    }

    const max = actionMaxQuantity(item, action)

    if (quantity > max) {
      errors[item.id] = `At most ${max} unit(s) can be selected`
      continue
    }

    selected += quantity
  }

  if (selected === 0) {
    errors.form = 'Enter a quantity for at least one line'
  }

  if (action === 'damage') {
    const trimmed = reason.trim()

    if (!trimmed) {
      errors.reason = 'A reason is required to record damage'
    } else if (trimmed.length > MAX_DAMAGE_REASON) {
      errors.reason = `Reason must be ${MAX_DAMAGE_REASON} characters or fewer`
    }
  }

  return errors
}

export function hasActionErrors(errors) {
  return Object.keys(errors ?? {}).length > 0
}

export function formatInstallationDate(value) {
  if (!value) return '—'

  const date = new Date(value)

  if (Number.isNaN(date.getTime())) return '—'

  return date.toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  })
}

export function formatInstallationDateTime(value) {
  if (!value) return '—'

  const date = new Date(value)

  if (Number.isNaN(date.getTime())) return '—'

  return date.toLocaleString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}
