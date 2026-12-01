import { Router } from 'express'
import { PublicPropertyController } from '@/controllers/public-property.controller.js'
import { BusinessContactController } from '@/controllers/business_contact.controller.js'

const router = Router()
const controller = new PublicPropertyController()
const contactController = new BusinessContactController()

// Public routes - NO authentication required
router.get('/properties', controller.list)
// Registered before '/properties/:id' so "slug" is never treated as an id.
router.get('/properties/slug/:slug', controller.getBySlug)
router.get('/properties/:id', controller.getById)
router.get('/field-definitions', controller.getFieldDefinitions)
router.get('/contact', contactController.getPublic)

export default router
