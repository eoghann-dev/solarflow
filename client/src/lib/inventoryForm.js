const MONEY_PATTERN = /^\d+(\.\d{1,2})?$/
const MAX_MONEY = 9_999_999_999.99
const MAX_WARRANTY_MONTHS = 1_200
const MAX_INT = 2_147_483_647

const MOVEMENT_LABELS = {
  STOCK_IN: 'Stock in',
  ADJUSTMENT: 'Adjustment',
  RESERVE: 'Reserve',
  RELEASE: 'Release',
  CONSUME: 'Consume',
  RETURN: 'Return',
  DAMAGE: 'Damage',
}

export function movementLabel(type) {
  return MOVEMENT_LABELS[type] ?? type
}

export function emptyProductForm() {
  return {
    name: '',
    sku: '',
    onHand: '0',
    lowStockThreshold: '0',
    unitCost: '',
    unitPrice: '',
    defaultWarrantyMonths: '12',
  }
}

export function productToForm(product) {
  if (!product) {
    return emptyProductForm()
  }

  return {
    name: product.name ?? '',
    sku: product.sku ?? '',
    onHand: String(product.onHand ?? 0),
    lowStockThreshold: String(product.lowStockThreshold ?? 0),
    unitCost: String(product.unitCost ?? ''),
    unitPrice: String(product.unitPrice ?? ''),
    defaultWarrantyMonths: String(product.defaultWarrantyMonths ?? 12),
  }
}

function parseInteger(value) {
  const normalized = String(value).trim()

  if (!/^-?\d+$/.test(normalized)) {
    return null
  }

  return Number(normalized)
}

function normalizeMoney(value) {
  const normalized = String(value).trim()

  if (!MONEY_PATTERN.test(normalized)) {
    return null
  }

  const numeric = Number(normalized)

  if (!Number.isFinite(numeric) || numeric > MAX_MONEY) {
    return null
  }

  return numeric.toFixed(2)
}

function validateIntegerField(errors, values, field, label, { min = 0, max = MAX_INT } = {}) {
  const parsed = parseInteger(values[field])

  if (parsed === null) {
    errors[field] = `${label} must be a whole number`
    return
  }

  if (parsed < min) {
    errors[field] = `${label} must be at least ${min}`
    return
  }

  if (parsed > max) {
    errors[field] = `${label} must be at most ${max}`
  }
}

function validateMoneyField(errors, values, field, label) {
  if (normalizeMoney(values[field]) === null) {
    errors[field] = `${label} must be a valid amount with up to 2 decimal places`
  }
}

export function validateProductForm(values, { isEdit = false } = {}) {
  const errors = {}

  if (!values.name.trim()) {
    errors.name = 'Name is required'
  } else if (values.name.trim().length > 200) {
    errors.name = 'Name must be 200 characters or fewer'
  }

  if (!values.sku.trim()) {
    errors.sku = 'SKU is required'
  } else if (values.sku.trim().length > 100) {
    errors.sku = 'SKU must be 100 characters or fewer'
  }

  if (!isEdit) {
    validateIntegerField(errors, values, 'onHand', 'On-hand stock')
  }

  validateIntegerField(errors, values, 'lowStockThreshold', 'Low-stock threshold')
  validateIntegerField(errors, values, 'defaultWarrantyMonths', 'Warranty months', {
    max: MAX_WARRANTY_MONTHS,
  })
  validateMoneyField(errors, values, 'unitCost', 'Unit cost')
  validateMoneyField(errors, values, 'unitPrice', 'Unit price')

  return errors
}

export function buildProductPayload(values, { isEdit = false } = {}) {
  const payload = {
    name: values.name.trim(),
    sku: values.sku.trim(),
    lowStockThreshold: parseInteger(values.lowStockThreshold),
    unitCost: normalizeMoney(values.unitCost),
    unitPrice: normalizeMoney(values.unitPrice),
    defaultWarrantyMonths: parseInteger(values.defaultWarrantyMonths),
  }

  if (!isEdit) {
    payload.onHand = parseInteger(values.onHand)
  }

  return payload
}

export function validateStockInForm(values) {
  const errors = {}
  const quantity = parseInteger(values.quantity)

  if (quantity === null || quantity <= 0) {
    errors.quantity = 'Quantity must be a positive whole number'
  }

  if (String(values.reference ?? '').trim().length > 200) {
    errors.reference = 'Reference must be 200 characters or fewer'
  }

  if (String(values.notes ?? '').trim().length > 500) {
    errors.notes = 'Notes must be 500 characters or fewer'
  }

  return errors
}

export function buildStockInPayload(productId, values) {
  return {
    productId,
    quantity: parseInteger(values.quantity),
    reference: String(values.reference ?? '').trim() || undefined,
    notes: String(values.notes ?? '').trim() || undefined,
  }
}

export function validateAdjustmentForm(values) {
  const errors = {}
  const delta = parseInteger(values.delta)

  if (delta === null || delta === 0) {
    errors.delta = 'Delta must be a non-zero whole number'
  }

  const reason = String(values.reason ?? '').trim()

  if (!reason) {
    errors.reason = 'Reason is required for an adjustment'
  } else if (reason.length > 500) {
    errors.reason = 'Reason must be 500 characters or fewer'
  }

  return errors
}

export function buildAdjustmentPayload(productId, values) {
  return {
    productId,
    delta: parseInteger(values.delta),
    reason: String(values.reason ?? '').trim(),
  }
}

export function hasErrors(errors) {
  return Object.keys(errors).length > 0
}
