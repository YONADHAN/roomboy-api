import express, { Request, Response } from 'express'
import cors from 'cors'
import morgan from 'morgan'
import cookieParser from 'cookie-parser'
import mongoose from 'mongoose'
import authRoutes from '@/routes/auth.routes.js'
import locationRoutes from '@/routes/location.routes.js'
import businessContactRoutes from '@/routes/business_contact.routes.js'
import fieldDefinitionRoutes from '@/routes/field-definition.routes.js'
import propertyRoutes from '@/routes/property.routes.js'
import uploadRoutes from '@/routes/upload.routes.js'
import publicPropertyRoutes from '@/routes/public-property.routes.js'
import publicLocationRoutes from '@/routes/public-location.routes.js'
import { errorMiddleware, notFoundHandler } from '@/middlewares/error.middleware.js'
import { buildCorsOptions, requireJsonBody, securityHeaders } from '@/middlewares/security.middleware.js'
import { getEnv } from '@/config/env.js'

export const createApp = () => {
  const env = getEnv()
  const app = express()

  app.disable('x-powered-by')
  // Number of trusted proxy hops (Render/Railway/Nginx); false ignores X-Forwarded-For.
  app.set('trust proxy', env.TRUST_PROXY)

  app.use(securityHeaders)
  app.use(cors(buildCorsOptions()))
  app.use(express.json({ limit: '1mb' }))
  app.use(cookieParser())
  if (env.NODE_ENV !== 'test') {
    app.use(morgan(env.NODE_ENV === 'production' ? 'combined' : 'dev'))
  }

  // Health check (reports DB connectivity without exposing details)
  app.get('/health', (_req: Request, res: Response) => {
    const dbConnected = mongoose.connection.readyState === 1
    res.status(dbConnected ? 200 : 503).json({
      status: dbConnected ? 'OK' : 'DEGRADED',
      database: dbConnected ? 'connected' : 'disconnected',
      message: 'Room app API running',
    })
  })

  app.use('/auth', requireJsonBody, authRoutes)
  app.use('/api/v1/admin', requireJsonBody)
  app.use('/api/v1/admin/locations', locationRoutes)
  app.use('/api/v1/admin/business-contacts', businessContactRoutes)
  app.use('/api/v1/admin/field-definitions', fieldDefinitionRoutes)
  app.use('/api/v1/admin/properties', propertyRoutes)
  app.use('/api/v1/admin/uploads', uploadRoutes)
  app.use('/api/v1/public/locations', publicLocationRoutes)
  app.use('/api/v1/public', publicPropertyRoutes)

  app.use(notFoundHandler)
  app.use(errorMiddleware)
  return app
}
