import { Types } from 'mongoose'
import { LocationModel, ILocation } from '@/models/location.model.js'
import { escapeRegex } from '@/validations/common.validation.js'

interface GetLocationsInput {
  page: number
  limit: number
  search?: string
  isActive?: boolean
}

interface GetLocationsOutput {
  data: ILocation[]
  currentPage: number
  totalPages: number
  total: number
}

const NOT_DELETED = { isDeleted: { $ne: true } }

export class LocationRepository {
  async createLocation(data: Partial<ILocation>): Promise<ILocation> {
    const location = new LocationModel(data)
    return await location.save()
  }

  /** Lists non-deleted locations (soft-deleted ones are never returned). */
  async getLocations(input: GetLocationsInput): Promise<GetLocationsOutput> {
    const { page, limit, search, isActive } = input
    const skip = (page - 1) * limit

    const query: Record<string, unknown> = { ...NOT_DELETED }

    if (search) {
      const pattern = { $regex: escapeRegex(search), $options: 'i' }
      query.$or = [{ name: pattern }, { city: pattern }]
    }

    if (isActive !== undefined) {
      query.isActive = isActive
    }

    const [data, total] = await Promise.all([
      LocationModel.find(query).sort({ createdAt: -1 }).skip(skip).limit(limit),
      LocationModel.countDocuments(query),
    ])

    return {
      data,
      currentPage: page,
      totalPages: Math.ceil(total / limit) || 1,
      total,
    }
  }

  async getLocationById(id: string): Promise<ILocation | null> {
    return await LocationModel.findOne({ _id: id, ...NOT_DELETED })
  }

  async getActiveLocationById(id: string): Promise<ILocation | null> {
    return await LocationModel.findOne({ _id: id, isActive: true, ...NOT_DELETED })
  }

  async getLocationBySlug(slug: string): Promise<ILocation | null> {
    return await LocationModel.findOne({ slug: slug.toLowerCase(), ...NOT_DELETED })
  }

  /** Ids of locations whose properties must not appear on the public site. */
  async getHiddenLocationIds(): Promise<Types.ObjectId[]> {
    const rows = await LocationModel.find({ $or: [{ isActive: false }, { isDeleted: true }] })
      .select('_id')
      .lean()
    return rows.map((row) => row._id as Types.ObjectId)
  }

  /** Includes soft-deleted rows because the unique index does too. */
  async slugExists(slug: string, excludeId?: string): Promise<boolean> {
    const filter: Record<string, unknown> = { slug }
    if (excludeId) filter._id = { $ne: excludeId }
    return (await LocationModel.exists(filter)) !== null
  }

  async updateLocation(id: string, data: Partial<ILocation>): Promise<ILocation | null> {
    return await LocationModel.findOneAndUpdate(
      { _id: id, ...NOT_DELETED },
      { $set: data },
      { returnDocument: 'after', runValidators: true }
    )
  }

  async softDeleteLocation(id: string): Promise<ILocation | null> {
    return await LocationModel.findOneAndUpdate(
      { _id: id, ...NOT_DELETED },
      { $set: { isDeleted: true, isActive: false } },
      { returnDocument: 'after' }
    )
  }
}
