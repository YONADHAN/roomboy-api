import { Request, Response } from 'express'
import { isValidObjectId } from 'mongoose'
import { PublicPropertyService } from '@/services/public-property.service.js'
import {
  PublicPropertyQuerySchema,
  PublicFieldDefinitionQuerySchema,
  PublicSlugSchema,
} from '@/validations/public-property.validation.js'
import { NotFoundError } from '@/constants/app-error.js'
import { paramOf } from '@/validations/common.validation.js'

const publicPropertyService = new PublicPropertyService()

export class PublicPropertyController {
  async list(req: Request, res: Response) {
    const query = PublicPropertyQuerySchema.parse(req.query)
    const result = await publicPropertyService.getAll(query, req.query as Record<string, unknown>)
    res.json(result)
  }

  async getById(req: Request, res: Response) {
    const id = paramOf(req, 'id')
    if (!isValidObjectId(id)) throw new NotFoundError('Property')
    res.json(await publicPropertyService.getById(id))
  }

  async getBySlug(req: Request, res: Response) {
    const parsed = PublicSlugSchema.safeParse(paramOf(req, 'slug'))
    if (!parsed.success) throw new NotFoundError('Property')
    res.json(await publicPropertyService.getBySlug(parsed.data))
  }

  async getFieldDefinitions(req: Request, res: Response) {
    const { entityType } = PublicFieldDefinitionQuerySchema.parse(req.query)
    const fieldDefinitions = await publicPropertyService.getFieldDefinitions(entityType)
    res.json(fieldDefinitions)
  }
}
