import { Types } from 'mongoose'
import { PublicPropertyRepository, PublicPropertyDocument } from '@/repositories/public-property.repository.js'
import { LocationRepository } from '@/repositories/location.repository.js'
import { FieldDefinitionRepository } from '@/repositories/field-definition.repository.js'
import { PublicPropertyQueryDTO } from '@/validations/public-property.validation.js'
import { EntityType } from '@/models/field-definition.model.js'
import { NotFoundError } from '@/constants/app-error.js'
import {
  buildPublicPropertyFilter,
  buildPublicPropertySort,
  PRICE_ATTRIBUTE,
} from '@/services/public-property-filter.js'
import type { FieldDefinitionLike } from '@/services/dynamic-attribute-validation.service.js'

/** Response shape consumed by roomboy-public (kept backwards compatible). */
export interface PublicPropertyDTO {
  _id: string
  propertyId: string
  slug: string
  title: string
  price: number
  mainImage: string
  images: string[]
  location: { city: string; address: string }
  address: PublicPropertyDocument['address']
  coordinates?: { lat: number; lng: number }
  attributes: Record<string, unknown>
  createdAt: Date
  updatedAt: Date
}

const priceOf = (attributes: Record<string, unknown>): number => {
  for (const key of [PRICE_ATTRIBUTE, 'price', 'rent']) {
    const value = Number(attributes[key])
    if (Number.isFinite(value) && value > 0) return value
  }
  return 0
}

/** Maps a DB document to the public DTO, exposing only attributes of active fields. */
export const toPublicProperty = (doc: PublicPropertyDocument, activeKeys: Set<string>): PublicPropertyDTO => {
  const attributes = Object.fromEntries(
    Object.entries(doc.attributes ?? {}).filter(([key]) => activeKeys.has(key))
  )
  return {
    _id: String(doc._id),
    propertyId: doc.propertyId,
    slug: doc.slug || doc.propertyId,
    title: doc.title,
    price: priceOf(attributes),
    mainImage: doc.images?.[0] ?? '',
    images: doc.images ?? [],
    location: {
      city: doc.address?.city ?? '',
      address: doc.address?.locality || doc.address?.street || '',
    },
    address: doc.address ?? {},
    coordinates: doc.coordinates,
    attributes,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  }
}

export class PublicPropertyService {
  private repository = new PublicPropertyRepository()
  private locationRepository = new LocationRepository()
  private fieldDefinitionRepository = new FieldDefinitionRepository()

  private async activeDefinitions(entityType: EntityType = 'property'): Promise<FieldDefinitionLike[]> {
    return (await this.fieldDefinitionRepository.findActiveByEntityType(entityType)) as FieldDefinitionLike[]
  }

  async getAll(query: PublicPropertyQueryDTO, rawQuery: Record<string, unknown>) {
    const definitions = await this.activeDefinitions()

    const hiddenLocationIds = await this.locationRepository.getHiddenLocationIds()

    let locationId: Types.ObjectId | null = null
    if (query.location) {
      const location = await this.locationRepository.getLocationBySlug(query.location)
      if (location) {
        // An inactive location's id is in hiddenLocationIds, so this yields no results
        // instead of falling back to the loose text match used for unknown slugs.
        locationId = location._id as Types.ObjectId
      }
    }

    const filter = buildPublicPropertyFilter({ query, rawQuery, definitions, locationId, hiddenLocationIds })
    if (locationId && hiddenLocationIds.some((id) => id.equals(locationId))) {
      return this.emptyPage(query)
    }
    const { data, total } = await this.repository.findAll(
      filter,
      buildPublicPropertySort(query.sort),
      query.page,
      query.limit
    )

    const activeKeys = new Set(definitions.map((def) => def.fieldKey))
    return {
      data: data.map((doc) => toPublicProperty(doc, activeKeys)),
      meta: {
        total,
        page: query.page,
        limit: query.limit,
        totalPages: Math.ceil(total / query.limit),
      },
    }
  }

  private emptyPage(query: PublicPropertyQueryDTO) {
    return { data: [], meta: { total: 0, page: query.page, limit: query.limit, totalPages: 0 } }
  }

  async getById(id: string): Promise<PublicPropertyDTO> {
    const doc = await this.repository.findById(id, await this.locationRepository.getHiddenLocationIds())
    if (!doc) throw new NotFoundError('Property')
    const definitions = await this.activeDefinitions()
    return toPublicProperty(doc, new Set(definitions.map((def) => def.fieldKey)))
  }

  async getBySlug(slug: string): Promise<PublicPropertyDTO> {
    const doc = await this.repository.findBySlug(slug, await this.locationRepository.getHiddenLocationIds())
    if (!doc) throw new NotFoundError('Property')
    const definitions = await this.activeDefinitions()
    return toPublicProperty(doc, new Set(definitions.map((def) => def.fieldKey)))
  }

  async getFieldDefinitions(entityType: EntityType) {
    return await this.fieldDefinitionRepository.findActiveByEntityType(entityType)
  }
}
