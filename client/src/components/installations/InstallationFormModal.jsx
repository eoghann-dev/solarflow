import { useEffect, useId, useMemo, useState } from 'react'

import ErrorState from '../ErrorState.jsx'
import FormField from '../FormField.jsx'
import LoadingState from '../LoadingState.jsx'
import Modal from '../Modal.jsx'
import {
  buildInstallationPayload,
  createProductLine,
  emptyInstallationForm,
  hasFormErrors,
  MAX_INSTALLATION_NOTES,
  validateInstallationForm,
} from '../../lib/installationForm.js'
import { listCustomers } from '../../services/customers.js'
import { createInstallation } from '../../services/installations.js'
import { listInvoices } from '../../services/invoices.js'
import { listProducts } from '../../services/products.js'

const LOOKUP_LIMIT = 100

export default function InstallationFormModal({ onClose, onCreated }) {
  const fieldId = useId()
  const [values, setValues] = useState(() => emptyInstallationForm())
  const [errors, setErrors] = useState({})
  const [formError, setFormError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [refreshKey, setRefreshKey] = useState(0)
  const [lookups, setLookups] = useState({
    status: 'loading',
    customers: [],
    products: [],
    invoices: [],
    error: '',
  })

  useEffect(() => {
    let active = true

    async function loadLookups() {
      setLookups((current) => ({ ...current, status: 'loading', error: '' }))

      try {
        const [customerResult, productResult, invoiceResult] =
          await Promise.all([
            listCustomers({ page: 1, limit: LOOKUP_LIMIT }),
            listProducts({ page: 1, limit: LOOKUP_LIMIT }),
            listInvoices({ page: 1, limit: LOOKUP_LIMIT }),
          ])

        if (active) {
          setLookups({
            status: 'ready',
            customers: customerResult?.items ?? [],
            products: productResult?.items ?? [],
            invoices: invoiceResult?.items ?? [],
            error: '',
          })
        }
      } catch (error) {
        if (active) {
          setLookups({
            status: 'error',
            customers: [],
            products: [],
            invoices: [],
            error:
              error?.message ||
              'Unable to load customers, products, and invoices. Please try again.',
          })
        }
      }
    }

    loadLookups()

    return () => {
      active = false
    }
  }, [refreshKey])

  const invoicesById = useMemo(
    () => new Map(lookups.invoices.map((invoice) => [String(invoice.id), invoice])),
    [lookups.invoices],
  )

  const invoicesForCustomer = useMemo(() => {
    if (!values.customerId) return []

    return lookups.invoices.filter(
      (invoice) =>
        String(invoice.customerId) === String(values.customerId) &&
        invoice.status !== 'VOID',
    )
  }, [lookups.invoices, values.customerId])

  function clearError(field) {
    setErrors((current) => {
      if (!current[field]) return current

      const next = { ...current }
      delete next[field]
      return next
    })
  }

  function updateField(field, value) {
    setValues((current) => ({ ...current, [field]: value }))
    clearError(field)
  }

  function updateCustomer(customerId) {
    setValues((current) => {
      const invoice = invoicesById.get(String(current.invoiceId))

      const invoiceStillMatches =
        invoice && String(invoice.customerId) === String(customerId)

      return {
        ...current,
        customerId,
        invoiceId: invoiceStillMatches ? current.invoiceId : '',
        invoiceItems: invoiceStillMatches ? current.invoiceItems : [],
      }
    })
    clearError('customerId')
  }

  function updateMode(mode) {
    setValues((current) => ({ ...current, mode }))
    setErrors({})
  }

  function updateInvoice(invoiceId) {
    const invoice = invoicesById.get(String(invoiceId))

    setValues((current) => ({
      ...current,
      invoiceId,
      invoiceItems: invoice
        ? (invoice.items ?? []).map((item) => ({
            invoiceItemId: item.id,
            productId: item.productId,
            nameSnapshot: item.nameSnapshot,
            maxQuantity: item.quantity,
            quantity: String(item.quantity),
            selected: true,
          }))
        : [],
    }))
    clearError('invoiceId')
    clearError('items')
  }

  function toggleInvoiceItem(index) {
    setValues((current) => ({
      ...current,
      invoiceItems: current.invoiceItems.map((item, itemIndex) =>
        itemIndex === index ? { ...item, selected: !item.selected } : item,
      ),
    }))
  }

  function updateInvoiceItem(index, field, value) {
    setValues((current) => ({
      ...current,
      invoiceItems: current.invoiceItems.map((item, itemIndex) =>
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

  function updateProductLine(index, field, value) {
    setValues((current) => ({
      ...current,
      productLines: current.productLines.map((line, lineIndex) =>
        lineIndex === index ? { ...line, [field]: value } : line,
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

  function addProductLine() {
    setValues((current) => ({
      ...current,
      productLines: [...current.productLines, createProductLine()],
    }))
  }

  function removeProductLine(index) {
    setValues((current) => ({
      ...current,
      productLines: current.productLines.filter(
        (_, lineIndex) => lineIndex !== index,
      ),
    }))
    setErrors((current) => {
      if (!current.itemErrors) return current

      return {
        ...current,
        itemErrors: current.itemErrors.filter(
          (_, lineIndex) => lineIndex !== index,
        ),
      }
    })
  }

  async function handleSubmit(event) {
    event.preventDefault()
    setFormError('')

    const nextErrors = validateInstallationForm(values)

    if (hasFormErrors(nextErrors)) {
      setErrors(nextErrors)
      return
    }

    setSubmitting(true)

    try {
      const created = await createInstallation(buildInstallationPayload(values))
      await onCreated?.(created)
      onClose()
    } catch (error) {
      setFormError(
        error?.message ||
          'Unable to create the installation. Please try again.',
      )
      setSubmitting(false)
    }
  }

  if (lookups.status === 'loading') {
    return (
      <Modal onClose={onClose} title="New installation">
        <LoadingState message="Loading customers, products, and invoices…" />
      </Modal>
    )
  }

  if (lookups.status === 'error') {
    return (
      <Modal onClose={onClose} title="New installation">
        <ErrorState
          message={lookups.error}
          onRetry={() => setRefreshKey((key) => key + 1)}
          title="Installation form unavailable"
        />
      </Modal>
    )
  }

  const selectedInvoice = invoicesById.get(String(values.invoiceId))

  return (
    <Modal onClose={submitting ? () => {} : onClose} title="New installation">
      <form className="modal-form" noValidate onSubmit={handleSubmit}>
        <div className="form-grid">
          <FormField
            error={errors.customerId}
            htmlFor={`${fieldId}-customer`}
            label="Customer"
          >
            <select
              id={`${fieldId}-customer`}
              name="customerId"
              onChange={(event) => updateCustomer(event.target.value)}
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
            htmlFor={`${fieldId}-mode`}
            label="Installation type"
          >
            <select
              id={`${fieldId}-mode`}
              name="mode"
              onChange={(event) => updateMode(event.target.value)}
              value={values.mode}
            >
              <option value="invoice">Invoice-backed</option>
              <option value="standalone">Standalone</option>
            </select>
          </FormField>

          <FormField
            error={errors.scheduledFor}
            htmlFor={`${fieldId}-schedule`}
            label="Scheduled for"
          >
            <input
              id={`${fieldId}-schedule`}
              name="scheduledFor"
              onChange={(event) =>
                updateField('scheduledFor', event.target.value)
              }
              type="datetime-local"
              value={values.scheduledFor}
            />
          </FormField>

          <FormField
            className="span-2"
            error={errors.notes}
            hint={`${values.notes.length}/${MAX_INSTALLATION_NOTES} characters`}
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

        {values.mode === 'invoice' ? (
          <section className="installation-modal-section">
            <h3>Invoice lines</h3>
            <p className="muted">
              Invoice-backed installations release stock already reserved for
              the selected invoice. The invoice must belong to the customer and
              cannot be void.
            </p>

            {!values.customerId ? (
              <p className="muted">Select a customer to choose an invoice.</p>
            ) : invoicesForCustomer.length === 0 ? (
              <p className="muted">
                This customer has no open invoices. Create a standalone
                installation instead, or issue an invoice from a quotation.
              </p>
            ) : (
              <>
                <FormField
                  error={errors.invoiceId}
                  htmlFor={`${fieldId}-invoice`}
                  label="Invoice"
                >
                  <select
                    id={`${fieldId}-invoice`}
                    name="invoiceId"
                    onChange={(event) => updateInvoice(event.target.value)}
                    value={values.invoiceId}
                  >
                    <option value="">Select an invoice</option>
                    {invoicesForCustomer.map((invoice) => (
                      <option key={invoice.id} value={invoice.id}>
                        {invoice.number} · {invoice.status}
                      </option>
                    ))}
                  </select>
                </FormField>

                {selectedInvoice ? (
                  <div className="installation-invoice-lines">
                    {values.invoiceItems.map((item, index) => {
                      const itemErrors = errors.itemErrors?.[index] ?? {}

                      return (
                        <div
                          className="installation-invoice-line"
                          key={item.invoiceItemId}
                        >
                          <label className="checkbox-field">
                            <input
                              checked={item.selected}
                              onChange={() => toggleInvoiceItem(index)}
                              type="checkbox"
                            />
                            <span>
                              {item.nameSnapshot}{' '}
                              <span className="muted">
                                ({item.maxQuantity} on invoice)
                              </span>
                            </span>
                          </label>

                          <FormField
                            error={itemErrors.quantity}
                            htmlFor={`${fieldId}-invoice-qty-${index}`}
                            label="Quantity"
                          >
                            <input
                              disabled={!item.selected}
                              id={`${fieldId}-invoice-qty-${index}`}
                              min="1"
                              name={`invoice-quantity-${index}`}
                              onChange={(event) =>
                                updateInvoiceItem(
                                  index,
                                  'quantity',
                                  event.target.value,
                                )
                              }
                              step="1"
                              type="number"
                              value={item.quantity}
                            />
                          </FormField>
                        </div>
                      )
                    })}
                  </div>
                ) : null}
              </>
            )}
          </section>
        ) : (
          <section className="installation-modal-section">
            <div className="installation-modal-section-head">
              <div>
                <h3>Products</h3>
                <p className="muted">
                  Standalone installations have no invoice reservation. Release
                  deducts on-hand stock and return restores it.
                </p>
              </div>
              <button
                className="secondary-button"
                onClick={addProductLine}
                type="button"
              >
                Add line
              </button>
            </div>

            <div className="installation-product-lines">
              {values.productLines.map((line, index) => {
                const itemErrors = errors.itemErrors?.[index] ?? {}

                return (
                  <div
                    aria-label={`Product line ${index + 1}`}
                    className="installation-product-line"
                    key={line.key}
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
                          updateProductLine(
                            index,
                            'productId',
                            event.target.value,
                          )
                        }
                        value={line.productId}
                      >
                        <option value="">Select a product</option>
                        {lookups.products.map((product) => (
                          <option key={product.id} value={product.id}>
                            {product.name} · {product.sku}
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
                          updateProductLine(
                            index,
                            'quantity',
                            event.target.value,
                          )
                        }
                        step="1"
                        type="number"
                        value={line.quantity}
                      />
                    </FormField>

                    <button
                      aria-label={`Remove product line ${index + 1}`}
                      className="table-button danger-text installation-remove"
                      disabled={values.productLines.length === 1}
                      onClick={() => removeProductLine(index)}
                      type="button"
                    >
                      Remove
                    </button>
                  </div>
                )
              })}
            </div>
          </section>
        )}

        {errors.items ? (
          <p className="form-field-error" role="alert">
            {errors.items}
          </p>
        ) : null}

        {formError ? (
          <p className="form-error" role="alert">
            {formError}
          </p>
        ) : null}

        <div className="form-actions">
          <button
            className="secondary-button"
            disabled={submitting}
            onClick={onClose}
            type="button"
          >
            Cancel
          </button>
          <button className="primary-button" disabled={submitting} type="submit">
            {submitting ? 'Creating…' : 'Create installation'}
          </button>
        </div>
      </form>
    </Modal>
  )
}
