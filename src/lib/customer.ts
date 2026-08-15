import type { Request } from 'express'
import { getSupabase } from './supabase.js'

export type Customer = {
  id: string
  name: string
  email: string
  phone: string
  is_guest: boolean
}

export function publicCustomer(row: Customer) {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    phone: row.phone,
    isGuest: row.is_guest,
  }
}

export async function getCustomerFromRequest(req: Request): Promise<Customer | null> {
  const token = String(req.headers['x-customer-token'] || '').trim()
  if (!token) return null

  const supabase = getSupabase()
  const session = await supabase
    .from('customer_sessions')
    .select('customer_id')
    .eq('token', token)
    .maybeSingle()

  if (!session.data?.customer_id) return null

  const customer = await supabase
    .from('customers')
    .select('id, name, email, phone, is_guest')
    .eq('id', session.data.customer_id)
    .maybeSingle()

  return customer.data as Customer | null
}
