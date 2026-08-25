import type { NextFunction, Request, Response } from 'express'

const extraOrigins = [
  'http://localhost:3000',
  'http://localhost:3001',
  'http://127.0.0.1:3000',
  'http://127.0.0.1:3001',
  'https://dashboard.femalebazaar.com',
  'https://www.femalebazaar.com',
  'https://femalebazaar.com',
]

export function cors(req: Request, res: Response, next: NextFunction) {
  const configured = [
    process.env.CORS_ORIGINS || '',
    process.env.DASHBOARD_URL || '',
    process.env.FRONTEND_URL || '',
  ]
    .join(',')
    .split(',')
    .map((item) => item.trim().replace(/\/$/, ''))
    .filter(Boolean)

  const allowed = new Set([...configured, ...extraOrigins])
  const origin = req.headers.origin

  if (origin && allowed.has(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin)
    res.setHeader('Vary', 'Origin')
  }

  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PATCH,DELETE,OPTIONS')
  res.setHeader(
    'Access-Control-Allow-Headers',
    'Content-Type, Authorization, X-Customer-Token',
  )

  if (req.method === 'OPTIONS') {
    res.status(204).end()
    return
  }

  next()
}
