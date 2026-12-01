import { PropertyModel, IPropertyBase } from '@/models/property.model.js'
import { Types } from 'mongoose'

/** Only these fields ever leave the API on public endpoints. */
const PUBLIC_PROJECTION =
  '_id propertyId slug title attributes address coordinates images createdAt updatedAt'

export type PublicPropertyDocument = Pick<
  IPropertyBase,
  'propertyId' | 'slug' | 'title' | 'attributes' | 'address' | 'coordinates' | 'images' | 'createdAt' | 'updatedAt'
> & { _id: Types.ObjectId }

const PUBLIC_VISIBILITY = { status: 'active' as const, isDeleted: { $ne: true } }

/** Properties of inactive/deleted locations are hidden as well. */
const visibility = (hiddenLocationIds: Types.ObjectId[]) => ({
  ...PUBLIC_VISIBILITY,
  location: { $nin: hiddenLocationIds },
})

export class PublicPropertyRepository {
  async findById(id: string, hiddenLocationIds: Types.ObjectId[]): Promise<PublicPropertyDocument | null> {
    return await PropertyModel.findOne({ _id: id, ...visibility(hiddenLocationIds) })
      .select(PUBLIC_PROJECTION)
      .lean<PublicPropertyDocument>()
  }

  /** Resolves the SEO slug, falling back to the legacy propertyId used in older links. */
  async findBySlug(slug: string, hiddenLocationIds: Types.ObjectId[]): Promise<PublicPropertyDocument | null> {
    return await PropertyModel.findOne({
      $or: [{ slug: slug.toLowerCase() }, { propertyId: slug }],
      ...visibility(hiddenLocationIds),
    })
      .select(PUBLIC_PROJECTION)
      .lean<PublicPropertyDocument>()
  }

  async findAll(filter: Record<string, unknown>, sort: Record<string, 1 | -1>, page: number, limit: number) {
    const skip = (page - 1) * limit

    const [data, total] = await Promise.all([
      PropertyModel.find(filter).select(PUBLIC_PROJECTION).sort(sort).skip(skip).limit(limit).lean<PublicPropertyDocument[]>(),
      PropertyModel.countDocuments(filter),
    ])

    return { data, total }
  }
}
