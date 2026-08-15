import { Router } from 'express'
import { getCustomerFromRequest, publicCustomer } from '../lib/customer.ts'
import { hashPassword, makeToken, verifyPassword } from '../lib/password.ts'
import { loadStoreSettings } from '../lib/store-settings.ts'
import { getSupabase } from '../lib/supabase.ts'

const router = Router()

function isEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)
}

async function createSession(customerId: string) {
  const token = makeToken()
  const supabase = getSupabase()
  const { error } = await supabase
    .from('customer_sessions')
    .insert({ token, customer_id: customerId })
  if (error) throw error
  return token
}

router.post('/register', async (req, res) => {
  try {
    const store = await loadStoreSettings()
    if (!store.allowRegister) {
      res.status(403).json({ error: 'Registration is turned off' })
      return
    }

    const name = String(req.body?.name || '').trim()
    const email = String(req.body?.email || '').trim().toLowerCase()
    const phone = String(req.body?.phone || '').trim()
    const password = String(req.body?.password || '')

    if (!name) {
      res.status(400).json({ error: 'Enter your name' })
      return
    }
    if (!isEmail(email)) {
      res.status(400).json({ error: 'Enter a valid email' })
      return
    }
    if (phone.replace(/\D/g, '').length < 11) {
      res.status(400).json({ error: 'Enter a valid mobile number' })
      return
    }
    if (password.length < 6) {
      res.status(400).json({ error: 'Password must be at least 6 characters' })
      return
    }

    const supabase = getSupabase()
    const existing = await supabase
      .from('customers')
      .select('id')
      .eq('email', email)
      .maybeSingle()

    if (existing.data) {
      res.status(409).json({ error: 'This email already has an account. Please login.' })
      return
    }

    const { data, error } = await supabase
      .from('customers')
      .insert({
        name,
        email,
        phone,
        password_hash: hashPassword(password),
        is_guest: false,
      })
      .select('id, name, email, phone, is_guest')
      .single()

    if (error) throw error

    const token = await createSession(data.id)
    res.status(201).json({ token, customer: publicCustomer(data) })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not create account'
    res.status(500).json({ error: message })
  }
})

router.post('/login', async (req, res) => {
  try {
    const email = String(req.body?.email || '').trim().toLowerCase()
    const password = String(req.body?.password || '')

    if (!isEmail(email) || !password) {
      res.status(400).json({ error: 'Enter email and password' })
      return
    }

    const supabase = getSupabase()
    const { data, error } = await supabase
      .from('customers')
      .select('id, name, email, phone, is_guest, password_hash')
      .eq('email', email)
      .maybeSingle()

    if (error) throw error
    if (!data || !verifyPassword(password, data.password_hash)) {
      res.status(401).json({ error: 'Email or password is wrong' })
      return
    }

    const token = await createSession(data.id)
    res.json({
      token,
      customer: publicCustomer({
        id: data.id,
        name: data.name,
        email: data.email,
        phone: data.phone,
        is_guest: data.is_guest,
      }),
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not login'
    res.status(500).json({ error: message })
  }
})

router.get('/me', async (req, res) => {
  try {
    const customer = await getCustomerFromRequest(req)
    if (!customer) {
      res.status(401).json({ error: 'Please login' })
      return
    }
    res.json({ customer: publicCustomer(customer) })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not load account'
    res.status(500).json({ error: message })
  }
})

export default router
