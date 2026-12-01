import { Request, Response } from 'express'
import { LocationService } from '@/services/feature/location.service.js'
import {
  CreateLocationSchema,
  UpdateLocationSchema,
  LocationQuerySchema,
} from '@/validations/location.validation.js'
import { paramOf } from '@/validations/common.validation.js'

const locationService = new LocationService()

export class LocationController {
  async create(req: Request, res: Response) {
    const data = CreateLocationSchema.parse(req.body)
    const location = await locationService.create(data)
    res.status(201).json(location)
  }

  async list(req: Request, res: Response) {
    const query = LocationQuerySchema.parse(req.query)
    const result = await locationService.getAll(query)
    res.json(result)
  }

  async getById(req: Request, res: Response) {
    const location = await locationService.getById(paramOf(req, 'id'))
    res.json(location)
  }

  async update(req: Request, res: Response) {
    const data = UpdateLocationSchema.parse(req.body)
    const location = await locationService.update(paramOf(req, 'id'), data)
    res.json(location)
  }

  async toggleStatus(req: Request, res: Response) {
    const location = await locationService.toggleStatus(paramOf(req, 'id'))
    res.json(location)
  }

  async delete(req: Request, res: Response) {
    await locationService.delete(paramOf(req, 'id'))
    res.json({ message: 'Location deleted successfully' })
  }
}
