import { Router } from 'express'
import {
  addAdSpend,
  deleteAdSpend,
  loadFinance,
  summarizeFinance,
} from '../lib/finance.js'
import { getSupabase } from '../lib/supabase.js'

const router = Router()

async function loadOrderRows() {
  const { data, error } = await getSupabase()
    .from('orders')
    .select('id, order_number, status, created_at')
  if (error) throw error
  return (data || []).map((row) => ({
    id: String(row.id),
    orderNumber: String(row.order_number || ''),
    status: String(row.status || ''),
    createdAt: String(row.created_at || ''),
  }))
}

router.get('/', async (_req, res) => {
  try {
    res.setHeader('Cache-Control', 'no-store')
    const [finance, orders] = await Promise.all([loadFinance(), loadOrderRows()])
    res.json(summarizeFinance(finance, orders))
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not load profit'
    res.status(500).json({ error: message })
  }
})

router.post('/ads', async (req, res) => {
  try {
    const item = await addAdSpend({
      productId: req.body?.productId,
      productName: req.body?.productName,
      amount: req.body?.amount,
      date: req.body?.date,
      note: req.body?.note,
    })
    const [finance, orders] = await Promise.all([loadFinance(), loadOrderRows()])
    res.status(201).json({ item, ...summarizeFinance(finance, orders) })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not save ads spend'
    res.status(400).json({ error: message })
  }
})

router.delete('/ads/:id', async (req, res) => {
  try {
    await deleteAdSpend(String(req.params.id || ''))
    const [finance, orders] = await Promise.all([loadFinance(), loadOrderRows()])
    res.json(summarizeFinance(finance, orders))
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not delete ads spend'
    res.status(500).json({ error: message })
  }
})

export default router
