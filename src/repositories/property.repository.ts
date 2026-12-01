import { PropertyModel, IProperty, PropertyStatus } from '@/models/property.model.js'
import { PropertyQueryDTO } from '@/validations/property.validation.js'
import { escapeRegex } from '@/validations/common.validation.js'

const NOT_DELETED = { isDeleted: { $ne: true } }
const WITHOUT_SLUG = { $or: [{ slug: { $exists: false } }, { slug: null }, { slug: '' }] }

export class PropertyRepository {
  async create(data: Partial<IProperty>): Promise<IProperty> {
    const property = new PropertyModel({
      ...data,
      entityType: 'property',
    })
    return await property.save()
  }

  async findById(id: string): Promise<IProperty | null> {
    return await PropertyModel.findOne({ _id: id, ...NOT_DELETED })
  }

  async findAll(query: PropertyQueryDTO) {
    const { status, city, search, page, limit } = query

    const filter: Record<string, unknown> = { ...NOT_DELETED }

    if (status) {
      filter.status = status
    }

    if (city) {
      // `location` is an ObjectId reference; the display city lives on the address.
      filter['address.city'] = { $regex: `^${escapeRegex(city)}$`, $options: 'i' }
    }

    if (search) {
      // Partial, case-insensitive match (the $text index only matches whole words).
      const pattern = { $regex: escapeRegex(search), $options: 'i' }
      filter.$or = [{ title: pattern }, { 'address.city': pattern }, { 'address.locality': pattern }]
    }

    const skip = (page - 1) * limit

    const [data, total] = await Promise.all([
      PropertyModel.find(filter)
        .populate('location', 'name city slug')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      PropertyModel.countDocuments(filter),
    ])

    return {
      data,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    }
  }

  /** `set` may use dotted paths (e.g. "address.city") so nested objects are merged, not replaced. */
  async update(id: string, set: Record<string, unknown>): Promise<IProperty | null> {
    return await PropertyModel.findOneAndUpdate(
      { _id: id, ...NOT_DELETED },
      { $set: set },
      { returnDocument: 'after', runValidators: true }
    )
  }

  async updateStatus(id: string, status: PropertyStatus): Promise<IProperty | null> {
    return await PropertyModel.findOneAndUpdate(
      { _id: id, ...NOT_DELETED },
      { $set: { status } },
      { returnDocument: 'after', runValidators: true }
    )
  }

  async softDelete(id: string): Promise<IProperty | null> {
    return await PropertyModel.findOneAndUpdate(
      { _id: id, ...NOT_DELETED },
      { $set: { isDeleted: true } },
      { returnDocument: 'after' }
    )
  }

  async countByLocation(locationId: string): Promise<number> {
    return await PropertyModel.countDocuments({ location: locationId, ...NOT_DELETED })
  }

  /** Includes soft-deleted rows because the unique index does too. */
  async slugExists(slug: string): Promise<boolean> {
    return (await PropertyModel.exists({ slug })) !== null
  }

  async findWithoutSlug(limit: number) {
    return await PropertyModel.find(WITHOUT_SLUG).select('_id title').limit(limit).lean()
  }

  /** Returns false when another writer assigned a slug first. */
  async setSlugIfMissing(id: string, slug: string): Promise<boolean> {
    const result = await PropertyModel.updateOne({ _id: id, ...WITHOUT_SLUG }, { $set: { slug } })
    return result.modifiedCount === 1
  }
}
