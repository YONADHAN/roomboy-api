import { Router, Request, Response, NextFunction } from 'express'
import { UploadController } from '@/controllers/upload.controller.js'
import { adminOnly } from '@/middlewares/auth.middleware.js'
import { uploadSignatureLimiter } from '@/middlewares/rate-limit.middleware.js'
import { BadRequestError } from '@/constants/app-error.js'

const router = Router()
const controller = new UploadController()

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

// Every route requires an authenticated administrator; nobody else can obtain a signature.
router.use(...adminOnly)
router.param('uploadId', (_req: Request, _res: Response, next: NextFunction, value: string) => {
  if (!UUID.test(value)) return next(new BadRequestError('Invalid upload id', 'INVALID_ID'))
  next()
})

router.post('/signature', uploadSignatureLimiter, controller.createSignature)
router.post('/:uploadId/confirm', controller.confirm)
router.delete('/:uploadId', controller.remove)

export default router
