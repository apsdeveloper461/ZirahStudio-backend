import { sendEmail } from './mail.js'
import type { StoreSettings } from './store-settings.js'
import type { ContactMessage } from './contact-messages.js'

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

function wrap(store: StoreSettings, title: string, inner: string) {
  const site = shopUrl()
  const logo = store.logoUrl || `${site}/femalebazaar-logo.png`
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
                <h1 style="margin:8px 0 0;font-size:24px;line-height:1.2;color:#ffffff;">${escapeHtml(title)}</h1>
              </td>
            </tr>
            <tr>
              <td style="padding:28px 24px;color:#1a1a1a;">${inner}</td>
            </tr>
            <tr>
              <td style="padding:18px 24px 24px;text-align:center;background:#1a1a1a;color:#f9a8c9;">
                <p style="margin:0;font-size:14px;font-weight:700;color:#ffffff;">FemaleBazaar</p>
                <p style="margin:6px 0 0;font-size:12px;">${escapeHtml(store.tagline || 'One shop for every you')}</p>
                <p style="margin:10px 0 0;font-size:11px;color:#9ca3af;">Pakistan · We reply within 24 hours</p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`
}

export async function sendContactReceivedEmail(item: ContactMessage, store: StoreSettings) {
  const first = item.name.split(' ')[0] || 'there'
  const html = wrap(
    store,
    'We got your message',
    `<p style="margin:0;font-size:16px;">Hi ${escapeHtml(first)},</p>
     <p style="margin:12px 0 0;font-size:14px;line-height:1.6;color:#4b5563;">
       Thank you for contacting FemaleBazaar. Our admin team will reply to you
       <strong style="color:#ea0066;">within 24 hours</strong>.
     </p>
     <div style="margin:20px 0;padding:16px;border-radius:14px;background:#fff7fa;border:1px dashed #ea0066;">
       <p style="margin:0;font-size:11px;letter-spacing:0.14em;text-transform:uppercase;color:#ea0066;">Your subject</p>
       <p style="margin:6px 0 0;font-size:16px;font-weight:700;color:#1a1a1a;">${escapeHtml(item.subjectLabel)}</p>
       <p style="margin:12px 0 0;font-size:14px;line-height:1.6;color:#4b5563;white-space:pre-wrap;">${escapeHtml(item.message)}</p>
     </div>
     <p style="margin:0;font-size:13px;color:#6b7280;">Please keep this email. We will write back from noreply@femalebazaar.com.</p>`,
  )
  return sendEmail({
    to: item.email,
    subject: 'We received your message — FemaleBazaar will reply within 24 hours',
    html,
  })
}

export async function sendContactReplyEmail(
  item: ContactMessage,
  reply: string,
  store: StoreSettings,
) {
  const first = item.name.split(' ')[0] || 'there'
  const html = wrap(
    store,
    'Reply from FemaleBazaar',
    `<p style="margin:0;font-size:16px;">Hi ${escapeHtml(first)},</p>
     <p style="margin:12px 0 0;font-size:14px;line-height:1.6;color:#4b5563;">
       Our team has replied to your message.
     </p>
     <div style="margin:20px 0;padding:16px;border-radius:14px;background:#fff7fa;border:1px solid #f4d0df;">
       <p style="margin:0;font-size:11px;letter-spacing:0.14em;text-transform:uppercase;color:#ea0066;">Admin reply</p>
       <p style="margin:10px 0 0;font-size:14px;line-height:1.7;color:#1a1a1a;white-space:pre-wrap;">${escapeHtml(reply)}</p>
     </div>
     <p style="margin:0 0 8px;font-size:11px;letter-spacing:0.12em;text-transform:uppercase;color:#9ca3af;">Your original message</p>
     <p style="margin:0;font-size:13px;line-height:1.6;color:#6b7280;white-space:pre-wrap;">${escapeHtml(item.message)}</p>`,
  )
  return sendEmail({
    to: item.email,
    subject: `Re: ${item.subjectLabel} — FemaleBazaar`,
    html,
  })
}
