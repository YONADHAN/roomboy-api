import { Request, Response } from 'express'
import { UploadService } from '@/services/upload.service.js'
import { paramOf } from '@/validations/common.validation.js'
import { SessionExpiredError } from '@/constants/auth-errors.js'

const uploadService = new UploadService()

const userIdOf = (req: Request): string => {
  if (!req.user) throw new SessionExpiredError('Unauthorized')
  return req.user.userId
}

export class UploadController {
  async createSignature(req: Request, res: Response) {
    res.status(201).json(await uploadService.createSignature(userIdOf(req)))
  }

  async confirm(req: Request, res: Response) {
    res.json(await uploadService.confirm(paramOf(req, 'uploadId'), userIdOf(req)))
  }

  async remove(req: Request, res: Response) {
    const result = await uploadService.remove(paramOf(req, 'uploadId'), userIdOf(req))
    // 202: Cloudinary was unavailable; the image is deleted by the background cleanup.
    res.status(result === 'deleted' ? 200 : 202).json({ success: true, status: result })
  }
}
