import { Router } from 'express'
import {
  loadStoreSettings,
  publicSettings,
  saveStoreSettings,
  type StoreSettings,
} from '../lib/store-settings.js'

const router = Router()

function paymentFrom(settings: StoreSettings) {
  return {
    codEnabled: settings.codEnabled,
    bankEnabled: settings.bankEnabled,
    bankName: settings.bankName,
    bankAccountNumber: settings.bankAccountNumber,
    bankAccountHolder: settings.bankAccountHolder,
    bankDiscount: settings.bankDiscount,
  }
}

router.get('/', async (_req, res) => {
  try {
    res.setHeader('Cache-Control', 'no-store')
    const item = await loadStoreSettings()
    res.json({ item })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not load settings'
    res.status(500).json({ error: message })
  }
})

router.get('/public', async (_req, res) => {
  try {
    res.setHeader('Cache-Control', 'no-store')
    const item = publicSettings(await loadStoreSettings())
    res.json({ item })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not load settings'
    res.status(500).json({ error: message })
  }
})

router.patch('/', async (req, res) => {
  try {
    const item = await saveStoreSettings((req.body || {}) as Partial<StoreSettings>)
    res.json({ item })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not save settings'
    res.status(500).json({ error: message })
  }
})

router.get('/payment', async (_req, res) => {
  try {
    const item = paymentFrom(await loadStoreSettings())
    res.json({ item })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not load payment settings'
    res.status(500).json({ error: message })
  }
})

router.patch('/payment', async (req, res) => {
  try {
    const body = req.body || {}
    const item = await saveStoreSettings({
      ...(typeof body.codEnabled === 'boolean' ? { codEnabled: body.codEnabled } : {}),
      ...(typeof body.bankEnabled === 'boolean' ? { bankEnabled: body.bankEnabled } : {}),
      ...(typeof body.bankName === 'string' ? { bankName: body.bankName } : {}),
      ...(typeof body.bankAccountNumber === 'string'
        ? { bankAccountNumber: body.bankAccountNumber }
        : {}),
      ...(typeof body.bankAccountHolder === 'string'
        ? { bankAccountHolder: body.bankAccountHolder }
        : {}),
      ...(body.bankDiscount != null
        ? { bankDiscount: Math.max(0, Number(body.bankDiscount) || 0) }
        : {}),
    })
    res.json({ item: paymentFrom(item) })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not save payment settings'
    res.status(500).json({ error: message })
  }
})

export default router
