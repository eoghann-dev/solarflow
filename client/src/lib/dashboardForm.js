const ACTIVITY_TYPE_META = Object.freeze({
  QUOTATION_CREATED: { label: 'Quotation created', tone: 'info' },
  QUOTATION_APPROVED: { label: 'Quotation approved', tone: 'success' },
  INVOICE_ISSUED: { label: 'Invoice issued', tone: 'info' },
  INVOICE_VOIDED: { label: 'Invoice voided', tone: 'danger' },
  PAYMENT_RECORDED: { label: 'Payment recorded', tone: 'neutral' },
  INSTALLATION_CREATED: { label: 'Installation created', tone: 'info' },
  INSTALLATION_STATUS_CHANGED: {
    label: 'Installation status changed',
    tone: 'neutral',
  },
  INSTALLATION_COMPLETED: {
    label: 'Installation completed',
    tone: 'success',
  },
  INSTALLATION_CANCELLED: {
    label: 'Installation cancelled',
    tone: 'danger',
  },
  INVENTORY_RECEIPT: { label: 'Stock received', tone: 'success' },
  INVENTORY_RESERVATION: { label: 'Stock reserved', tone: 'info' },
  INVENTORY_RELEASE: { label: 'Stock released', tone: 'neutral' },
  INVENTORY_DEDUCTION: { label: 'Stock deducted', tone: 'warning' },
  INVENTORY_RETURN: { label: 'Stock returned', tone: 'success' },
  INVENTORY_ADJUSTMENT: { label: 'Stock adjusted', tone: 'warning' },
  INVENTORY_DAMAGE: { label: 'Stock damaged', tone: 'danger' },
})

const ENTITY_LINKS = Object.freeze({
  Quotation: { path: (id) => `/quotations/${id}`, label: 'View quotation' },
  Invoice: { path: (id) => `/invoices/${id}`, label: 'View invoice' },
  Installation: {
    path: (id) => `/installations/${id}`,
    label: 'View installation',
  },
  Product: { path: () => '/inventory', label: 'View inventory' },
})

export function activityTypeLabel(type) {
  return ACTIVITY_TYPE_META[type]?.label ?? type ?? 'Activity'
}

export function activityTypeTone(type) {
  return ACTIVITY_TYPE_META[type]?.tone ?? 'neutral'
}

/**
 * Activity rows store a loose entity reference. Only the documented module
 * entities get a link; anything else renders without one.
 */
export function activityEntityLink(activity) {
  const entityId = Number(activity?.entityId)
  const entity = ENTITY_LINKS[activity?.entityType]

  if (!entity || !Number.isInteger(entityId) || entityId <= 0) {
    return null
  }

  return {
    label: entity.label,
    to: entity.path(entityId),
  }
}

export function formatDashboardTimestamp(value) {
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
