import { Router } from 'express'
import { AuthController } from '@/controllers/auth.controller.js'
import { adminOnly } from '@/middlewares/auth.middleware.js'
import {
  authLimiter,
  signinLimiterPerAccount,
  signinLimiterPerIp,
} from '@/middlewares/rate-limit.middleware.js'

const router = Router()
const controller = new AuthController()

router.use(authLimiter)

router.post('/signin', signinLimiterPerIp, signinLimiterPerAccount, controller.signin)
router.post('/refresh', controller.refresh)
router.post('/logout', controller.logout)
router.get('/me', ...adminOnly, controller.me)
router.post('/change-password', ...adminOnly, controller.changePassword)

export default router
