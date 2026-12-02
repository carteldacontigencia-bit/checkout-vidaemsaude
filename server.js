/**
 * Checkout — servidor Express + Stripe.
 *
 * Endpoints:
 *   GET  /                           → index.html (página de checkout)
 *   GET  /estado                     → página de estado do pagamento
 *   GET  /api/config?market=pt       → configuração pública do mercado
 *   POST /create-payment-intent      → cria PaymentIntent na Stripe
 *   POST /webhook                    → recebe eventos da Stripe (payment_intent.succeeded, etc.)
 *   POST /api/track, /api/presence   → analytics (no-op aqui; implementa se precisares)
 *   GET  /pixel.js, /sales-pixel.js  → tracking pixels (podes substituir pelos teus IDs)
 *
 * Variáveis de ambiente (ver .env.example):
 *   STRIPE_PUBLISHABLE_KEY, STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET,
 *   PUBLIC_BASE_URL, PORT, DEFAULT_MARKET
 */

require("dotenv").config();
const express = require("express");
const path = require("path");
const Stripe = require("stripe");

const {
  getPublicConfig,
  priceBundle,
  applyMbwayDiscount,
  config,
  getDeliverables,
} = require("./config");
const { verifyDownloadToken, signDownloadToken, sendDeliveryEmail } = require("./deliver");

const app = express();
const PORT = process.env.PORT || 3000;
const BASE_URL = process.env.PUBLIC_BASE_URL || `http://localhost:${PORT}`;
const DEFAULT_MARKET = process.env.DEFAULT_MARKET || "pt";

if (!process.env.STRIPE_SECRET_KEY) {
  console.warn("⚠️  STRIPE_SECRET_KEY não definida — pagamentos vão falhar. Copia .env.example para .env e preenche.");
}

const stripe = Stripe(process.env.STRIPE_SECRET_KEY || "sk_test_placeholder", {
  apiVersion: "2024-06-20",
});

// IMPORTANTE: o webhook precisa do body RAW para validar a assinatura.
// Registar antes do express.json().
app.post(
  "/webhook",
  express.raw({ type: "application/json" }),
  async (req, res) => {
    const sig = req.headers["stripe-signature"];
    const whSecret = process.env.STRIPE_WEBHOOK_SECRET;
    if (!whSecret) return res.status(400).send("webhook secret não definido");

    let event;
    try {
      event = stripe.webhooks.constructEvent(req.body, sig, whSecret);
    } catch (err) {
      console.error("Webhook signature invalid:", err.message);
      return res.status(400).send(`Webhook Error: ${err.message}`);
    }

    // Eventos relevantes para libertar o produto ao cliente
    switch (event.type) {
      case "payment_intent.succeeded": {
        const pi = event.data.object;
        const amount = (pi.amount / 100).toFixed(2);
        console.log("✅ Pagamento concluído:", pi.id, "€", amount);
        // Entrega automática: envia email com links de download
        const email = pi.receipt_email || pi.metadata?.customer_email;
        const name  = pi.metadata?.customer_name || "";
        const market = pi.metadata?.market || DEFAULT_MARKET;
        const bumps = (pi.metadata?.bumps || "").split(",").filter(Boolean);
        if (email) {
          try {
            await sendDeliveryEmail({ email, name, market, bumps });
          } catch (err) {
            console.error("Falha na entrega automática:", err.message);
          }
        } else {
          console.warn("⚠️  Sem email — não foi possível entregar automaticamente");
        }
        break;
      }
      case "payment_intent.payment_failed":
        console.log("❌ Pagamento falhou:", event.data.object.id);
        break;
      case "charge.succeeded":
      case "charge.refunded":
        break;
      default:
        // console.log("evento não tratado:", event.type);
    }
    res.json({ received: true });
  }
);

// JSON middleware para as rotas restantes
app.use(express.json({ limit: "64kb" }));

// -------- Config pública --------
app.get("/api/config", (req, res) => {
  const market = (req.query.market || DEFAULT_MARKET).toString();
  const cfg = getPublicConfig(market);
  res.json(cfg);
});

