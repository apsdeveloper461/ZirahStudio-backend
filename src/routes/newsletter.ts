import { Router } from 'express'
import { getSupabase } from '../lib/supabase.js'

const router = Router()

function isEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)
}

function makeCoupon() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  let tag = ''
  for (let i = 0; i < 4; i += 1) {
    tag += chars[Math.floor(Math.random() * chars.length)]
  }
  return `FB10-${tag}`
}

router.post('/', async (req, res) => {
  try {
    const email = String(req.body?.email || '').trim().toLowerCase()
    if (!isEmail(email)) {
      res.status(400).json({ error: 'Enter a valid email' })
      return
    }

    const supabase = getSupabase()
    const existing = await supabase
      .from('newsletter_subscribers')
      .select('email, coupon_code')
      .eq('email', email)
      .maybeSingle()

    if (existing.data) {
      res.json({
        email: existing.data.email,
        coupon: existing.data.coupon_code,
        discount: 10,
        already: true,
      })
      return
    }

    let coupon = makeCoupon()
    for (let i = 0; i < 4; i += 1) {
      const clash = await supabase
        .from('newsletter_subscribers')
        .select('id')
        .eq('coupon_code', coupon)
        .maybeSingle()
      if (!clash.data) break
      coupon = makeCoupon()
    }

    const { data, error } = await supabase
      .from('newsletter_subscribers')
      .insert({ email, coupon_code: coupon })
      .select('email, coupon_code')
      .single()

    if (error) {
      if (error.code === '23505') {
        const again = await supabase
          .from('newsletter_subscribers')
          .select('email, coupon_code')
          .eq('email', email)
          .maybeSingle()
        if (again.data) {
          res.json({
            email: again.data.email,
            coupon: again.data.coupon_code,
            discount: 10,
            already: true,
          })
          return
        }
      }
      throw error
    }

    res.status(201).json({
      email: data.email,
      coupon: data.coupon_code,
      discount: 10,
      already: false,
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not create coupon'
    res.status(500).json({ error: message })
  }
})

export default router
