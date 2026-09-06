import express from 'express'
import { cors } from './middleware/cors.js'
import authRouter from './routes/auth.js'
import categoriesRouter from './routes/categories.js'
import productsRouter from './routes/products.js'
import uploadsRouter from './routes/uploads.js'
import newsletterRouter from './routes/newsletter.js'
import shopRouter from './routes/shop.js'
import ordersRouter from './routes/orders.js'
import settingsRouter from './routes/settings.js'
import couponsRouter from './routes/coupons.js'
import customersRouter from './routes/customers.js'
import accountRouter from './routes/account.js'
import notificationsRouter from './routes/notifications.js'
import reviewsRouter from './routes/reviews.js'
import salesRouter from './routes/sales.js'
import reportsRouter from './routes/reports.js'
import visitsRouter from './routes/visits.js'
import contactRouter from './routes/contact.js'
import financeRouter from './routes/finance.js'

const app = express()

app.use(cors)
app.use(express.json({ limit: '40mb' }))

app.get('/healthz', (_req, res) => {
  res.status(200).json({ status: 'ok', timestamp: new Date().toISOString() })
})
app.get('/health', (_req, res) => {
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
app.use('/api/contact', contactRouter)
app.use('/api/finance', financeRouter)

export default app
