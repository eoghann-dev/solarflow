import { useEffect, useId, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'

import ErrorState from '../ErrorState.jsx'
import FormField from '../FormField.jsx'
import LoadingState from '../LoadingState.jsx'
import {
  buildQuotationPayload,
  computeBuilderTotal,
  computeLineTotal,
  createQuotationLine,
  emptyQuotationForm,
  formatMoney,
  hasFormErrors,
  MAX_QUOTATION_NOTES,
  quotationToForm,
  validateQuotationForm,
} from '../../lib/quotationForm.js'
import { listCustomers } from '../../services/customers.js'
import { listProducts } from '../../services/products.js'
import { createQuotation, updateQuotation } from '../../services/quotations.js'

const LOOKUP_LIMIT = 100

export default function QuotationBuilder({ quotation = null, onCancel, onSaved }) {
  const isEdit = Boolean(quotation)
  const fieldId = useId()
  const [values, setValues] = useState(() =>
    quotation ? quotationToForm(quotation) : emptyQuotationForm(),
  )
  const [errors, setErrors] = useState({})
  const [formError, setFormError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [lookupRefreshKey, setLookupRefreshKey] = useState(0)
  const [lookups, setLookups] = useState({
    status: 'loading',
    customers: [],
    products: [],
    error: '',
  })

  useEffect(() => {
    let active = true

    async function loadLookups() {
      setLookups((current) => ({ ...current, status: 'loading', error: '' }))

      try {
        const [customerResult, productResult] = await Promise.all([
          listCustomers({ page: 1, limit: LOOKUP_LIMIT }),
          listProducts({ page: 1, limit: LOOKUP_LIMIT }),
        ])

        if (active) {
          setLookups({
            status: 'ready',
            customers: customerResult?.items ?? [],
            products: productResult?.items ?? [],
            error: '',
          })
        }
      } catch (error) {
        if (active) {
          setLookups({
            status: 'error',
            customers: [],
            products: [],
            error:
              error?.message ||
              'Unable to load customers and products. Please try again.',
          })
        }
      }
    }

    loadLookups()

    return () => {
      active = false
    }
  }, [lookupRefreshKey])

  const productsById = useMemo(
    () => new Map(lookups.products.map((product) => [String(product.id), product])),
    [lookups.products],
  )
  const total = computeBuilderTotal(values.items, lookups.products)

  function updateField(field, value) {
    setValues((current) => ({ ...current, [field]: value }))
    clearFieldError(field)
  }

  function updateLine(index, field, value) {
    setValues((current) => ({
      ...current,
      items: current.items.map((item, itemIndex) =>
        itemIndex === index ? { ...item, [field]: value } : item,
      ),
    }))
    setErrors((current) => {
      if (!current.itemErrors?.[index]?.[field]) return current

      const itemErrors = current.itemErrors.map((row, rowIndex) =>
        rowIndex === index ? { ...row, [field]: undefined } : row,
      )

      return { ...current, itemErrors }
    })
  }

  function addLine() {
    setValues((current) => ({
      ...current,
      items: [...current.items, createQuotationLine()],
    }))
  }

  function removeLine(index) {
    setValues((current) => ({
      ...current,
      items: current.items.filter((_, itemIndex) => itemIndex !== index),
    }))
    setErrors((current) => {
      if (!current.itemErrors) return current

      return {
        ...current,
        itemErrors: current.itemErrors.filter((_, rowIndex) => rowIndex !== index),
      }
    })
  }

  function clearFieldError(field) {
    setErrors((current) => {
      if (!current[field]) return current

      const next = { ...current }
      delete next[field]
      return next
    })
  }

  async function handleSubmit(event) {
    event.preventDefault()
    setFormError('')

    const nextErrors = validateQuotationForm(values)

    if (hasFormErrors(nextErrors)) {
      setErrors(nextErrors)
      return
    }

    setSubmitting(true)

    try {
      const payload = buildQuotationPayload(values)
      const saved = isEdit
        ? await updateQuotation(quotation.id, payload)
        : await createQuotation(payload)

      await onSaved?.(saved)
    } catch (error) {
      setFormError(
        error?.message ||
          `Unable to ${isEdit ? 'save' : 'create'} the quotation. Please try again.`,
      )
      setSubmitting(false)
    }
  }

  if (lookups.status === 'loading') {
    return (
      <section className="panel">
        <LoadingState message="Loading customers and products…" />
      </section>
    )
  }

  if (lookups.status === 'error') {
    return (
      <section className="panel">
        <ErrorState
          message={lookups.error}
          onRetry={() => setLookupRefreshKey((key) => key + 1)}
          title="Quotation builder unavailable"
        />
      </section>
    )
  }

  return (
    <form className="quotation-builder" noValidate onSubmit={handleSubmit}>
      {lookups.customers.length === 0 ? (
        <div className="quotation-notice" role="status">
          <p>No customers are available yet.</p>
          <Link className="text-link" to="/customers">
            Add a customer
          </Link>
        </div>
      ) : null}

      {lookups.products.length === 0 ? (
        <div className="quotation-notice" role="status">
          <p>No products are available yet.</p>
          <Link className="text-link" to="/inventory">
            Add a product
          </Link>
        </div>
      ) : null}

      <section className="panel quotation-section">
        <div className="quotation-section-header">
          <div>
            <h2>Customer and validity</h2>
            <p className="muted">Choose who the quotation is for and when it expires.</p>
          </div>
        </div>

        <div className="form-grid">
          <FormField
            error={errors.customerId}
            htmlFor={`${fieldId}-customer`}
            label="Customer"
          >
            <select
              id={`${fieldId}-customer`}
              name="customerId"
              onChange={(event) => updateField('customerId', event.target.value)}
              value={values.customerId}
            >
              <option value="">Select a customer</option>
              {lookups.customers.map((customer) => (
                <option key={customer.id} value={customer.id}>
                  {customer.name}
                </option>
              ))}
            </select>
          </FormField>

          <FormField
            error={errors.validUntil}
            hint="Optional. A quotation without a validity date never expires."
            htmlFor={`${fieldId}-validUntil`}
            label="Valid until"
          >
            <input
              id={`${fieldId}-validUntil`}
              name="validUntil"
              onChange={(event) => updateField('validUntil', event.target.value)}
              type="date"
              value={values.validUntil}
            />
          </FormField>

          <FormField
            className="span-2"
            error={errors.notes}
            hint={`${values.notes.length}/${MAX_QUOTATION_NOTES} characters`}
            htmlFor={`${fieldId}-notes`}
            label="Notes"
          >
            <textarea
              id={`${fieldId}-notes`}
              name="notes"
              onChange={(event) => updateField('notes', event.target.value)}
              rows={3}
              value={values.notes}
            />
          </FormField>
        </div>
      </section>

      <section className="panel quotation-section">
        <div className="quotation-section-header">
          <div>
            <h2>Products</h2>
            <p className="muted">
              Leave a unit price blank to snapshot the product&apos;s current price.
            </p>
          </div>
          <button className="secondary-button" onClick={addLine} type="button">
            Add line
          </button>
        </div>

        {errors.items ? (
          <p className="form-field-error" role="alert">
            {errors.items}
          </p>
        ) : null}

        <div className="quotation-lines">
          {values.items.map((item, index) => {
            const product = productsById.get(String(item.productId))
            const itemErrors = errors.itemErrors?.[index] ?? {}
            const lineTotal = computeLineTotal(item, product)

            return (
              <div
                aria-label={`Product line ${index + 1}`}
                className="quotation-line"
                key={item.key}
                role="group"
              >
                <FormField
                  error={itemErrors.productId}
                  htmlFor={`${fieldId}-product-${index}`}
                  label={`Product ${index + 1}`}
                >
                  <select
                    id={`${fieldId}-product-${index}`}
                    name={`product-${index}`}
                    onChange={(event) =>
                      updateLine(index, 'productId', event.target.value)
                    }
                    value={item.productId}
                  >
                    <option value="">Select a product</option>
                    {lookups.products.map((option) => (
                      <option key={option.id} value={option.id}>
                        {option.name} · {option.sku}
                      </option>
                    ))}
                  </select>
                </FormField>

                <FormField
                  error={itemErrors.quantity}
                  htmlFor={`${fieldId}-quantity-${index}`}
                  label={`Quantity ${index + 1}`}
                >
                  <input
                    id={`${fieldId}-quantity-${index}`}
                    min="1"
                    name={`quantity-${index}`}
                    onChange={(event) =>
                      updateLine(index, 'quantity', event.target.value)
                    }
                    step="1"
                    type="number"
                    value={item.quantity}
                  />
                </FormField>

                <FormField
                  error={itemErrors.unitPrice}
                  htmlFor={`${fieldId}-price-${index}`}
                  label={`Unit price override ${index + 1}`}
                >
                  <input
                    id={`${fieldId}-price-${index}`}
                    min="0"
                    name={`unitPrice-${index}`}
                    onChange={(event) =>
                      updateLine(index, 'unitPrice', event.target.value)
                    }
                    placeholder={product?.unitPrice ?? '0.00'}
                    step="0.01"
                    type="number"
                    value={item.unitPrice}
                  />
                </FormField>

                <div className="quotation-line-total">
                  <span className="detail-label">Line total</span>
                  <strong>{formatMoney(lineTotal)}</strong>
                </div>

                <button
                  aria-label={`Remove product line ${index + 1}`}
                  className="table-button danger-text quotation-remove"
                  onClick={() => removeLine(index)}
                  type="button"
                >
                  Remove
                </button>
              </div>
            )
          })}
        </div>

        <div className="quotation-builder-total">
          <span>Quotation total</span>
          <strong>{formatMoney(total)}</strong>
        </div>
      </section>

      {formError ? (
        <p className="form-error" role="alert">
          {formError}
        </p>
      ) : null}

      <div className="form-actions quotation-builder-actions">
        {onCancel ? (
          <button className="secondary-button" onClick={onCancel} type="button">
            Cancel
          </button>
        ) : (
          <Link className="secondary-button" to="/quotations">
            Cancel
          </Link>
        )}
        <button className="primary-button" disabled={submitting} type="submit">
          {submitting
            ? 'Saving…'
            : isEdit
              ? 'Save draft'
              : 'Create quotation'}
        </button>
      </div>
    </form>
  )
}
