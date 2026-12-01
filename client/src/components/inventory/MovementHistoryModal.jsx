import { useEffect, useState } from 'react'

import EmptyState from '../EmptyState.jsx'
import ErrorState from '../ErrorState.jsx'
import LoadingState from '../LoadingState.jsx'
import Modal from '../Modal.jsx'
import StatusBadge from '../StatusBadge.jsx'
import { listMovements } from '../../services/inventory.js'
import { movementLabel } from '../../lib/inventoryForm.js'

const PAGE_SIZE = 10
const BADGE_TONES = {
  STOCK_IN: 'success',
  ADJUSTMENT: 'warning',
  RESERVE: 'info',
  RELEASE: 'neutral',
  CONSUME: 'neutral',
  RETURN: 'success',
  DAMAGE: 'danger',
}

export default function MovementHistoryModal({ product, onClose }) {
  const [page, setPage] = useState(1)
  const [reloadKey, setReloadKey] = useState(0)
  const [state, setState] = useState({
    status: 'loading',
    items: [],
    total: 0,
    error: '',
  })

  useEffect(() => {
    let active = true

    async function load() {
      setState((current) => ({ ...current, status: 'loading', error: '' }))

      try {
        const result = await listMovements({
          productId: product.id,
          page,
          limit: PAGE_SIZE,
        })

        if (active) {
          setState({
            status: 'ready',
            items: result?.items ?? [],
            total: result?.total ?? 0,
            error: '',
          })
        }
      } catch (error) {
        if (active) {
          setState({
            status: 'error',
            items: [],
            total: 0,
            error: error?.message || 'Unable to load movements for this product.',
          })
        }
      }
    }

    load()

    return () => {
      active = false
    }
  }, [product.id, page, reloadKey])

  const totalPages = Math.max(1, Math.ceil(state.total / PAGE_SIZE))

  return (
    <Modal onClose={onClose} title={`Movement history · ${product.name}`}>
      <p className="muted modal-intro">
        {product.sku} · Available {product.available} of {product.onHand} on hand
      </p>

      {state.status === 'loading' ? (
        <LoadingState message="Loading movement history…" />
      ) : null}

      {state.status === 'error' ? (
        <ErrorState
          message={state.error}
          onRetry={() => setReloadKey((key) => key + 1)}
          title="Movement history unavailable"
        />
      ) : null}

      {state.status === 'ready' && state.items.length === 0 ? (
        <EmptyState
          message="Stock receipts, adjustments, reservations, and installation movements will appear here."
          title="No movements yet"
        />
      ) : null}

      {state.status === 'ready' && state.items.length > 0 ? (
        <>
          <div className="table-scroll">
            <table className="data-table movement-table">
              <caption className="sr-only">Movement history for {product.name}</caption>
              <thead>
                <tr>
                  <th scope="col">Date</th>
                  <th scope="col">Type</th>
                  <th scope="col" className="numeric">Quantity</th>
                  <th scope="col">Reason</th>
                  <th scope="col">Reference</th>
                </tr>
              </thead>
              <tbody>
                {state.items.map((movement) => (
                  <tr key={movement.id}>
                    <td>{formatDateTime(movement.createdAt)}</td>
                    <td>
                      <StatusBadge tone={BADGE_TONES[movement.type] ?? 'neutral'}>
                        {movementLabel(movement.type)}
                      </StatusBadge>
                    </td>
                    <td className="numeric">{formatQuantity(movement)}</td>
                    <td>{movement.reason || '—'}</td>
                    <td>{formatReference(movement)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="pagination modal-pagination">
            <p className="pagination-info">
              Page {page} of {totalPages} · {state.total}{' '}
              {state.total === 1 ? 'movement' : 'movements'}
            </p>
            <div className="pagination-actions">
              <button
                className="secondary-button"
                disabled={page <= 1}
                onClick={() => setPage((current) => Math.max(1, current - 1))}
                type="button"
              >
                Previous
              </button>
              <button
                className="secondary-button"
                disabled={page >= totalPages}
                onClick={() => setPage((current) => current + 1)}
                type="button"
              >
                Next
              </button>
            </div>
          </div>
        </>
      ) : null}

      <div className="form-actions">
        <button className="secondary-button" onClick={onClose} type="button">
          Close
        </button>
      </div>
    </Modal>
  )
}

function formatDateTime(value) {
  if (!value) return '—'

  const date = new Date(value)

  if (Number.isNaN(date.getTime())) {
    return String(value)
  }

  return date.toLocaleString()
}

function formatQuantity(movement) {
  if (movement.type === 'ADJUSTMENT' && movement.quantity > 0) {
    return `+${movement.quantity}`
  }

  return movement.quantity
}

function formatReference(movement) {
  if (!movement.referenceType) {
    return '—'
  }

  return movement.referenceId
    ? `${movement.referenceType} #${movement.referenceId}`
    : movement.referenceType
}
