/**
 * Lists documents that prevent the unique indexes from being created.
 *
 *   npm run db:duplicates            # report only (default, changes nothing)
 *   npm run db:duplicates -- --apply # rename duplicate location/property slugs
 *
 * With --apply, the oldest document keeps its slug and every later duplicate gets
 * the next free "-2", "-3", … suffix. Duplicate user emails and field definitions
 * are only reported: they need a human decision.
 *
 * Uses MONGODB_URI from the environment / .env. Back up the database before --apply.
 */
import 'dotenv/config'
import mongoose from 'mongoose'
import { loadEnv, EnvValidationError } from '@/config/env.js'
import { connectDB, disconnectDB } from '@/config/db.js'
import { generateUniqueSlug } from '@/utils/slug.utils.js'

interface DuplicateGroup {
  _id: unknown
  docs: { id: mongoose.Types.ObjectId; createdAt?: Date }[]
}

const findDuplicates = async (collection: string, key: Record<string, unknown>, match: Record<string, unknown> = {}) =>
  await mongoose.connection
    .collection(collection)
    .aggregate<DuplicateGroup>([
      { $match: match },
      { $group: { _id: key, docs: { $push: { id: '$_id', createdAt: '$createdAt' } }, count: { $sum: 1 } } },
      { $match: { count: { $gt: 1 } } },
    ])
    .toArray()

const byAge = (a: DuplicateGroup['docs'][number], b: DuplicateGroup['docs'][number]) =>
  (a.createdAt?.getTime() ?? 0) - (b.createdAt?.getTime() ?? 0) || String(a.id).localeCompare(String(b.id))

const fixSlugs = async (collection: string, groups: DuplicateGroup[]) => {
  const col = mongoose.connection.collection(collection)
  const exists = async (slug: string) => (await col.countDocuments({ slug }, { limit: 1 })) > 0
  for (const group of groups) {
    const [keep, ...rename] = [...group.docs].sort(byAge)
    for (const doc of rename) {
      const slug = await generateUniqueSlug(String(group._id), exists)
      await col.updateOne({ _id: doc.id }, { $set: { slug } })
      console.log(`  ${collection} ${String(doc.id)}: "${String(group._id)}" -> "${slug}" (kept on ${String(keep.id)})`)
    }
  }
}

const main = async () => {
  try {
    loadEnv()
  } catch (error) {
    if (error instanceof EnvValidationError) {
      console.error(error.message)
      process.exit(1)
    }
    throw error
  }
  const apply = process.argv.includes('--apply')
  await connectDB()

  const slugMatch = { slug: { $type: 'string', $ne: '' } }
  const checks = {
    locations: await findDuplicates('locations', { $toLower: '$slug' }, slugMatch),
    properties: await findDuplicates('properties', { $toLower: '$slug' }, slugMatch),
    users: await findDuplicates('users', { $toLower: '$email' }),
    fielddefinitions: await findDuplicates('fielddefinitions', { entityType: '$entityType', fieldKey: '$fieldKey' }),
  }

  let total = 0
  for (const [collection, groups] of Object.entries(checks)) {
    for (const group of groups) {
      total += 1
      console.log(`${collection}: ${JSON.stringify(group._id)} used by ${group.docs.map((d) => String(d.id)).join(', ')}`)
    }
  }

  if (total === 0) {
    console.log('No duplicates found.')
  } else if (!apply) {
    console.log(`\n${total} duplicate group(s). Re-run with --apply to rename duplicate location/property slugs.`)
  } else {
    await fixSlugs('locations', checks.locations)
    await fixSlugs('properties', checks.properties)
    if (checks.users.length > 0 || checks.fielddefinitions.length > 0) {
      console.log('Duplicate users/field definitions were NOT changed; resolve them manually.')
    }
  }

  await disconnectDB()
}

main().catch(async (error) => {
  console.error(error instanceof Error ? error.message : error)
  await disconnectDB().catch((disconnectError) => console.error('Error while disconnecting:', disconnectError))
  process.exit(1)
})
