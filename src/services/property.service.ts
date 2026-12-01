import { Types } from 'mongoose'
import { PropertyRepository } from '@/repositories/property.repository.js'
import { LocationRepository } from '@/repositories/location.repository.js'
import { DynamicAttributeValidationService } from '@/services/dynamic-attribute-validation.service.js'
import { CreatePropertyDTO, UpdatePropertyDTO, PropertyQueryDTO } from '@/validations/property.validation.js'
import { IProperty, PropertyStatus } from '@/models/property.model.js'
import { BadRequestError, NotFoundError } from '@/constants/app-error.js'
import { generateUniqueSlug } from '@/utils/slug.utils.js'

export class PropertyService {
  private repository: PropertyRepository
  private locationRepository: LocationRepository
  private attributeValidator: DynamicAttributeValidationService

  constructor() {
    this.repository = new PropertyRepository()
    this.locationRepository = new LocationRepository()
    this.attributeValidator = new DynamicAttributeValidationService()
  }

  private async assertLocationUsable(locationId: string, allowInactive = false) {
    const location = allowInactive
      ? await this.locationRepository.getLocationById(locationId)
      : await this.locationRepository.getActiveLocationById(locationId)
    if (!location) {
      throw new BadRequestError('Selected location does not exist or is inactive', 'INVALID_LOCATION')
    }
  }

  private uniqueSlug(title: string) {
    return generateUniqueSlug(title, (candidate) => this.repository.slugExists(candidate), { fallback: 'property' })
  }

  async create(data: CreatePropertyDTO): Promise<IProperty> {
    await this.assertLocationUsable(data.location)
    const { attributes } = await this.attributeValidator.validate('property', data.attributes ?? {})

    return await this.repository.create({
      ...data,
      location: new Types.ObjectId(data.location),
      attributes,
      slug: await this.uniqueSlug(data.title),
    })
  }

  async getAll(query: PropertyQueryDTO) {
    return await this.repository.findAll(query)
  }

  async getById(id: string): Promise<IProperty> {
    const property = await this.repository.findById(id)
    if (!property) throw new NotFoundError('Property')
    return property
  }

  async update(id: string, data: UpdatePropertyDTO): Promise<IProperty> {
    const property = await this.getById(id)
    const set: Record<string, unknown> = {}

    if (data.title !== undefined) set.title = data.title
    if (data.status !== undefined) set.status = data.status
    if (data.images !== undefined) set.images = data.images
    if (data.coordinates !== undefined) set.coordinates = data.coordinates

    if (data.location !== undefined) {
      // An existing (now inactive) location may be kept, but a new one must be active.
      await this.assertLocationUsable(data.location, data.location === String(property.location))
      set.location = new Types.ObjectId(data.location)
    }

    // Merge address fields instead of replacing the whole sub-document.
    if (data.address) {
      for (const [key, value] of Object.entries(data.address)) {
        if (value !== undefined) set[`address.${key}`] = value
      }
    }

    if (data.attributes !== undefined) {
      // The submitted attributes replace the active ones; values of deactivated
      // fields are preserved so that toggling a field off does not destroy data.
      const { attributes, inactiveKeys } = await this.attributeValidator.validate('property', data.attributes)
      const current = property.attributes ?? {}
      const preserved = Object.fromEntries(Object.entries(current).filter(([key]) => inactiveKeys.includes(key)))
      set.attributes = { ...preserved, ...attributes }
    }

    if (!property.slug) {
      set.slug = await this.uniqueSlug(data.title ?? property.title)
    }

    const updated = await this.repository.update(id, set)
    if (!updated) throw new NotFoundError('Property')
    return updated
  }

  async updateStatus(id: string, status: PropertyStatus): Promise<IProperty> {
    const updated = await this.repository.updateStatus(id, status)
    if (!updated) throw new NotFoundError('Property')
    return updated
  }

  async delete(id: string): Promise<IProperty> {
    const deleted = await this.repository.softDelete(id)
    if (!deleted) throw new NotFoundError('Property')
    return deleted
  }

  /** Assigns slugs to properties created before slugs existed. Idempotent. */
  async backfillSlugs(batchSize = 200): Promise<number> {
    let updated = 0
    for (;;) {
      const batch = await this.repository.findWithoutSlug(batchSize)
      if (batch.length === 0) return updated
      for (const property of batch) {
        await this.repository.setSlug(String(property._id), await this.uniqueSlug(property.title))
        updated += 1
      }
    }
  }
}
