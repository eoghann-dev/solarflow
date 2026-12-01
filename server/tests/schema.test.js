import 'dotenv/config'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { Client } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

// Each run provisions a throwaway PostgreSQL database so the test never
// touches the development database.
const serverDirectory = fileURLToPath(new URL('..', import.meta.url))
const databaseName = `solarflow_test_${process.pid}_${Date.now()}`

let admin
let prisma
let databaseUrl

let customer
let product
let user

function adminConnectionString() {
  const url = new URL(process.env.DATABASE_URL)
  url.pathname = '/postgres'
  return url.toString()
}

beforeAll(async () => {
  admin = new Client({ connectionString: adminConnectionString() })
  await admin.connect()
  await admin.query(`CREATE DATABASE "${databaseName}"`)

  const url = new URL(process.env.DATABASE_URL)
  url.pathname = `/${databaseName}`
  databaseUrl = url.toString()

  execFileSync('npx', ['prisma', 'migrate', 'deploy'], {
    cwd: serverDirectory,
    env: { ...process.env, DATABASE_URL: databaseUrl },
    stdio: 'pipe',
  })

  process.env.DATABASE_URL = databaseUrl
  ;({ prisma } = await import('../lib/prisma.js'))

  product = await prisma.product.create({
    data: {
      name: 'Test Panel',
      sku: 'TEST-PANEL',
      onHand: 10,
      reserved: 2,
      lowStockThreshold: 1,
      unitCost: 100.5,
      unitPrice: 150.25,
      defaultWarrantyMonths: 24,
    },
  })

  customer = await prisma.customer.create({
    data: {
      name: 'Test Customer',
      address: '1 Test Street',
    },
  })

  user = await prisma.user.create({
    data: {
      username: 'test-user',
      passwordHash: 'not-a-real-hash',
    },
  })
}, 60000)

afterAll(async () => {
  await prisma?.$disconnect()
  if (admin) {
    await admin.query(
      'SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()',
      [databaseName],
    )
    await admin.query(`DROP DATABASE IF EXISTS "${databaseName}"`)
    await admin.end()
  }
})

describe('Prisma schema', () => {
  it('applies the init migration to a clean database', async () => {
    const tables = await prisma.$queryRaw`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
    `
    const names = tables.map((table) => table.table_name)

    expect(names).toEqual(
      expect.arrayContaining([
        'User',
        'Customer',
        'Product',
        'InventoryMovement',
        'Quotation',
        'QuotationItem',
        'Invoice',
        'InvoiceItem',
        'Installation',
        'InstallationItem',
        'Activity',
        'Warranty',
      ]),
    )
  })

  it('supports User', async () => {
    expect(await prisma.user.findUnique({ where: { id: user.id } })).toMatchObject({
      username: 'test-user',
    })
  })

  it('supports Customer', async () => {
    expect(await prisma.customer.findUnique({ where: { id: customer.id } })).toMatchObject({
      name: 'Test Customer',
    })
  })

  it('supports Product', async () => {
    expect(await prisma.product.findUnique({ where: { id: product.id } })).toMatchObject({
      onHand: 10,
      reserved: 2,
    })
  })

  it('supports InventoryMovement', async () => {
    const movement = await prisma.inventoryMovement.create({
      data: {
        productId: product.id,
        type: 'STOCK_IN',
        quantity: 5,
        reason: 'schema test',
        referenceType: 'MANUAL',
      },
    })

    expect(await prisma.inventoryMovement.findUnique({ where: { id: movement.id } })).toMatchObject({
      type: 'STOCK_IN',
      quantity: 5,
    })
  })

  it('supports Quotation and QuotationItem', async () => {
    const quotation = await prisma.quotation.create({
      data: {
        number: 'QT-TEST-0001',
        customerId: customer.id,
        items: {
          create: {
            productId: product.id,
            nameSnapshot: product.name,
            quantity: 2,
            unitPrice: 150.25,
          },
        },
      },
      include: { items: true },
    })

    expect(quotation.items).toHaveLength(1)
    expect(quotation.status).toBe('DRAFT')
  })

  it('supports Invoice and InvoiceItem', async () => {
    const invoice = await prisma.invoice.create({
      data: {
        number: 'INV-TEST-0001',
        customerId: customer.id,
        items: {
          create: {
            productId: product.id,
            nameSnapshot: product.name,
            quantity: 1,
            unitPrice: 150.25,
          },
        },
      },
      include: { items: true },
    })

    expect(invoice.items).toHaveLength(1)
    expect(invoice.status).toBe('PENDING')
  })

  it('supports Installation and a standalone InstallationItem', async () => {
    const installation = await prisma.installation.create({
      data: {
        number: 'INS-TEST-0001',
        customerId: customer.id,
        invoiceId: null,
        items: {
          create: {
            productId: product.id,
            invoiceItemId: null,
            quantity: 1,
          },
        },
      },
      include: { items: true },
    })

    const [item] = installation.items
    expect(item.invoiceItemId).toBeNull()
    expect(item.productId).toBe(product.id)
  })

  it('supports Activity', async () => {
    const activity = await prisma.activity.create({
      data: {
        type: 'INSTALLATION_CREATED',
        entityType: 'Installation',
        summary: 'Installation created',
        metadata: { source: 'test' },
      },
    })

    expect(await prisma.activity.findUnique({ where: { id: activity.id } })).toMatchObject({
      type: 'INSTALLATION_CREATED',
    })
  })

  it('supports Warranty', async () => {
    const installation = await prisma.installation.findFirstOrThrow({
      where: { number: 'INS-TEST-0001' },
      include: { items: true },
    })
    const [item] = installation.items

    const warranty = await prisma.warranty.create({
      data: {
        installationId: installation.id,
        installationItemId: item.id,
        productId: product.id,
        quantity: 1,
        startDate: new Date('2026-01-01'),
        durationMonths: 12,
        expiresAt: new Date('2027-01-01'),
      },
    })

    expect(await prisma.warranty.findUnique({ where: { id: warranty.id } })).toMatchObject({
      durationMonths: 12,
    })
  })

  it('rejects a product whose reserved stock exceeds on-hand stock', async () => {
    await expect(
      prisma.product.update({
        where: { id: product.id },
        data: { reserved: 11 },
      }),
    ).rejects.toThrow()
  })

  it('has no stale Product.quantity or Product.description columns', async () => {
    const columns = await prisma.$queryRaw`
      SELECT column_name
      FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'Product'
    `
    const names = columns.map((column) => column.column_name)

    expect(names).not.toContain('quantity')
    expect(names).not.toContain('description')
  })
})
