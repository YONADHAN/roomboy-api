import { generateUniqueSlug, withUniqueSlug } from '@/utils/slug.utils.js'
import { LocationRepository } from '@/repositories/location.repository.js'
import { PropertyRepository } from '@/repositories/property.repository.js'
import { CreateLocationDTO, UpdateLocationDTO, LocationQueryDTO } from '@/validations/location.validation.js'
import { ILocation } from '@/models/location.model.js'
import { ConflictError, NotFoundError } from '@/constants/app-error.js'

const locationRepo = new LocationRepository()
const propertyRepo = new PropertyRepository()

export class LocationService {
  async create(data: CreateLocationDTO): Promise<ILocation> {
    return await withUniqueSlug(
      () =>
        generateUniqueSlug(`${data.name} ${data.city}`, (candidate) => locationRepo.slugExists(candidate), {
          fallback: 'location',
        }),
      (slug) => locationRepo.createLocation({ ...data, slug })
    )
  }

  async getAll(query: LocationQueryDTO) {
    return await locationRepo.getLocations(query)
  }

  async getById(id: string): Promise<ILocation> {
    const location = await locationRepo.getLocationById(id)
    if (!location) throw new NotFoundError('Location')
    return location
  }

  async update(id: string, data: UpdateLocationDTO): Promise<ILocation> {
    const current = await this.getById(id)
    const update: Partial<ILocation> = { ...data }

    const nameChanged = data.name !== undefined && data.name !== current.name
    const cityChanged = data.city !== undefined && data.city !== current.city

    // Keep the public URL in sync with the name, without colliding with other locations.
    const location =
      nameChanged || cityChanged
        ? await withUniqueSlug(
            () =>
              generateUniqueSlug(
                `${data.name ?? current.name} ${data.city ?? current.city}`,
                (candidate) => locationRepo.slugExists(candidate, id),
                { fallback: 'location' }
              ),
            (slug) => locationRepo.updateLocation(id, { ...update, slug })
          )
        : await locationRepo.updateLocation(id, update)
    if (!location) throw new NotFoundError('Location')
    return location
  }

  async toggleStatus(id: string): Promise<ILocation> {
    const location = await this.getById(id)
    const updated = await locationRepo.updateLocation(id, { isActive: !location.isActive })
    if (!updated) throw new NotFoundError('Location')
    return updated
  }

  async delete(id: string): Promise<ILocation> {
    await this.getById(id)

    const propertyCount = await propertyRepo.countByLocation(id)
    if (propertyCount > 0) {
      throw new ConflictError(
        `This location is used by ${propertyCount} propert${propertyCount === 1 ? 'y' : 'ies'}. ` +
          'Move or delete those properties first, or deactivate the location instead.',
        'LOCATION_IN_USE'
      )
    }

    const location = await locationRepo.softDeleteLocation(id)
    if (!location) throw new NotFoundError('Location')
    return location
  }
}
