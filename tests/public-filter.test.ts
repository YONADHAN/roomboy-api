import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Types } from 'mongoose'
import { buildPublicPropertyFilter, buildPublicPropertySort } from '@/services/public-property-filter.js'
import { PublicPropertyQuerySchema } from '@/validations/public-property.validation.js'
import { toPublicProperty } from '@/services/public-property.service.js'
import type { FieldDefinitionLike } from '@/services/dynamic-attribute-validation.service.js'

const definitions: FieldDefinitionLike[] = [
  { fieldKey: 'monthly_rent', label: 'Rent', dataType: 'number', required: true, isActive: true },
  { fieldKey: 'property_type', label: 'Type', dataType: 'select', required: false, isActive: true, options: ['Apartment', 'PG'] },
  { fieldKey: 'amenities', label: 'Amenities', dataType: 'multi-select', required: false, isActive: true, options: ['WiFi', 'AC'] },
  { fieldKey: 'preferred_tenants', label: 'Tenants', dataType: 'multi-select', required: false, isActive: true, options: ['Family', 'Bachelors'] },
  { fieldKey: 'pets_allowed', label: 'Pets', dataType: 'boolean', required: false, isActive: true },
]

const build = (rawQuery: Record<string, unknown>, locationId: Types.ObjectId | null = null) =>
  buildPublicPropertyFilter({
    query: PublicPropertyQuerySchema.parse(rawQuery),
    rawQuery,
    definitions,
    locationId,
  })

test('always restricts to active, non-deleted properties', () => {
  assert.deepEqual(build({}), { status: 'active', isDeleted: { $ne: true } })
})

test('properties of inactive/deleted locations are excluded', () => {
  const hidden = [new Types.ObjectId(), new Types.ObjectId()]
  const filter = buildPublicPropertyFilter({
    query: PublicPropertyQuerySchema.parse({}),
    rawQuery: {},
    definitions,
    locationId: null,
    hiddenLocationIds: hidden,
  })
  assert.deepEqual(filter, { status: 'active', isDeleted: { $ne: true }, location: { $nin: hidden } })
})

test('search input is regex-escaped (no ReDoS / regex errors)', () => {
  const filter = build({ search: '(a+)+$' })
  const and = filter.$and as { $or: { title: { $regex: string } }[] }[]
  assert.equal(and[0].$or[0].title.$regex, '\\(a\\+\\)\\+\\$')
})

test('unknown and operator-like query keys are ignored', () => {
  const filter = build({ utm_source: 'google', $where: 'sleep(1000)', 'attributes.x': '1' })
  assert.deepEqual(filter, { status: 'active', isDeleted: { $ne: true } })
})

test('select filters only accept defined options and use $in', () => {
  assert.deepEqual(build({ property_type: ['PG', 'Castle'] })['attributes.property_type'], { $in: ['PG'] })
  assert.equal(build({ property_type: 'Castle' })['attributes.property_type'], undefined)
})

test('amenities require all values; other multi-selects match any', () => {
  assert.deepEqual(build({ amenities: ['WiFi', 'AC'] })['attributes.amenities'], { $all: ['WiFi', 'AC'] })
  assert.deepEqual(build({ preferred_tenants: 'Family' })['attributes.preferred_tenants'], { $in: ['Family'] })
})

test('boolean filters are coerced from strings', () => {
  assert.equal(build({ pets_allowed: 'true' })['attributes.pets_allowed'], true)
  assert.equal(build({ pets_allowed: 'false' })['attributes.pets_allowed'], false)
  assert.equal(build({ pets_allowed: 'maybe' })['attributes.pets_allowed'], undefined)
})

test('legacy min_rent/max_rent and generic <field>_min/_max ranges', () => {
  assert.deepEqual(build({ min_rent: '5000', max_rent: '20000' })['attributes.monthly_rent'], { $gte: 5000, $lte: 20000 })
  assert.deepEqual(build({ monthly_rent_min: '7000' })['attributes.monthly_rent'], { $gte: 7000 })
  assert.equal(build({ min_rent: 'abc' })['attributes.monthly_rent'], undefined)
})

test('a resolved location slug filters by location id only', () => {
  const id = new Types.ObjectId()
  const filter = build({ location: 'kakkanad-kochi' }, id)
  assert.equal(filter.location, id)
  assert.equal(filter.$and, undefined)
})

test('an unknown location slug falls back to an escaped address text match', () => {
  const filter = build({ location: 'kakkanad-kochi' })
  const and = filter.$and as { $or: { 'address.city': { $regex: string } }[] }[]
  assert.equal(and[0].$or[0]['address.city'].$regex, 'kakkanad|kochi')
})

test('query validation bounds pagination and sort', () => {
  assert.equal(PublicPropertyQuerySchema.safeParse({ limit: '500' }).success, false)
  assert.equal(PublicPropertyQuerySchema.safeParse({ page: '0' }).success, false)
  assert.equal(PublicPropertyQuerySchema.safeParse({ sort: 'evil' }).success, false)
  assert.equal(PublicPropertyQuerySchema.parse({ page: ['2', '3'] }).page, 2)
  assert.deepEqual(buildPublicPropertySort('price_asc'), { 'attributes.monthly_rent': 1, createdAt: -1, _id: -1 })
})

test('public DTO exposes only safe fields and active attributes', () => {
  const doc = {
    _id: new Types.ObjectId(),
    propertyId: 'uuid-1',
    slug: 'sea-view',
    title: 'Sea View',
    attributes: { monthly_rent: 12000, internal_note: 'owner phone 999' },
    address: { city: 'Kochi', locality: 'Kakkanad', street: 'Main St' },
    coordinates: { lat: 10, lng: 76 },
    images: ['https://res.cloudinary.com/x.jpg'],
    createdAt: new Date(),
    updatedAt: new Date(),
  }
  const dto = toPublicProperty(doc, new Set(['monthly_rent']))
  assert.deepEqual(dto.attributes, { monthly_rent: 12000 })
  assert.equal(dto.price, 12000)
  assert.equal(dto.slug, 'sea-view')
  assert.equal(dto.mainImage, 'https://res.cloudinary.com/x.jpg')
  assert.deepEqual(dto.location, { city: 'Kochi', address: 'Kakkanad' })
  assert.ok(!('status' in dto) && !('isDeleted' in dto))

  const legacy = toPublicProperty({ ...doc, slug: undefined, images: [] }, new Set())
  assert.equal(legacy.slug, 'uuid-1')
  assert.equal(legacy.mainImage, '')
  assert.equal(legacy.price, 0)
})
