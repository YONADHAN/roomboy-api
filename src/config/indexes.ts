import type { Model } from 'mongoose'
import { UserModel } from '@/models/user.model.js'
import { LocationModel } from '@/models/location.model.js'
import { PropertyModel } from '@/models/property.model.js'
import { FieldDefinitionModel } from '@/models/field-definition.model.js'
import { BusinessContactModel } from '@/models/business-contact.model.js'
import { UploadModel } from '@/models/upload.model.js'
import { isDuplicateKeyError } from '@/utils/db-errors.js'

export class IndexCreationError extends Error {
  constructor(public readonly failures: string[]) {
    super(`Could not create required MongoDB indexes:\n  - ${failures.join('\n  - ')}`)
    this.name = 'IndexCreationError'
  }
}

/** The part of a Mongoose model this module needs (models differ in document type). */
export type IndexedModel = Pick<Model<unknown>, 'createIndexes'> & { collection: { collectionName: string } }

const MODELS: IndexedModel[] = [
  UserModel,
  LocationModel,
  PropertyModel,
  FieldDefinitionModel,
  BusinessContactModel,
  UploadModel,
]

const describe = (error: unknown): string => {
  const message = error instanceof Error ? error.message : String(error)
  if (isDuplicateKeyError(error)) {
    return `${message} — existing documents contain duplicate values. Run "npm run db:duplicates" to list them.`
  }
  return message
}

/**
 * Creates every index declared on the models and fails if any cannot be built.
 *
 * Mongoose's background `autoIndex` only emits an event when an index fails
 * (e.g. a unique index over data that already contains duplicates), which leaves
 * the API running without the uniqueness guarantees the code relies on. Creating
 * indexes explicitly at startup turns that into a clear startup error.
 */
export const ensureIndexes = async (models: IndexedModel[] = MODELS): Promise<void> => {
  const failures: string[] = []
  for (const model of models) {
    try {
      await model.createIndexes()
    } catch (error) {
      failures.push(`${model.collection.collectionName}: ${describe(error)}`)
    }
  }
  if (failures.length > 0) throw new IndexCreationError(failures)
}
