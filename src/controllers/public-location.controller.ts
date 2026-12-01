import { Request, Response } from 'express'
import { PublicLocationService } from '@/services/public-location.service.js'

const publicLocationService = new PublicLocationService()

export class PublicLocationController {
  async list(_req: Request, res: Response) {
    const locations = await publicLocationService.getAll()
    res.json(locations)
  }
}
