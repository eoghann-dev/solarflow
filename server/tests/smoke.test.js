import { describe, expect, it } from 'vitest'

describe('server test runner', () => {
  it('runs a smoke test', () => {
    expect(typeof process.version).toBe('string')
  })
})