// -------- Payment Intent --------
app.post("/create-payment-intent", async (req, res) => {
  try {
    const {
      bumps = [],
      name = "",
      email = "",
      phone = "",
      paymentMethod = "card",
      direct = false,
      market = DEFAULT_MARKET,
      utmSource = "",
      utmContent = "",
      fbc = "",
      fbp = "",
    } = req.body || {};

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: "Email inválido." });
    }

    const m = config[market] || config.pt;
    const { amount: subtotal, currency, country, items } = priceBundle(market, bumps);
    const amount = applyMbwayDiscount(market, subtotal, paymentMethod);

    // Métodos permitidos
    const paymentMethodTypes = direct && paymentMethod === "mb_way"
      ? ["mb_way"]
      : (paymentMethod === "multibanco" ? ["multibanco"] : (m.offer.paymentMethods || ["card"]).filter(t => t !== "multibanco"));

    const pi = await stripe.paymentIntents.create({
      amount,
      currency,
      payment_method_types: paymentMethodTypes,
      receipt_email: email,
      metadata: {
        market,
        product_id: m.product.id,
        product_name: m.product.name,
        bumps: items.slice(1).map(i => i.id).join(","),
        customer_name: name.slice(0, 120),
        customer_email: email.slice(0, 120),
        customer_phone: phone.slice(0, 32),
        utm_source: (utmSource || "").slice(0, 60),
        utm_content: (utmContent || "").slice(0, 60),
        fbc: fbc.slice(0, 200),
        fbp: fbp.slice(0, 200),
      },
      ...(m.saveCard ? { setup_future_usage: "off_session" } : {}),
    });

    res.json({ clientSecret: pi.client_secret, amount });
  } catch (err) {
    console.error("create-payment-intent error:", err);
    res.status(500).json({ error: err.message || "Erro ao iniciar o pagamento." });
  }
});

// -------- Tracking (no-op; substitui se quiseres gravar) --------
app.post("/api/track", (req, res) => res.sendStatus(204));
app.post("/api/presence", (req, res) => res.sendStatus(204));

// -------- Pixels (serve ficheiros de /public) --------
app.get("/pixel.js", (req, res) => {
  res.setHeader("Content-Type", "application/javascript");
  res.sendFile(path.join(__dirname, "public", "pixel.js"));
});
app.get("/sales-pixel.js", (req, res) => {
  res.setHeader("Content-Type", "application/javascript");
  res.sendFile(path.join(__dirname, "public", "sales-pixel.js"));
});

// -------- Página de estado (após pagamento) --------
app.get("/estado", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "estado.html"));
});

// -------- API: devolve lista de downloads para um PaymentIntent confirmado --------
// Usada pela página de obrigado para mostrar os botões.
app.get("/api/order-items", async (req, res) => {
  try {
    const piId = req.query.payment_intent;
    if (!piId) return res.status(400).json({ error: "payment_intent em falta" });
    const pi = await stripe.paymentIntents.retrieve(piId);
    if (!pi) return res.status(404).json({ error: "Pagamento não encontrado" });
    if (pi.status !== "succeeded" && pi.status !== "processing") {
      return res.json({ status: pi.status, items: [] });
    }
    const market = pi.metadata?.market || DEFAULT_MARKET;
    const email  = pi.receipt_email || pi.metadata?.customer_email || "cliente";
    const bumps  = (pi.metadata?.bumps || "").split(",").filter(Boolean);
    const files  = getDeliverables(market, bumps);
    const items  = files.map(({ file, label }) => ({
      label,
      url: `/download/${signDownloadToken(file, email)}`,
    }));
    res.json({
      status: pi.status,
      email,
      name: pi.metadata?.customer_name || "",
      amount: pi.amount,
      currency: pi.currency,
      items,
    });
  } catch (err) {
    console.error("order-items error:", err.message);
    res.status(500).json({ error: err.message });
  }
});

// -------- Download assinado --------
// Devolve o PDF se o token for válido; caso contrário, 403.
app.get("/download/:token", (req, res) => {
  const info = verifyDownloadToken(req.params.token);
  if (!info) return res.status(403).send("Link expirado ou inválido. Contacta o suporte.");
  // Verificação extra: o ficheiro tem de existir em /downloads
  const filePath = path.join(__dirname, "public", "downloads", info.file);
  if (!filePath.startsWith(path.join(__dirname, "public", "downloads"))) {
    return res.status(400).send("Pedido inválido");
  }
  res.download(filePath, info.file, (err) => {
    if (err) {
      console.error("Erro no download:", err.message);
      if (!res.headersSent) res.status(404).send("Ficheiro não encontrado.");
    }
  });
});

// -------- Ficheiros estáticos --------
// IMPORTANTE: /downloads/ NÃO fica público — tem de passar pela rota assinada acima.
app.use(express.static(path.join(__dirname, "public"), {
  index: false,
  setHeaders(res, filePath) {
    if (filePath.includes("/downloads/")) {
      // Bloqueia acesso direto a /downloads/*.pdf — só via token
      res.status(403);
    }
  }
}));
// Bloqueio explícito a /downloads/ sem token
app.use("/downloads", (req, res) => res.status(403).send("Acesso directo bloqueado. Usa o link do email."));

// -------- Página principal (checkout) --------
// Responde na raiz E em /checkout (as landings apontam para /checkout?p=...)
app.get(["/", "/checkout"], (req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

app.listen(PORT, () => {
  console.log(`🛒 Checkout a correr em ${BASE_URL}`);
  console.log(`   Config:     ${BASE_URL}/api/config?market=pt`);
  console.log(`   Webhook:    ${BASE_URL}/webhook  (adiciona em stripe.com/webhooks)`);
});
