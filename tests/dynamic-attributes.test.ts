import { test } from 'node:test'
import assert from 'node:assert/strict'
import { validateAttributes, FieldDefinitionLike } from '@/services/dynamic-attribute-validation.service.js'
import { BadRequestError } from '@/constants/app-error.js'

const defs: FieldDefinitionLike[] = [
  { fieldKey: 'monthly_rent', label: 'Monthly Rent', dataType: 'number', required: true, isActive: true, rules: { min: 1000, max: 100000 } },
  { fieldKey: 'description', label: 'Description', dataType: 'string', required: false, isActive: true },
  { fieldKey: 'code', label: 'Code', dataType: 'string', required: false, isActive: true, rules: { regex: '^[A-Z]{3}-\\d{3}$' } },
  { fieldKey: 'pets_allowed', label: 'Pets Allowed', dataType: 'boolean', required: false, isActive: true },
  { fieldKey: 'property_type', label: 'Property Type', dataType: 'select', required: false, isActive: true, options: ['Apartment', 'PG'] },
  { fieldKey: 'amenities', label: 'Amenities', dataType: 'multi-select', required: false, isActive: true, options: ['WiFi', 'AC', 'Parking'] },
  { fieldKey: 'old_field', label: 'Old Field', dataType: 'string', required: true, isActive: false },
]

const expectIssue = (fn: () => unknown, pattern: RegExp) =>
  assert.throws(fn, (error: unknown) => {
    assert.ok(error instanceof BadRequestError)
    assert.equal(error.statusCode, 400)
    assert.equal(error.code, 'INVALID_ATTRIBUTES')
    const messages = (error.details as { message: string }[]).map((d) => d.message).join('\n')
    assert.match(messages, pattern)
    return true
  })

test('accepts valid attributes and normalises values', () => {
  const { attributes } = validateAttributes(defs, {
    monthly_rent: '15000',
    description: '  Nice place  ',
    code: 'ABC-123',
    pets_allowed: false,
    property_type: 'PG',
    amenities: ['WiFi', 'AC', 'WiFi'],
  })
  assert.deepEqual(attributes, {
    monthly_rent: 15000,
    description: 'Nice place',
    code: 'ABC-123',
    pets_allowed: false,
    property_type: 'PG',
    amenities: ['WiFi', 'AC'],
  })
})

test('empty optional values from the admin form are dropped instead of rejected', () => {
  const { attributes } = validateAttributes(defs, {
    monthly_rent: 5000,
    description: '',
    property_type: '',
    amenities: [],
    code: null,
  })
  assert.deepEqual(attributes, { monthly_rent: 5000 })
})

test('required fields are enforced (empty string and missing both count as missing)', () => {
  expectIssue(() => validateAttributes(defs, {}), /"Monthly Rent" is required/)
  expectIssue(() => validateAttributes(defs, { monthly_rent: '' }), /"Monthly Rent" is required/)
})

test('unknown attributes are rejected', () => {
  expectIssue(() => validateAttributes(defs, { monthly_rent: 5000, hacker: 1 }), /"hacker" is not a valid field/)
})

test('type checks per data type', () => {
  expectIssue(() => validateAttributes(defs, { monthly_rent: 'abc' }), /must be a number/)
  expectIssue(() => validateAttributes(defs, { monthly_rent: 5000, description: 42 }), /must be text/)
  expectIssue(() => validateAttributes(defs, { monthly_rent: 5000, pets_allowed: 'yes' }), /must be true or false/)
  expectIssue(() => validateAttributes(defs, { monthly_rent: 5000, property_type: 'Castle' }), /must be one of/)
  expectIssue(() => validateAttributes(defs, { monthly_rent: 5000, amenities: 'WiFi' }), /must be a list/)
  expectIssue(() => validateAttributes(defs, { monthly_rent: 5000, amenities: ['Pool'] }), /"Pool" is not a valid option/)
  expectIssue(() => validateAttributes(defs, { monthly_rent: 5000, amenities: [{ $gt: '' }] }), /not a valid option/)
})

test('number min/max and string regex rules are applied', () => {
  expectIssue(() => validateAttributes(defs, { monthly_rent: 10 }), /at least 1000/)
  expectIssue(() => validateAttributes(defs, { monthly_rent: 1e9 }), /at most 100000/)
  expectIssue(() => validateAttributes(defs, { monthly_rent: 5000, code: 'abc' }), /format is invalid/)
})

test('inactive fields are not required, submitted values for them are ignored, and their keys are reported', () => {
  const result = validateAttributes(defs, { monthly_rent: 5000, old_field: 'x' })
  assert.deepEqual(result.attributes, { monthly_rent: 5000 })
  assert.deepEqual(result.inactiveKeys, ['old_field'])
})

test('all problems are reported, not only the first', () => {
  assert.throws(
    () => validateAttributes(defs, { monthly_rent: 'x', property_type: 'Castle', foo: 1 }),
    (error: unknown) => {
      assert.ok(error instanceof BadRequestError)
      assert.equal((error.details as unknown[]).length, 3)
      return true
    }
  )
})
