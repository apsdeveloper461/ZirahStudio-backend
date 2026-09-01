import { sendEmail } from './mail.js'
import type { StoreSettings } from './store-settings.js'

type OrderItem = {
  name: string
  image?: string
  size?: string
  color?: string
  price: number
  qty: number
}

type OrderEmail = {
  orderNumber: string
  customerName: string
  email: string
  phone: string
  address: string
  city: string
  paymentMethod: string
  subtotal: number
  shipping: number
  discount: number
  total: number
  items: OrderItem[]
  accountCreated?: boolean
}

function money(value: number, currency = 'PKR') {
  return `${currency} ${Math.round(value).toLocaleString('en-PK')}`
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function shopUrl() {
  return (process.env.FRONTEND_URL || 'https://femalebazaar.com').replace(/\/$/, '')
}

function paymentLabel(method: string) {
  if (method === 'Bank Transfer') return 'Bank transfer'
  if (method === 'COD') return 'Cash on delivery'
  return method || 'Cash on delivery'
}

function itemRows(items: OrderItem[], currency: string) {
  return items
    .map((item) => {
      const meta = [item.size, item.color].filter(Boolean).join(' · ')
      const img = item.image
        ? `<img src="${escapeHtml(item.image)}" alt="" width="56" height="70" style="display:block;width:56px;height:70px;object-fit:cover;border-radius:8px;border:1px solid #f4d0df;background:#fff7fa;" />`
        : ''
      return `
        <tr>
          <td style="padding:12px 0;border-bottom:1px solid #f4d0df;vertical-align:top;">
            <table role="presentation" cellpadding="0" cellspacing="0">
              <tr>
                <td style="padding-right:12px;">${img}</td>
                <td>
                  <p style="margin:0;font-size:14px;font-weight:600;color:#1a1a1a;">${escapeHtml(item.name)}</p>
                  ${meta ? `<p style="margin:4px 0 0;font-size:12px;color:#6b7280;">${escapeHtml(meta)}</p>` : ''}
                  <p style="margin:4px 0 0;font-size:12px;color:#6b7280;">Qty ${item.qty}</p>
                </td>
              </tr>
            </table>
          </td>
          <td style="padding:12px 0;border-bottom:1px solid #f4d0df;text-align:right;vertical-align:top;font-size:14px;font-weight:600;color:#ea0066;white-space:nowrap;">
            ${money(item.price * item.qty, currency)}
          </td>
        </tr>`
    })
    .join('')
}

function orderHtml(order: OrderEmail, store: StoreSettings) {
  const site = shopUrl()
  const logo = store.logoUrl || `${site}/femalebazaar-logo.png`
  const firstName = order.customerName.split(' ')[0] || 'there'
  const currency = store.currency || 'PKR'

  return `<!DOCTYPE html>
<html>
  <body style="margin:0;padding:0;background:#fff7fa;font-family:Arial,Helvetica,sans-serif;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#fff7fa;padding:24px 12px;">
      <tr>
        <td align="center">
          <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#ffffff;border-radius:20px;overflow:hidden;border:1px solid #f4d0df;">
            <tr>
              <td style="background:linear-gradient(135deg,#ea0066,#ff4d94);padding:28px 24px;text-align:center;">
                <img src="${escapeHtml(logo)}" alt="FemaleBazaar" width="88" height="88" style="display:inline-block;width:88px;height:88px;border-radius:50%;background:#fff;border:3px solid #fff;" />
                <p style="margin:14px 0 0;font-size:11px;letter-spacing:0.18em;text-transform:uppercase;color:#ffe4ef;">FemaleBazaar</p>
                <h1 style="margin:8px 0 0;font-size:26px;line-height:1.2;color:#ffffff;">Congratulations</h1>
                <p style="margin:8px 0 0;font-size:15px;color:#ffe4ef;">Your order is confirmed</p>
              </td>
            </tr>
            <tr>
              <td style="padding:28px 24px 8px;color:#1a1a1a;">
                <p style="margin:0;font-size:16px;">Hi ${escapeHtml(firstName)},</p>
                <p style="margin:12px 0 0;font-size:14px;line-height:1.6;color:#4b5563;">
                  Thank you for shopping with FemaleBazaar. We are so happy to pack this order for you.
                  Your order is confirmed and our team will start preparing it.
                </p>
                <div style="margin:20px 0;padding:16px;border-radius:14px;background:#fff7fa;text-align:center;border:1px dashed #ea0066;">
                  <p style="margin:0;font-size:11px;letter-spacing:0.14em;text-transform:uppercase;color:#ea0066;">Order number</p>
                  <p style="margin:6px 0 0;font-size:22px;font-weight:700;color:#ea0066;">${escapeHtml(order.orderNumber)}</p>
                </div>
              </td>
            </tr>
            <tr>
              <td style="padding:0 24px 8px;">
                <p style="margin:0 0 8px;font-size:13px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#ea0066;">Your items</p>
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                  ${itemRows(order.items, currency)}
                </table>
              </td>
            </tr>
            <tr>
              <td style="padding:8px 24px 20px;">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:14px;color:#4b5563;">
                  <tr>
                    <td style="padding:6px 0;">Subtotal</td>
                    <td style="padding:6px 0;text-align:right;">${money(order.subtotal, currency)}</td>
                  </tr>
                  <tr>
                    <td style="padding:6px 0;">Shipping</td>
                    <td style="padding:6px 0;text-align:right;">${order.shipping ? money(order.shipping, currency) : 'Free'}</td>
                  </tr>
                  ${
                    order.discount
                      ? `<tr>
                    <td style="padding:6px 0;">Discount</td>
                    <td style="padding:6px 0;text-align:right;color:#ea0066;">- ${money(order.discount, currency)}</td>
                  </tr>`
                      : ''
                  }
                  <tr>
                    <td style="padding:10px 0 0;font-size:16px;font-weight:700;color:#1a1a1a;border-top:1px solid #f4d0df;">Total</td>
                    <td style="padding:10px 0 0;text-align:right;font-size:16px;font-weight:700;color:#ea0066;border-top:1px solid #f4d0df;">${money(order.total, currency)}</td>
                  </tr>
                </table>
              </td>
            </tr>
            <tr>
              <td style="padding:0 24px 24px;">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#fff7fa;border-radius:14px;">
                  <tr>
                    <td style="padding:16px;width:50%;vertical-align:top;">
                      <p style="margin:0;font-size:11px;letter-spacing:0.12em;text-transform:uppercase;color:#ea0066;">Deliver to</p>
                      <p style="margin:8px 0 0;font-size:14px;font-weight:600;color:#1a1a1a;">${escapeHtml(order.customerName)}</p>
                      <p style="margin:4px 0 0;font-size:13px;line-height:1.5;color:#4b5563;">${escapeHtml(order.address)}<br/>${escapeHtml(order.city)}<br/>${escapeHtml(order.phone)}</p>
                    </td>
                    <td style="padding:16px;width:50%;vertical-align:top;">
                      <p style="margin:0;font-size:11px;letter-spacing:0.12em;text-transform:uppercase;color:#ea0066;">Payment</p>
                      <p style="margin:8px 0 0;font-size:14px;font-weight:600;color:#1a1a1a;">${escapeHtml(paymentLabel(order.paymentMethod))}</p>
                      <p style="margin:4px 0 0;font-size:13px;color:#4b5563;">${
                        order.paymentMethod === 'COD'
                          ? 'Pay when your parcel arrives.'
                          : 'We received your transfer details and will verify them shortly.'
                      }</p>
                    </td>
                  </tr>
                </table>
                ${
                  order.accountCreated
                    ? `<p style="margin:16px 0 0;font-size:13px;color:#4b5563;">We also created your FemaleBazaar account. Login with this email. Your password is the last 6 digits of your mobile number.</p>`
                    : ''
                }
                <p style="margin:22px 0 0;text-align:center;">
                  <a href="${site}/collections" style="display:inline-block;background:#ea0066;color:#ffffff;text-decoration:none;padding:12px 22px;border-radius:999px;font-size:12px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;">Continue shopping</a>
                </p>
              </td>
            </tr>
            <tr>
              <td style="padding:18px 24px 24px;text-align:center;background:#1a1a1a;color:#f9a8c9;">
                <p style="margin:0;font-size:14px;font-weight:700;color:#ffffff;">FemaleBazaar</p>
                <p style="margin:6px 0 0;font-size:12px;">${escapeHtml(store.tagline || 'One shop for every you')}</p>
                <p style="margin:10px 0 0;font-size:11px;color:#9ca3af;">
                  ${escapeHtml(store.email)} · ${escapeHtml(store.phone)}<br/>
                  Pakistan · Discreet packaging · Easy returns
                </p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`
}

export async function sendOrderConfirmationEmail(order: OrderEmail, store: StoreSettings) {
  if (!order.email) return false
  return sendEmail({
    to: order.email,
    subject: `Congratulations ${order.customerName.split(' ')[0] || ''} — your order ${order.orderNumber} is confirmed`,
    html: orderHtml(order, store),
    replyTo: store.email || undefined,
  })
}

function adminNotifyEmail() {
  return (
    process.env.ORDER_NOTIFY_EMAIL?.trim() || 'hussnainrajpoot5415@gmail.com'
  )
}

function adminOrderHtml(order: OrderEmail, store: StoreSettings) {
  const currency = store.currency || 'PKR'
  return `<!DOCTYPE html>
<html>
  <body style="margin:0;padding:0;background:#fff7fa;font-family:Arial,Helvetica,sans-serif;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#fff7fa;padding:24px 12px;">
      <tr>
        <td align="center">
          <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#ffffff;border-radius:20px;overflow:hidden;border:1px solid #f4d0df;">
            <tr>
              <td style="background:#1a1a1a;padding:24px;text-align:center;">
                <p style="margin:0;font-size:11px;letter-spacing:0.18em;text-transform:uppercase;color:#f9a8c9;">FemaleBazaar Admin</p>
                <h1 style="margin:8px 0 0;font-size:24px;color:#ffffff;">New order received</h1>
                <p style="margin:8px 0 0;font-size:15px;color:#f9a8c9;">${escapeHtml(order.customerName)} placed an order</p>
              </td>
            </tr>
            <tr>
              <td style="padding:24px;">
                <div style="padding:16px;border-radius:14px;background:#fff7fa;text-align:center;border:1px dashed #ea0066;">
                  <p style="margin:0;font-size:11px;letter-spacing:0.14em;text-transform:uppercase;color:#ea0066;">Order number</p>
                  <p style="margin:6px 0 0;font-size:22px;font-weight:700;color:#ea0066;">${escapeHtml(order.orderNumber)}</p>
                </div>
                <p style="margin:20px 0 8px;font-size:13px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#ea0066;">Customer</p>
                <p style="margin:0;font-size:15px;font-weight:600;color:#1a1a1a;">${escapeHtml(order.customerName)}</p>
                <p style="margin:6px 0 0;font-size:14px;line-height:1.6;color:#4b5563;">
                  ${escapeHtml(order.phone)}<br/>
                  ${escapeHtml(order.email)}<br/>
                  ${escapeHtml(order.address)}<br/>
                  ${escapeHtml(order.city)}
                </p>
                <p style="margin:16px 0 8px;font-size:13px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#ea0066;">Items</p>
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                  ${itemRows(order.items, currency)}
                </table>
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:12px;font-size:14px;color:#4b5563;">
                  <tr>
                    <td style="padding:6px 0;">Payment</td>
                    <td style="padding:6px 0;text-align:right;">${escapeHtml(paymentLabel(order.paymentMethod))}</td>
                  </tr>
                  <tr>
                    <td style="padding:6px 0;">Shipping</td>
                    <td style="padding:6px 0;text-align:right;">${order.shipping ? money(order.shipping, currency) : 'Free'}</td>
                  </tr>
                  <tr>
                    <td style="padding:10px 0 0;font-size:16px;font-weight:700;color:#1a1a1a;border-top:1px solid #f4d0df;">Total</td>
                    <td style="padding:10px 0 0;text-align:right;font-size:16px;font-weight:700;color:#ea0066;border-top:1px solid #f4d0df;">${money(order.total, currency)}</td>
                  </tr>
                </table>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`
}

export async function sendAdminOrderEmail(order: OrderEmail, store: StoreSettings) {
  const to = adminNotifyEmail()
  if (!to) return false
  return sendEmail({
    to,
    subject: `New order ${order.orderNumber} from ${order.customerName}`,
    html: adminOrderHtml(order, store),
    replyTo: order.email || store.email || undefined,
  })
}
