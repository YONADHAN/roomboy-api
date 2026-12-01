import { Router } from 'express'
import { PropertyController } from '@/controllers/property.controller.js'
import { adminOnly } from '@/middlewares/auth.middleware.js'
import { validateObjectIdParam } from '@/validations/common.validation.js'

const router = Router()
const controller = new PropertyController()

// All routes require an authenticated admin
router.use(...adminOnly)
router.param('id', validateObjectIdParam)

router.post('/', controller.create)
router.get('/', controller.list)
router.get('/:id', controller.getById)
router.put('/:id', controller.update)
router.patch('/:id/status', controller.updateStatus)
router.delete('/:id', controller.delete)

export default router
