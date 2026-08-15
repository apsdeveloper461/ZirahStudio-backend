import express from 'express'
import { cors } from './middleware/cors.ts'
import authRouter from './routes/auth.ts'
import categoriesRouter from './routes/categories.ts'
import productsRouter from './routes/products.ts'
import uploadsRouter from './routes/uploads.ts'
import newsletterRouter from './routes/newsletter.ts'
import shopRouter from './routes/shop.ts'
import ordersRouter from './routes/orders.ts'
import settingsRouter from './routes/settings.ts'
import couponsRouter from './routes/coupons.ts'
import customersRouter from './routes/customers.ts'
import accountRouter from './routes/account.ts'
import notificationsRouter from './routes/notifications.ts'
import reviewsRouter from './routes/reviews.ts'
import salesRouter from './routes/sales.ts'
import reportsRouter from './routes/reports.ts'
import visitsRouter from './routes/visits.ts'

const app = express()

app.use(cors)
app.use(express.json({ limit: '10mb' }))

app.get('/healthz', (_req, res) => {
  res.status(200).json({ status: 'ok', timestamp: new Date().toISOString() })
})

app.use('/api/auth', authRouter)
app.use('/api/categories', categoriesRouter)
app.use('/api/products', productsRouter)
app.use('/api/uploads', uploadsRouter)
app.use('/api/newsletter', newsletterRouter)
app.use('/api', shopRouter)
app.use('/api/orders', ordersRouter)
app.use('/api/settings', settingsRouter)
app.use('/api/coupons', couponsRouter)
app.use('/api/customers', customersRouter)
app.use('/api/account', accountRouter)
app.use('/api/notifications', notificationsRouter)
app.use('/api/reviews', reviewsRouter)
app.use('/api/sales', salesRouter)
app.use('/api/reports', reportsRouter)
app.use('/api/visits', visitsRouter)

export default app
