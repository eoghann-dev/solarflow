const MAX_NAME_LENGTH = 200
const MAX_EMAIL_LENGTH = 254
const MAX_PHONE_LENGTH = 50
const MAX_ADDRESS_LENGTH = 500
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function emptyCustomerForm() {
  return {
    name: '',
    email: '',
    phone: '',
    address: '',
  }
}

export function customerToForm(customer) {
  if (!customer) {
    return emptyCustomerForm()
  }

  return {
    name: customer.name ?? '',
    email: customer.email ?? '',
    phone: customer.phone ?? '',
    address: customer.address ?? '',
  }
}

export function validateCustomerForm(values) {
  const errors = {}
  const name = String(values.name ?? '').trim()
  const email = String(values.email ?? '').trim()
  const phone = String(values.phone ?? '').trim()
  const address = String(values.address ?? '').trim()

  if (!name) {
    errors.name = 'Name is required'
  } else if (name.length > MAX_NAME_LENGTH) {
    errors.name = `Name must be ${MAX_NAME_LENGTH} characters or fewer`
  }

  if (email) {
    if (email.length > MAX_EMAIL_LENGTH) {
      errors.email = `Email must be ${MAX_EMAIL_LENGTH} characters or fewer`
    } else if (!EMAIL_PATTERN.test(email)) {
      errors.email = 'Email must be a valid email address'
    }
  }

  if (phone.length > MAX_PHONE_LENGTH) {
    errors.phone = `Phone must be ${MAX_PHONE_LENGTH} characters or fewer`
  }

  if (!address) {
    errors.address = 'Address is required'
  } else if (address.length > MAX_ADDRESS_LENGTH) {
    errors.address = `Address must be ${MAX_ADDRESS_LENGTH} characters or fewer`
  }

  return errors
}

export function buildCustomerPayload(values) {
  return {
    name: String(values.name ?? '').trim(),
    // `null` clears an optional field on edit; the server normalises it too.
    email: String(values.email ?? '').trim() || null,
    phone: String(values.phone ?? '').trim() || null,
    address: String(values.address ?? '').trim(),
  }
}

export function hasErrors(errors) {
  return Object.keys(errors).length > 0
}
