import { Link, useNavigate } from 'react-router-dom'

import PageHeader from '../components/PageHeader.jsx'
import QuotationBuilder from '../components/quotations/QuotationBuilder.jsx'

export default function QuotationNewPage() {
  const navigate = useNavigate()

  function handleSaved(quotation) {
    navigate(`/quotations/${quotation.id}`, {
      state: { message: `Quotation ${quotation.number} created.` },
    })
  }

  return (
    <>
      <PageHeader
        actions={
          <Link className="secondary-button" to="/quotations">
            Back to quotations
          </Link>
        }
        description="Select a customer, add products, override prices, and review the live total."
        eyebrow="Quotations"
        title="New quotation"
      />

      <QuotationBuilder onSaved={handleSaved} />
    </>
  )
}
