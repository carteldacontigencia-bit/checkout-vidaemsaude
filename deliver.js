/**
 * Entrega automática — chamada pelo webhook da Stripe quando o pagamento é confirmado.
 *
 * O que faz:
 *   1. Descobre que PDFs o cliente comprou (produto principal + bónus + order bumps)
 *   2. Gera links de download assinados (não partilháveis, expiram em 30 dias)
 *   3. Envia email bonito com os links, via Resend
 *
 * Variáveis de ambiente necessárias:
 *   RESEND_API_KEY   — chave da Resend
 *   MAIL_FROM        — "Nome <email@teudominio.com>"
 *   PUBLIC_BASE_URL  — URL base para montar os links (ex: https://checkout.onrender.com)
 *   DOWNLOAD_SECRET  — segredo para assinar tokens (qualquer string longa; se não definido, usa-se STRIPE_SECRET_KEY)
 */

const crypto = require("crypto");
const { Resend } = require("resend");
const { getDeliverables, config } = require("./config");

const BASE_URL = process.env.PUBLIC_BASE_URL || "http://localhost:3000";
const SECRET = process.env.DOWNLOAD_SECRET || process.env.STRIPE_SECRET_KEY || "change-me";
const resend = process.env.RESEND_API_KEY ? new Resend(process.env.RESEND_API_KEY) : null;

/** Gera um token assinado que autoriza o download de UM ficheiro até expirar. */
function signDownloadToken(file, email, ttlDays = 30) {
  const exp = Math.floor(Date.now() / 1000) + ttlDays * 86400;
  const payload = `${file}|${email}|${exp}`;
  const sig = crypto.createHmac("sha256", SECRET).update(payload).digest("hex").slice(0, 32);
  return Buffer.from(`${payload}|${sig}`).toString("base64url");
}

/** Verifica um token. Devolve { file, email } se válido, null se inválido/expirado. */
function verifyDownloadToken(token) {
  try {
    const raw = Buffer.from(token, "base64url").toString();
    const [file, email, expStr, sig] = raw.split("|");
    if (!file || !email || !expStr || !sig) return null;
    if (Date.now() / 1000 > Number(expStr)) return null;
    const payload = `${file}|${email}|${expStr}`;
    const expected = crypto.createHmac("sha256", SECRET).update(payload).digest("hex").slice(0, 32);
    if (sig !== expected) return null;
    return { file, email };
  } catch { return null; }
}

/** Envia o email de entrega com links de download. */
async function sendDeliveryEmail({ email, name, market = "pt", bumps = [] }) {
  if (!resend) {
    console.warn("⚠️  RESEND_API_KEY não definida — email não enviado. Produto entregue na página /estado.");
    return { skipped: true };
  }
  const m = config[market] || config.pt;
  const files = getDeliverables(market, bumps);
  const links = files.map(({ file, label }) => ({
    label,
    url: `${BASE_URL}/download/${signDownloadToken(file, email)}`,
  }));

  const first = (name || "").split(" ")[0] || "";
  const html = `
    <div style="font-family:Inter,Arial,sans-serif;max-width:600px;margin:0 auto;padding:20px;color:#23291f">
      <h1 style="font-size:24px;color:#1f7355;margin:0 0 16px">Obrigado pela tua compra${first ? `, ${first}` : ""}! 🎉</h1>
      <p style="font-size:16px;line-height:1.5">O teu pedido foi confirmado. Já podes descarregar os teus materiais:</p>

      <div style="background:#f4f0e6;border-radius:12px;padding:20px;margin:20px 0">
        <h2 style="font-size:17px;margin:0 0 14px;color:#1f7355">📥 Os teus ficheiros</h2>
        ${links.map(l => `
          <div style="margin:10px 0">
            <a href="${l.url}" style="display:inline-block;background:#1f7355;color:#fff;text-decoration:none;padding:10px 18px;border-radius:8px;font-weight:700;font-size:14px">
              ⬇ ${l.label}
            </a>
          </div>
        `).join("")}
      </div>

      <p style="font-size:14px;color:#6f7568;line-height:1.5">
        Os links são pessoais e válidos por <strong>30 dias</strong>. Podes voltar a este email a qualquer momento para descarregar de novo.<br><br>
        Se tiveres dúvidas, responde a este email que ajudamos.
      </p>

      <p style="font-size:13px;color:#aaa;margin-top:30px;border-top:1px solid #eee;padding-top:16px">
        Confirmação do pedido · ${m.product.name}
      </p>
    </div>
  `;

  const text = `Obrigado pela tua compra!\n\nOs teus ficheiros:\n\n${links.map(l => `• ${l.label}\n  ${l.url}`).join("\n\n")}\n\nOs links são válidos por 30 dias.`;

  try {
    const result = await resend.emails.send({
      from: process.env.MAIL_FROM || "Encomendas <onboarding@resend.dev>",
      to: email,
      subject: `✅ As tuas receitas estão prontas (${files.length} ficheiros)`,
      html,
      text,
    });
    console.log("📧 Email enviado para", email, "id=", result.data?.id);
    return { sent: true, id: result.data?.id, files: links };
  } catch (err) {
    console.error("Erro ao enviar email:", err.message);
    return { error: err.message };
  }
}

module.exports = { signDownloadToken, verifyDownloadToken, sendDeliveryEmail };
