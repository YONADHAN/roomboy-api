import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createSlug, generateUniqueSlug } from '@/utils/slug.utils.js'

test('createSlug produces URL-safe slugs', () => {
  assert.equal(createSlug('Kakkanad Kochi'), 'kakkanad-kochi')
  assert.equal(createSlug('  Café  Déjà_vu!! '), 'cafe-deja-vu')
  assert.equal(createSlug('2 BHK @ MG Road, Kochi'), '2-bhk-mg-road-kochi')
  assert.equal(createSlug('a.b.c', { strict: true }), 'a-b-c')
  assert.equal(createSlug('---'), '')
})

test('generateUniqueSlug returns the base slug when it is free', async () => {
  assert.equal(await generateUniqueSlug('Sea View Apartment', async () => false), 'sea-view-apartment')
})

test('generateUniqueSlug appends an incrementing suffix on collisions', async () => {
  const taken = new Set(['sea-view', 'sea-view-2'])
  assert.equal(await generateUniqueSlug('Sea View', async (s) => taken.has(s)), 'sea-view-3')
})

test('generateUniqueSlug falls back to a random suffix after many collisions', async () => {
  const slug = await generateUniqueSlug('Room', async (s) => s === 'room' || /^room-\d+$/.test(s), { maxAttempts: 3 })
  assert.match(slug, /^room-[0-9a-f]{6}$/)
})

test('generateUniqueSlug uses the fallback for titles without slug characters', async () => {
  assert.equal(await generateUniqueSlug('മലയാളം', async () => false, { fallback: 'property' }), 'property')
})

test('generateUniqueSlug truncates very long titles', async () => {
  const slug = await generateUniqueSlug('word '.repeat(100), async () => false)
  assert.ok(slug.length <= 80)
  assert.ok(!slug.endsWith('-'))
})
