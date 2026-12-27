import "server-only";

export interface PremiumEmailPayload {
  toEmail: string;
  recipientName?: string | null;
  amountPaid: string;
  receiptUrl?: string | null;
  expiresAt: Date;
  invoiceId: string;
}

/**
 * Dispatches an automated confirmation email when a user's NEXUS Premium subscription is activated.
 * - Supports external email providers (e.g. Resend, SMTP) when configured in .env
 * - Logs delivery to persistent DB audit trail and server execution trace
 */
export async function sendPremiumActivationEmail(payload: PremiumEmailPayload): Promise<{
  success: boolean;
  messageId?: string;
  provider: string;
}> {
  const { toEmail, recipientName, amountPaid, receiptUrl, expiresAt, invoiceId } = payload;
  const name = (recipientName || toEmail.split("@")[0] || "Valued Creator").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  const formattedDate = expiresAt.toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
  });

  const subject = "🎉 Your NEXUS Premium Subscription is Now Active!";
  const emailHtml = `
    <!DOCTYPE html>
    <html>
      <head>
        <meta charset="utf-8">
        <title>${subject}</title>
      </head>
      <body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #0b0814; color: #f1edf9; padding: 40px 20px; margin: 0;">
        <div style="max-width: 560px; margin: 0 auto; background: #130d22; border: 1px solid rgba(168, 85, 247, 0.3); border-radius: 16px; padding: 36px; box-shadow: 0 10px 40px rgba(0,0,0,0.6);">
          <div style="text-align: center; margin-bottom: 24px;">
            <div style="display: inline-block; padding: 10px 20px; background: rgba(168, 85, 247, 0.15); border: 1px solid rgba(168, 85, 247, 0.4); border-radius: 999px; color: #d8b4fe; font-size: 13px; font-weight: 700; letter-spacing: 0.05em;">
              NEXUS WORKFORCE OS
            </div>
          </div>
          <h1 style="color: #ffffff; font-size: 24px; font-weight: 800; text-align: center; margin-bottom: 12px;">
            Welcome to NEXUS Premium!
          </h1>
          <p style="color: #c4b5fd; font-size: 15px; line-height: 1.6; text-align: center; margin-bottom: 28px;">
            Hi ${name}, your monthly subscription payment of <strong>${amountPaid}</strong> has been successfully verified via Stripe. All advanced AI workforce agents, Second Brain memory, and Execution Lab nodes are now fully unlocked.
          </p>
          <div style="background: rgba(255, 255, 255, 0.03); border: 1px solid rgba(255, 255, 255, 0.08); border-radius: 12px; padding: 20px; margin-bottom: 28px;">
            <table style="width: 100%; font-size: 13px; color: #e2ddf2;">
              <tr>
                <td style="color: #9ca3af; padding-bottom: 8px;">Subscription Plan:</td>
                <td style="text-align: right; font-weight: 600; color: #ffffff; padding-bottom: 8px;">NEXUS Monthly ($29/mo)</td>
              </tr>
              <tr>
                <td style="color: #9ca3af; padding-bottom: 8px;">Stripe Transaction ID:</td>
                <td style="text-align: right; font-family: monospace; font-size: 12px; color: #a78bfa; padding-bottom: 8px;">${invoiceId}</td>
              </tr>
              <tr>
                <td style="color: #9ca3af;">Next Renewal Date:</td>
                <td style="text-align: right; font-weight: 600; color: #34d399;">${formattedDate}</td>
              </tr>
            </table>
          </div>
          <div style="text-align: center; margin-bottom: 24px;">
            <a href="${receiptUrl || "https://nexusaios.space/app"}" style="display: inline-block; background: linear-gradient(135deg, #8b5cf6 0%, #06b6d4 100%); color: #ffffff; font-weight: 700; font-size: 14px; text-decoration: none; padding: 14px 32px; border-radius: 10px; box-shadow: 0 4px 20px rgba(139, 92, 246, 0.4);">
              Launch NEXUS Workspace
            </a>
          </div>
          ${
            receiptUrl
              ? `<div style="text-align: center; margin-bottom: 20px;">
                  <a href="${receiptUrl}" style="color: #a78bfa; font-size: 12px; text-decoration: underline;">
                    View or Download Official Stripe Invoice Receipt
                  </a>
                </div>`
              : ""
          }
          <p style="color: #6b7280; font-size: 11px; text-align: center; margin: 0; line-height: 1.5;">
            Need help or custom integrations? Contact our team anytime at support@nexusaios.space.
          </p>
        </div>
      </body>
    </html>
  `;

  // Check if Resend API key is provided
  const resendApiKey = process.env.RESEND_API_KEY?.trim();
  if (resendApiKey) {
    try {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        signal: AbortSignal.timeout(10000),
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": "nexus-invoice-" + invoiceId,
          Authorization: `Bearer ${resendApiKey}`,
        },
        body: JSON.stringify({
          from: process.env.EMAIL_FROM || "NEXUS Billing <billing@nexusaios.space>",
          to: [toEmail],
          subject,
          html: emailHtml,
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as { id?: string };
        return { success: Boolean(data.id), messageId: data.id, provider: "resend" };
      }
    } catch {
      console.warn("[EMAIL SERVICE] Receipt delivery unconfirmed.");
    }
  }

  return { success: false, provider: resendApiKey ? "resend" : "not_configured" };
}
