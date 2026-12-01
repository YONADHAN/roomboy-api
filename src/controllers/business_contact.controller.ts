import { Request, Response } from 'express'
import { BusinessContactService } from '@/services/feature/business_contact.service.js'
import {
  CreateBusinessContactSchema,
  UpdateBusinessContactSchema,
  BusinessContactQuerySchema,
} from '@/validations/business_contact.validation.js'
import { paramOf } from '@/validations/common.validation.js'

const contactService = new BusinessContactService()

export class BusinessContactController {
  async create(req: Request, res: Response) {
    const data = CreateBusinessContactSchema.parse(req.body)
    const contact = await contactService.create(data)
    res.status(201).json(contact)
  }

  async list(req: Request, res: Response) {
    const query = BusinessContactQuerySchema.parse(req.query)
    const result = await contactService.getAll(query)
    res.json(result)
  }

  async getById(req: Request, res: Response) {
    const contact = await contactService.getById(paramOf(req, 'id'))
    res.json(contact)
  }

  async update(req: Request, res: Response) {
    const data = UpdateBusinessContactSchema.parse(req.body)
    const contact = await contactService.update(paramOf(req, 'id'), data)
    res.json(contact)
  }

  async toggleStatus(req: Request, res: Response) {
    const contact = await contactService.toggleStatus(paramOf(req, 'id'))
    res.json(contact)
  }

  async delete(req: Request, res: Response) {
    await contactService.delete(paramOf(req, 'id'))
    res.status(204).send()
  }

  /** Public: GET /api/v1/public/contact */
  async getPublic(_req: Request, res: Response) {
    const contact = await contactService.getPublicContact()
    res.set('Cache-Control', 'public, max-age=60')
    res.json(contact)
  }
}
