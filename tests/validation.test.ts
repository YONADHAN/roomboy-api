import { test } from 'node:test'
import assert from 'node:assert/strict'
import { CreatePropertySchema, UpdatePropertySchema } from '@/validations/property.validation.js'
import { LocationQuerySchema, UpdateLocationSchema } from '@/validations/location.validation.js'
import { CreateFieldDefinitionSchema, UpdateFieldDefinitionSchema, FieldDefinitionQuerySchema } from '@/validations/field-definition.validation.js'
import { CreateBusinessContactSchema } from '@/validations/business_contact.validation.js'
import { SignInSchema, ChangePasswordSchema } from '@/validations/auth.validation.js'
import { PropertyModel } from '@/models/property.model.js'
import { FieldDefinitionModel } from '@/models/field-definition.model.js'
import { Types } from 'mongoose'

const validProperty = {
  title: 'Sea View Apartment',
  location: '64b7f0f0f0f0f0f0f0f0f0f0',
  address: { city: 'Kochi', locality: 'Kakkanad' },
  coordinates: { lat: 10.01, lng: 76.34 },
  images: ['https://res.cloudinary.com/demo/image/upload/a.jpg'],
  attributes: { monthly_rent: 12000 },
}

test('property: valid payload passes', () => {
  assert.equal(CreatePropertySchema.safeParse(validProperty).success, true)
})

test('property: rejects malformed location ids, out-of-range coordinates and unsafe image URLs', () => {
  assert.equal(CreatePropertySchema.safeParse({ ...validProperty, location: 'abc' }).success, false)
  assert.equal(CreatePropertySchema.safeParse({ ...validProperty, location: { $ne: null } }).success, false)
  assert.equal(CreatePropertySchema.safeParse({ ...validProperty, coordinates: { lat: 200, lng: 0 } }).success, false)
  assert.equal(CreatePropertySchema.safeParse({ ...validProperty, images: ['javascript:alert(1)'] }).success, false)
  assert.equal(CreatePropertySchema.safeParse({ ...validProperty, images: ['data:text/html,<script>'] }).success, false)
  // Plain http images would be mixed content on the HTTPS site.
  assert.equal(CreatePropertySchema.safeParse({ ...validProperty, images: ['http://tracker.example/p.gif'] }).success, false)
})

test('property: mass-assignment of internal fields is stripped', () => {
  const parsed = UpdatePropertySchema.parse({ title: 'New title', isDeleted: true, propertyId: 'x', slug: 'y' })
  assert.deepEqual(parsed, { title: 'New title' })
})

test('location query: "false" is parsed as false (previous z.coerce.boolean bug)', () => {
  assert.equal(LocationQuerySchema.parse({ isActive: 'false' }).isActive, false)
  assert.equal(LocationQuerySchema.parse({ isActive: 'true' }).isActive, true)
  assert.equal(LocationQuerySchema.parse({}).isActive, undefined)
  assert.equal(LocationQuerySchema.safeParse({ isActive: 'yes' }).success, false)
})

test('location: description is accepted on update (was silently dropped before)', () => {
  assert.equal(UpdateLocationSchema.parse({ description: 'Near metro' }).description, 'Near metro')
})

test('field definition: select types need options; options must be unique', () => {
  const base = { entityType: 'property', fieldKey: 'type', label: 'Type', dataType: 'select' }
  assert.equal(CreateFieldDefinitionSchema.safeParse(base).success, false)
  assert.equal(CreateFieldDefinitionSchema.safeParse({ ...base, options: ['A', 'A'] }).success, false)
  assert.equal(CreateFieldDefinitionSchema.safeParse({ ...base, options: ['A', 'B'] }).success, true)
})

test('field definition: invalid regex and min > max are rejected', () => {
  const base = { entityType: 'property', fieldKey: 'rent', label: 'Rent', dataType: 'number' }
  assert.equal(CreateFieldDefinitionSchema.safeParse({ ...base, rules: { min: 10, max: 1 } }).success, false)
  assert.equal(CreateFieldDefinitionSchema.safeParse({ ...base, dataType: 'string', rules: { regex: '([' } }).success, false)
  assert.equal(CreateFieldDefinitionSchema.safeParse({ ...base, fieldKey: 'Bad Key' }).success, false)
})

test('field definition: fieldKey/entityType cannot be changed through update', () => {
  const parsed = UpdateFieldDefinitionSchema.parse({ label: 'x', fieldKey: 'hack', entityType: 'service' })
  assert.deepEqual(parsed, { label: 'x' })
})

test('field definition query: isActive boolean parsing', () => {
  assert.equal(FieldDefinitionQuerySchema.parse({ isActive: 'false' }).isActive, false)
})

test('business contact: only http(s) links and a single primary phone', () => {
  const base = { displayName: 'Roomboy', phoneNumbers: [{ label: 'Primary', number: '9876543210', isPrimary: true }] }
  assert.equal(CreateBusinessContactSchema.safeParse(base).success, true)
  assert.equal(
    CreateBusinessContactSchema.safeParse({ ...base, socialLinks: [{ platform: 'whatsapp', url: 'javascript:alert(1)' }] }).success,
    false
  )
  assert.equal(CreateBusinessContactSchema.safeParse({ ...base, website: 'javascript:alert(1)' }).success, false)
  assert.equal(
    CreateBusinessContactSchema.safeParse({
      ...base,
      phoneNumbers: [
        { label: 'A', number: '9876543210', isPrimary: true },
        { label: 'B', number: '9876543211', isPrimary: true },
      ],
    }).success,
    false
  )
})

test('auth: email is normalised and NoSQL operators are rejected', () => {
  assert.equal(SignInSchema.parse({ email: ' Admin@Example.COM ', password: 'x' }).email, 'admin@example.com')
  assert.equal(SignInSchema.safeParse({ email: { $ne: null }, password: 'x' }).success, false)
  assert.equal(SignInSchema.safeParse({ email: 'a@b.co', password: { $ne: null } }).success, false)
})

test('auth: change password requires a different, 8+ character password', () => {
  assert.equal(ChangePasswordSchema.safeParse({ currentPassword: 'old-pass', newPassword: 'short' }).success, false)
  assert.equal(ChangePasswordSchema.safeParse({ currentPassword: 'same-pass', newPassword: 'same-pass' }).success, false)
  assert.equal(ChangePasswordSchema.safeParse({ currentPassword: 'old-pass', newPassword: 'new-password' }).success, true)
})

test('mongoose models enforce coordinate ranges and fieldKey format without a DB', () => {
  const property = new PropertyModel({
    title: 'x',
    location: new Types.ObjectId(),
    coordinates: { lat: 95, lng: 0 },
  })
  assert.ok(property.validateSync()?.errors['coordinates.lat'])

  const field = new FieldDefinitionModel({ entityType: 'property', fieldKey: 'Bad Key', label: 'x', dataType: 'string' })
  assert.ok(field.validateSync()?.errors.fieldKey)
})
