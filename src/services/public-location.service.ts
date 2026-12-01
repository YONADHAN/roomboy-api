import { LocationRepository } from '@/repositories/location.repository.js'
import { ILocation } from '@/models/location.model.js'

export interface PublicLocationDTO {
  locationId: string
  name: string
  slug: string
  city: string
  state: string
  description?: string
}

export class PublicLocationService {
  private repository: LocationRepository

  constructor() {
    this.repository = new LocationRepository()
  }

  async getAll(): Promise<PublicLocationDTO[]> {
    // Repository excludes soft-deleted rows; only active ones are public.
    const result = await this.repository.getLocations({
      page: 1,
      limit: 100,
      isActive: true,
    })

    return result.data.map((loc: ILocation) => ({
      locationId: String(loc._id),
      name: loc.name,
      slug: loc.slug,
      city: loc.city,
      state: loc.state,
      description: loc.description,
    }))
  }
}
