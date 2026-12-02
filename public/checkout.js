/* =========================================================================
   Checkout — logica do cliente
   Fluxo "deferred": o Payment Element e montado com o valor atual; o
   PaymentIntent so e criado no servidor quando o cliente carrega em "Pagar".
   Alterar orderbumps apenas chama elements.update({ amount }).
   ========================================================================= */

const state = {
  config: null,
  selectedBumps: new Set(),
  selectedPaymentType: null,
  stripe: null,
  elements: null,
  paymentElement: null,
  submitting: false,
};

// ---- Formatacao de moeda ----------------------------------------------------
let fmt;
const euros = (cents) => fmt.format(cents / 100);

// Mercado desta página (do <body data-market>). Determina config, língua,
// métodos e o caminho da página de estado.
const MARKET = (document.body && document.body.dataset.market) || "pt";
const ESTADO_BASE = MARKET === "pt" ? "/estado" : "/" + MARKET + "/estado";
let TX = window.__I18N__ || {}; // textos (i18n) do mercado, preenchidos no init()

// ---- Arranque ---------------------------------------------------------------
init().catch((err) => {
  console.error(err);
  showMessage(TX.loadError || "Não foi possível carregar o checkout. Recarrega a página.", "error");
});

function blockPageDevice() {
  document.body.innerHTML =
    '<div style="max-width:440px;margin:80px auto;padding:0 22px;text-align:center;font-family:system-ui,-apple-system,sans-serif;color:#23291f">' +
    '<h1 style="font-size:20px;margin:0 0 8px">Serviço temporariamente indisponível</h1>' +
    '<p style="color:#6f7568;font-size:14px;line-height:1.5">Não foi possível abrir esta página. Tenta novamente mais tarde.</p></div>';
}

async function init() {
  // Envia a impressão digital: se este dispositivo estiver bloqueado, a config
  // devolve { blocked:true } e a página não abre (bloqueio cirúrgico).
  const res = await fetch("/api/config?market=" + encodeURIComponent(MARKET), {
    headers: { "X-FP": deviceFingerprint() }, // no header, não no URL (fora dos logs)
  });
  if (!res.ok) throw new Error("Falha ao obter configuração.");
  state.config = await res.json();
  if (state.config.blocked) { blockPageDevice(); return; }
  TX = state.config.i18n || {};

  fmt = new Intl.NumberFormat(state.config.lang || "pt-PT", {
    style: "currency",
    currency: (state.config.currency || "eur").toUpperCase(),
  });

  // Método pré-selecionado = o primeiro da lista, para o desconto (se houver)
  // aparecer logo no resumo.
  state.selectedPaymentType = state.config.offer?.paymentMethods?.[0] || null;

  // Realce MB WAY só faz sentido em mercados com esse método (escondido no IT).
  const hasMbway = (state.config.offer?.paymentMethods || []).includes("mb_way");
  const highlight = document.getElementById("mbway-highlight");
  if (highlight && !hasMbway) highlight.hidden = true;

  renderPhoneCodes();
  if (TX.phoneCountryLabel) document.getElementById("phone-cc")?.setAttribute("aria-label", TX.phoneCountryLabel);
  renderProduct();
  renderOffer();
  renderBumps();
  // engine-repair: order bumps DEPOIS da seleção de pagamento (pedido do dono).
  // Seguro porque marcar um bump só chama elements.update({ amount }); o montante
  // real é recalculado no servidor ao criar o PaymentIntent no pagamento.
  if (MARKET === "engine-repair") {
    const paySection = document.getElementById("payment-element")?.closest("section.card");
    const bumpsCard = document.getElementById("bumps-card");
    if (paySection && bumpsCard) paySection.after(bumpsCard);
  }
  renderTestimonials();
  renderSummary();
  startCountdown();
  await setupStripe();
  bindForm();

  // Meta Pixel: início do checkout.
  fbEvent("InitiateCheckout");
  // Dashboard: regista a visita (para calcular a conversão).
  track("view");
  // Dashboard: presença "ao vivo" (quantas pessoas estão no checkout agora).
  startPresence();
}

// Impressão digital leve do dispositivo/browser (não é único global, mas ajuda
// a distinguir se é o MESMO dispositivo a voltar, mesmo que limpe cookies).
function deviceFingerprint() {
  // Cache na própria função (não numa var de módulo) — evita TDZ, porque o
  // init() é chamado no topo do ficheiro, antes desta definição.
  if (deviceFingerprint._c !== undefined) return deviceFingerprint._c;
  let out = "";
  try {
    const n = navigator, s = screen;
    // Ecrã invariante à rotação (maior×menor) para não mudar ao virar o telemóvel.
    const dim = Math.max(s.width || 0, s.height || 0) + "x" + Math.min(s.width || 0, s.height || 0);
    // Assinatura de canvas: acrescenta entropia de GPU/fontes → menos coincidências
    // entre aparelhos "iguais". Se o browser bloquear, fica vazia (só atributos).
    let canvas = "";
    try {
      const c = document.createElement("canvas");
      const ctx = c.getContext("2d");
      ctx.textBaseline = "top";
      ctx.font = "14px Arial";
      ctx.fillStyle = "#f60"; ctx.fillRect(0, 0, 90, 20);
      ctx.fillStyle = "#069"; ctx.fillText("fp-Çãó-9x", 2, 2);
      canvas = c.toDataURL();
    } catch {}
    const parts = [
      n.userAgent, n.language, (n.languages || []).join(","), n.platform || "",
      dim + "x" + (s.colorDepth || ""),
      n.hardwareConcurrency || "", n.deviceMemory || "", n.maxTouchPoints || 0,
      (Intl.DateTimeFormat().resolvedOptions().timeZone || ""), canvas,
    ].join("|");
    let h = 5381;
    for (let i = 0; i < parts.length; i++) h = ((h << 5) + h + parts.charCodeAt(i)) | 0;
    out = "fp_" + (h >>> 0).toString(36);
  } catch { out = ""; }
  deviceFingerprint._c = out;
  return out;
}

// Presença "ao vivo" para o dashboard: enquanto a página está aberta, avisa o
// servidor a cada ~15s de que este visitante continua no checkout.
function startPresence() {
  // Marca a última interação REAL (rato/scroll/teclado/toque). O dashboard usa
  // isto para distinguir quem está mesmo a interagir de uma aba aberta e parada:
  // sem interação há +20min, a sessão sai do "ao vivo" (mas continua registada).
  let lastActivity = Date.now();
  const touch = () => { lastActivity = Date.now(); };
  for (const ev of ["pointerdown", "pointermove", "keydown", "scroll", "touchstart", "click"]) {
    window.addEventListener(ev, touch, { passive: true });
  }
  const ping = () => {
    try {
      fetch("/api/presence", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sid: visitorId(),
          market: MARKET,
          fp: deviceFingerprint(),
          idleMs: Date.now() - lastActivity, // há quanto tempo sem interação
        }),
        keepalive: true,
      });
    } catch {}
  };
  ping();
  setInterval(ping, 15000);
}

// ---- Tracking do funil (dashboard) -----------------------------------------
// Id anónimo do visitante, persistente, para contar visitas únicas.
// Se vier ?v=<id> no URL (passado pela página de vendas), adotamo-lo para
// ligar a mesma pessoa: visita na página de vendas → checkout → compra.
function visitorId() {
  const KEY = "visitor_id_v1";
  try {
    const fromUrl = new URLSearchParams(location.search).get("v");
    if (fromUrl) {
      localStorage.setItem(KEY, fromUrl.slice(0, 64));
      return fromUrl.slice(0, 64);
    }
  } catch {}
  let id = localStorage.getItem(KEY);
  if (!id) {
    id = "v_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    localStorage.setItem(KEY, id);
  }
  return id;
}

// Fonte de tráfego (utm_source), para atribuir vendas à origem no dashboard.
// Se vier ?utm_source= no URL (anúncio, ou reencaminhado pela página de vendas),
// guardamo-lo; caso contrário reutilizamos o último guardado.
function utmSource() {
  const KEY = "utm_source_v1";
  try {
    const fromUrl = new URLSearchParams(location.search).get("utm_source");
    if (fromUrl) {
      const v = fromUrl.slice(0, 60);
      localStorage.setItem(KEY, v);
      return v;
    }
  } catch {}
  return localStorage.getItem(KEY) || "";
}

// Código do clique (utm_content), para atribuição fina (ex.: qual comentário/
// anúncio específico converteu). Mesma lógica do utm_source.
function utmContent() {
  const KEY = "utm_content_v1";
  try {
    const fromUrl = new URLSearchParams(location.search).get("utm_content");
    if (fromUrl) {
      const v = fromUrl.slice(0, 60);
      localStorage.setItem(KEY, v);
      return v;
    }
  } catch {}
  return localStorage.getItem(KEY) || "";
}

// Lê um cookie do pixel do Facebook (_fbc = clique do anúncio, _fbp = browser).
// Usados pela Meta Conversions API (servidor) para casar a venda com o anúncio.
function fbCookie(name) {
  try {
    const m = document.cookie.match(new RegExp("(?:^|; )" + name + "=([^;]*)"));
    return m ? decodeURIComponent(m[1]) : "";
  } catch {
    return "";
  }
}

function track(t, extra = {}) {
  try {
    const body = JSON.stringify({ t, sid: visitorId(), market: MARKET, fp: deviceFingerprint(), ...extra });
    if (navigator.sendBeacon) {
      navigator.sendBeacon("/api/track", new Blob([body], { type: "application/json" }));
    } else {
      fetch("/api/track", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
        keepalive: true,
      });
    }
  } catch {
    /* tracking nunca deve partir o checkout */
  }
}

// Dispara um evento do Pixel com valor/moeda atuais (no-op se não houver Pixel).
function fbEvent(name, extra = {}) {
  if (typeof window.fbTrack !== "function") return;
  window.fbTrack(name, {
    value: currentAmount() / 100,
    currency: (state.config.currency || "eur").toUpperCase(),
    content_name: state.config.product.name,
    ...extra,
  });
}

// ---- Render: produto --------------------------------------------------------
function renderProduct() {
  const p = state.config.product;
  document.getElementById("product-name").textContent = p.name;
  document.getElementById("product-price").textContent = euros(p.price);
  document.getElementById("product-thumb").innerHTML = renderThumb(p.image);

  // Banner opcional no topo do checkout.
  const banner = document.getElementById("checkout-banner");
  if (banner) {
    if (p.banner) { banner.src = p.banner; banner.hidden = false; }
    else { banner.hidden = true; banner.removeAttribute("src"); }
  }
  document.title = TX.pageTitle || `Finalizar compra — ${p.name}`;

  // Âncora de preço + desconto.
  if (p.originalPrice && p.originalPrice > p.price) {
    document.getElementById("product-original-price").textContent = euros(p.originalPrice);
    const pct = Math.round((1 - p.price / p.originalPrice) * 100);
    document.getElementById("discount-badge").textContent = `-${pct}%`;
  }

  // Prova social.
  if (p.rating) {
    const full = Math.round(p.rating);
    document.getElementById("rating").textContent = "★".repeat(full) + "☆".repeat(5 - full);
  }
  const bits = [];
  if (p.rating) bits.push(`${p.rating.toString().replace(".", ",")}/5`);
  if (p.buyers) bits.push(`${p.buyers} ${TX.buyersSuffix || "compraram"}`);
  document.getElementById("social-text").textContent = bits.join(" · ");
  if (state.config.checkoutEnabled === false) {
    const note = document.createElement('p');
    note.className = 'checkout-preview-note';
    note.setAttribute('role', 'status');
    note.textContent = TX.checkoutPreviewNotice;
    document.querySelector('.checkout-card').prepend(note);
    document.getElementById('pay-button-text').textContent = TX.checkoutPreviewButton;
  }
}

// ---- Render: depoimentos (mosaico de 2 colunas) ----------------------------
//  Card = estrelas + título + texto + foto + (ícone + nome), no estilo dos
//  depoimentos reais. Depoimentos só com foto (ex.: BR/ES) mostram só a foto.
const TESTI_AVATAR_SVG =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 20c0-4 3.6-6 8-6s8 2 8 6"/></svg>';

function renderTestimonials() {
  const items = (state.config.testimonials || []).filter((t) => t.image || t.text || t.quote || t.title);
  const track = document.getElementById("testimonials");
  const card = document.getElementById("testimonials-card");
  if (!items.length) {
    card.hidden = true;
    return;
  }

  track.innerHTML = items
    .map((t) => {
      const text = t.text || t.quote || "";
      const hasReview = !!(text || t.title || t.name); // é uma avaliação escrita?
      const rating = Math.max(1, Math.min(5, Math.round(t.rating || 5)));
      const stars = "★".repeat(rating) + "☆".repeat(5 - rating);
      // onerror: com avaliação, remove só a foto (fica o texto); só-foto remove
      // o card inteiro (e esconde a secção se ficar vazia).
      const onerr = hasReview
        ? "this.closest('.testi-photo-wrap').remove();"
        : "this.closest('.testi').remove(); if(!document.querySelectorAll('.testi').length) document.getElementById('testimonials-card').hidden=true;";
      const photo = t.image
        ? `<div class="testi-photo-wrap"><img class="testi-photo" src="${escapeHtml(t.image)}" alt="Cliente com o produto" loading="lazy" decoding="async" onerror="${onerr}" /></div>`
        : "";
      if (!hasReview) return `<figure class="testi">${photo}</figure>`;
      return `<figure class="testi">
        <div class="testi-stars" aria-label="${rating} de 5 estrelas">${stars}</div>
        ${t.title ? `<h3 class="testi-title">${escapeHtml(t.title)}</h3>` : ""}
        ${text ? `<p class="testi-text">${escapeHtml(text)}</p>` : ""}
        ${photo}
        ${t.name ? `<div class="testi-author"><span class="testi-avatar">${TESTI_AVATAR_SVG}</span><span class="testi-name">${escapeHtml(t.name)}</span></div>` : ""}
      </figure>`;
    })
    .join("");

  card.hidden = false; // revela já; imagens em falta são removidas pelo onerror.
}

// ---- Indicativos (DDI) do seletor de país no campo do telemóvel ------------
//  Valor = indicativo (usado para montar o telefone). O do mercado fica
//  pré-selecionado (Portugal no checkout PT).
const COUNTRY_CODES = [
  { f: "🇵🇹", d: "+351" }, { f: "🇧🇷", d: "+55" },  { f: "🇪🇸", d: "+34" },
  { f: "🇫🇷", d: "+33" },  { f: "🇬🇧", d: "+44" },  { f: "🇨🇭", d: "+41" },
  { f: "🇩🇪", d: "+49" },  { f: "🇱🇺", d: "+352" }, { f: "🇧🇪", d: "+32" },
  { f: "🇮🇹", d: "+39" },  { f: "🇳🇱", d: "+31" },  { f: "🇮🇪", d: "+353" },
  { f: "🇦🇩", d: "+376" }, { f: "🇦🇴", d: "+244" }, { f: "🇲🇿", d: "+258" },
  { f: "🇨🇻", d: "+238" }, { f: "🇺🇸", d: "+1" }, { f: "🇹🇷", d: "+90" },
];

function renderPhoneCodes() {
  const sel = document.getElementById("phone-cc");
  if (!sel) return;
  const def = state.config?.phonePrefix || "+351";
  let list = COUNTRY_CODES;
  // Se o indicativo do mercado não estiver na lista, acrescenta-o no topo.
  if (!list.some((c) => c.d === def)) list = [{ f: "🌐", d: def }, ...list];
  sel.innerHTML = list
    .map((c) => `<option value="${c.d}"${c.d === def ? " selected" : ""}>${c.f} ${c.d}</option>`)
    .join("");
}

// ---- Render: oferta (escassez + garantia) ----------------------------------
function renderOffer() {
  const o = state.config.offer || {};

  // Escassez.
  if (o.spotsLeft != null && o.spotsTotal) {
    const sold = Math.max(0, Math.min(100, Math.round((1 - o.spotsLeft / o.spotsTotal) * 100)));
    document.getElementById("scarcity-count").textContent =
      (TX.scarcityLeft || "Restam apenas {n} unidades a este preço").replace("{n}", o.spotsLeft);
    document.getElementById("scarcity-pct").textContent =
      (TX.scarcityReserved || "{pct}% já reservado").replace("{pct}", sold);
    requestAnimationFrame(() => {
      document.getElementById("scarcity-fill").style.width = `${sold}%`;
    });
  }

  // Urgência "último dia" — data dinâmica (HOJE) no idioma do mercado + % real.
  const lang = state.config.lang || "pt-PT";
  let todayStr;
  try {
    todayStr = new Intl.DateTimeFormat(lang, { day: "numeric", month: "long" }).format(new Date());
  } catch {
    todayStr = new Date().toLocaleDateString();
  }
  const prod = state.config.product || {};
  const offPct =
    prod.originalPrice && prod.originalPrice > prod.price
      ? Math.round((1 - prod.price / prod.originalPrice) * 100)
      : 0;
  const fillUrgency = (txt) => txt.replace("{date}", todayStr).replace("{pct}", offPct);

  // Prazo do dia (hora LOCAL do visitante):
  //  • 07h–23h59 -> "termina hoje, {data}, às 23h59" (com data).
  //  • 00h–06h59 -> "termina às 07h" (SEM data — já é o dia seguinte, evita confusão).
  const dawn = new Date().getHours() < 7;
  const lastTxt = (dawn ? TX.lastDayDawn : TX.lastDay) || TX.lastDay;
  const topTxt = (dawn ? TX.topOfferDawn : TX.topOffer) || TX.topOffer;

  // Banner junto ao total.
  const banner = document.getElementById("lastday-banner");
  if (banner && lastTxt) {
    banner.textContent = fillUrgency(lastTxt);
    banner.hidden = false;
  }
  // Barra de oferta no topo.
  const offerBar = document.getElementById("offer-bar");
  if (offerBar && topTxt) {
    offerBar.textContent = fillUrgency(topTxt);
    offerBar.hidden = false;
  }

  // (O cupão aplicado é mostrado no resumo, abaixo dos itens selecionados.)
}

// ---- Contador de urgência (persistente por visitante) ----------------------
function startCountdown() {
  const minutes = state.config.offer?.countdownMinutes || 15;
  const KEY = "offer_deadline_v1";
  let deadline = Number(localStorage.getItem(KEY));
  if (!deadline || deadline < Date.now()) {
    deadline = Date.now() + minutes * 60 * 1000;
    localStorage.setItem(KEY, String(deadline));
  }
  const el = document.getElementById("countdown");
  const tick = () => {
    const left = Math.max(0, deadline - Date.now());
    const m = String(Math.floor(left / 60000)).padStart(2, "0");
    const s = String(Math.floor((left % 60000) / 1000)).padStart(2, "0");
    el.textContent = `${m}:${s}`;
    if (left <= 0) {
      el.textContent = "00:00";
      clearInterval(timer);
    }
  };
  tick();
  const timer = setInterval(tick, 1000);
}

function renderThumb(image, lazy) {
  if (typeof image === "string") {
    let src = image;
    if (src.startsWith("public/")) src = "/" + src.slice("public/".length);
    const attrs = lazy ? ' loading="lazy" decoding="async"' : "";
    if (/^(https?:|\/)/.test(src)) return `<img src="${escapeHtml(src)}" alt=""${attrs} />`;
  }
  return image || "🛒";
}

// ---- Render: orderbumps -----------------------------------------------------
function renderBumps() {
  const wrap = document.getElementById("orderbumps");
  const bumps = state.config.orderBumps || [];
  // Sem extras neste mercado? Esconde o cartão todo (não mostra secção vazia).
  const card = document.getElementById("bumps-card");
  if (card) card.hidden = bumps.length === 0;
  if (bumps.length === 0) { wrap.innerHTML = ""; return; }
  document.getElementById("bumps-count").textContent = TX.bumpsCount || "Junta e poupa mais";

  wrap.innerHTML = "";
  for (const b of bumps) {
    const checked = state.selectedBumps.has(b.id);
    const el = document.createElement("label");
    el.className = "bump" + (checked ? " selected" : "");
    el.dataset.id = b.id;

    const oldPrice = b.originalPrice
      ? `<span class="old">${euros(b.originalPrice)}</span>`
      : "";
    // Desconto (%) calculado do próprio bump — dá o "punch" sem números inventados.
    const offPct =
      b.originalPrice && b.originalPrice > b.price
        ? Math.round((1 - b.price / b.originalPrice) * 100)
        : 0;
    const offPill = offPct ? `<span class="bump-off">−${offPct}%</span>` : "";
    // Escassez real: o extra só existe neste checkout e a este preço.
    const urgency = TX.bumpUrgency
      ? `<span class="bump-urgency">⚡ ${escapeHtml(TX.bumpUrgency)}</span>`
      : "";

    el.innerHTML = `
      <input type="checkbox" class="bump-check" ${checked ? "checked" : ""} aria-label="${escapeHtml(b.name)}" />
      <span class="bump-main">
        <span class="bump-head">
          <span class="bump-titlewrap">
            ${b.badge ? `<span class="bump-badge">${escapeHtml(b.badge)}</span>` : ""}
            <span class="bump-name">${escapeHtml(b.name)}</span>
          </span>
          ${b.image ? `<span class="bump-thumb">${renderThumb(b.image, true)}</span>` : ""}
        </span>
        ${b.description ? `<span class="bump-desc">${escapeHtml(b.description)}</span>` : ""}
        <span class="bump-price">${oldPrice}<span class="new">${euros(b.price)}</span>${offPill}<em class="today">${TX.todayLabel || "hoje"}</em></span>
        ${urgency}
      </span>`;

    el.querySelector("input").addEventListener("change", (e) => {
      if (e.target.checked) state.selectedBumps.add(b.id);
      else state.selectedBumps.delete(b.id);
      el.classList.toggle("selected", e.target.checked);
      onAmountChanged();
    });

    wrap.appendChild(el);
  }
}

// ---- Render: resumo da encomenda -------------------------------------------
//  Subtotal = produto (preço promocional) + orderbumps selecionados.
function subtotalAmount() {
  let total = state.config.product.price;
  for (const b of state.config.orderBumps) {
    if (state.selectedBumps.has(b.id)) total += b.price;
  }
  return total;
}

//  Desconto extra do MB WAY (em centimos), se esse método estiver selecionado.
function mbwayDiscountValue() {
  const pct = state.config.offer?.mbwayDiscountPct || 0;
  if (state.selectedPaymentType === "mb_way" && pct > 0) {
    const sub = subtotalAmount();
    return sub - Math.round(sub * (1 - pct / 100));
  }
  return 0;
}

function currentAmount() {
  return subtotalAmount() - mbwayDiscountValue();
}

function renderSummary() {
  const wrap = document.getElementById("order-summary");
  const p = state.config.product;
  const coupon = state.config.offer?.couponCode;
  const hasCoupon = coupon && p.originalPrice && p.originalPrice > p.price;

  const lines = [];
  // Produto (ao preço cheio se houver cupão) + orderbumps selecionados.
  lines.push(lineHtml(p.name, hasCoupon ? p.originalPrice : p.price));
  for (const b of state.config.orderBumps) {
    if (state.selectedBumps.has(b.id)) lines.push(lineHtml(b.name, b.price));
  }
  // Descontos SEMPRE abaixo de tudo o que foi selecionado.
  if (hasCoupon) {
    const couponLabel = (TX.couponApplied || "🎟️ Cupão {code} aplicado").replace("{code}", coupon);
    lines.push(lineHtml(couponLabel, p.price - p.originalPrice, true));
  }
  const mb = mbwayDiscountValue();
  if (mb > 0) {
    lines.push(lineHtml(`⭐ Desconto MB WAY (${state.config.offer.mbwayDiscountPct}%)`, -mb, true));
  }

  wrap.innerHTML = lines.join("");
  document.getElementById("summary-total").textContent = euros(currentAmount());
}

function lineHtml(label, price, discount = false) {
  const sign = price < 0 ? "−" : "";
  const cls = discount ? "summary-line discount" : "summary-line";
  return `<div class="${cls}">
    <span class="label">${escapeHtml(label)}</span>
    <span class="value">${sign}${euros(Math.abs(price))}</span>
  </div>`;
}

// Quando o valor muda: atualiza resumo + informa o Payment Element.
function onAmountChanged() {
  renderSummary();
  if (state.elements) {
    state.elements.update({ amount: currentAmount() });
  }
}

// ---- Stripe / Payment Element ----------------------------------------------
async function setupStripe() {
  state.stripe = Stripe(state.config.publishableKey, {
    locale: state.config.stripeLocale || "pt",
  });

  const pmTypes = state.config.offer?.paymentMethods || [];
  const country = state.config.offer?.country || "PT";

  const elementsOptions = {
    mode: "payment",
    amount: currentAmount(),
    currency: state.config.currency,
    appearance: {
      theme: "stripe",
      variables: {
        colorPrimary: "#1f7355",
        borderRadius: "12px",
        fontFamily: "Inter, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif",
      },
    },
  };
  // Guardar o cartão (para o upsell 1-clique). TEM de bater com o
  // setup_future_usage do PaymentIntent no servidor — senão o confirmPayment
  // falha com "setup_future_usage does not match" e o pagamento não conclui.
  if (state.config.saveCard) elementsOptions.setupFutureUsage = "off_session";
  // No Payment Element mostramos MB WAY + Cartão (Apple Pay vai com o cartão).
  // O Multibanco fica FORA do elemento (ver initMultibancoOption) para não
  // abrir o modal automático da Stripe — mostramos os dados na nossa página.
  const elementPmTypes = pmTypes.filter((t) => t !== "multibanco");
  if (elementPmTypes.length) elementsOptions.paymentMethodTypes = elementPmTypes;
  state.elements = state.stripe.elements(elementsOptions);

  // Ordem dos métodos, garantindo que as carteiras (Apple Pay / Google Pay)
  // aparecem sempre — logo antes do cartão. (Só surgem no dispositivo/browser
  // certo: Apple Pay em Safari/Apple; Google Pay em Chrome/Android; sempre
  // sobre HTTPS num domínio registado.)
  const order = [];
  for (const m of elementPmTypes.length ? elementPmTypes : ["card"]) {
    if (m === "card") order.push("apple_pay", "google_pay", "card");
    else order.push(m);
  }

  state.paymentElement = state.elements.create("payment", {
    paymentMethodOrder: order,
    // Pede explicitamente as carteiras (auto = mostra quando disponíveis).
    wallets: { applePay: "auto", googlePay: "auto" },
    layout: { type: "accordion", defaultCollapsed: false, radios: true, spacedAccordionItems: true },
    // Nome/e-mail vêm do nosso formulário ('never'). O telemóvel fica 'auto':
    // o próprio MB WAY pede o número quando o cliente escolhe esse método.
    fields: {
      billingDetails: { name: "never", email: "never", phone: "auto", address: "auto" },
    },
    // País pré-selecionado nos dados de faturação do cartão.
    defaultValues: { billingDetails: { address: { country } } },
  });

  state.paymentElement.mount("#payment-element");
  // Método atualmente escolhido DENTRO do elemento (por defeito, o primeiro).
  state.elementType = elementPmTypes[0] || "card";
  state.paymentElement.on("ready", () => {
    document.getElementById("pay-button").disabled = state.config.checkoutEnabled === false;
  });

  // Escolher/mudar um método dentro do Payment Element desmarca o Multibanco.
  state.paymentElement.on("change", (e) => {
    if (e.value?.type) {
      state.elementType = e.value.type;
      selectPaymentType(e.value.type);
    }
  });
  // Tocar/focar o bloco reativa-o mesmo que o método já esteja marcado — assim
  // voltar do Multibanco ao MB WAY funciona (não dispara 'change' por já estar
  // selecionado). O 'focus' passa através do iframe da Stripe; um clique não.
  state.paymentElement.on("focus", () => {
    if (state.selectedPaymentType === "multibanco") selectPaymentType(state.elementType);
  });

  initMultibancoOption(pmTypes.includes("multibanco"));
}

// Define o método atual e sincroniza a UI (Payment Element vs Multibanco).
function selectPaymentType(type) {
  if (type === state.selectedPaymentType) return;
  state.selectedPaymentType = type;
  const isMb = type === "multibanco";
  const mbOpt = document.getElementById("mb-option");
  if (mbOpt) mbOpt.classList.toggle("selected", isMb);
  document.getElementById("payment-element").classList.toggle("dimmed", isMb);
  // Ao passar para Multibanco, tira o foco do elemento da Stripe: assim, tocar
  // nele a seguir (mesmo no método já marcado) volta a disparar 'focus'.
  if (isMb && state.paymentElement) state.paymentElement.blur();
  onAmountChanged();
}

function initMultibancoOption(enabled) {
  const mbOpt = document.getElementById("mb-option");
  if (!mbOpt) return;
  if (!enabled) {
    mbOpt.hidden = true;
    return;
  }
  mbOpt.hidden = false;
  mbOpt.addEventListener("click", () => selectPaymentType("multibanco"));
}

// ---- Formulario / pagamento -------------------------------------------------
function bindForm() {
  const form = document.getElementById("customer-form");
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (state.submitting) return;
    await pay();
  });
}

function readCustomer() {
  const name = document.getElementById("name").value.trim();
  const email = document.getElementById("email").value.trim();
  // O campo de telemóvel só existe nos checkouts de Portugal (MB WAY). Nos
  // outros mercados foi removido → phone fica vazio, sem partir a leitura.
  const phoneEl = document.getElementById("phone");
  const phoneRaw = phoneEl ? phoneEl.value.replace(/[^\d]/g, "") : "";
  const cc = document.getElementById("phone-cc");
  const prefix = (cc && cc.value) || state.config?.phonePrefix || "+351";
  return { name, email, phoneRaw, phone: phoneRaw ? `${prefix}${phoneRaw}` : "" };
}

function validate({ name, email, phoneRaw }) {
  let ok = true;
  const mark = (id, valid) => {
    const el = document.getElementById(id);
    if (!el) return; // campo ausente (ex.: telemóvel fora de Portugal) → não valida
    el.classList.toggle("invalid", !valid);
    if (!valid) ok = false;
  };
  mark("name", name.length >= 2);
  mark("email", /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email));
  // Só valida o telemóvel se o campo estiver presente (mark() ignora se ausente).
  mark("phone", phoneRaw.length >= 9);
  return ok;
}

async function pay() {
  if (state.config.checkoutEnabled === false) return;
  clearMessage();
  const customer = readCustomer();

  if (!validate(customer)) {
    showMessage(TX.fillFields || "Preenche o nome, o e-mail e o telemóvel corretamente.", "error");
    return;
  }

  fbEvent("AddPaymentInfo", { payment_method: state.selectedPaymentType });
  track("pay_click", { method: state.selectedPaymentType });

  // Multibanco: antes de gerar a referência, oferece o MB WAY (mais barato e
  // instantâneo) num popup. A pessoa escolhe MB WAY ou mantém o Multibanco.
  if (state.selectedPaymentType === "multibanco") {
    openMbwayUpsell(customer);
    return;
  }

  await runPayment(customer, state.selectedPaymentType);
}

/**
 * Executa o pagamento com o método indicado.
 *  method: "card" | "mb_way" | "multibanco"
 *  opts.direct: MB WAY confirmado diretamente com o telemóvel (via popup),
 *               sem passar pelo Payment Element.
 */
async function runPayment(customer, method, opts = {}) {
  const direct = !!opts.direct;
  setSubmitting(true);

  // Métodos do Payment Element (cartão / Apple Pay / MB WAY no elemento)
  // precisam de elements.submit() antes de criar o PaymentIntent.
  const usesElement = !direct && method !== "multibanco";
  if (usesElement) {
    const { error: submitError } = await state.elements.submit();
    if (submitError) {
      showMessage(submitError.message, "error");
      setSubmitting(false);
      return;
    }
  }

  // Cria o PaymentIntent no servidor (valor calculado lá; MB WAY -> desconto).
  let clientSecret;
  try {
    const res = await fetch("/create-payment-intent", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        bumps: [...state.selectedBumps],
        name: customer.name,
        email: customer.email,
        phone: customer.phone,
        paymentMethod: method,
        // MB WAY confirmado diretamente pelo telemóvel (popup), sem o Payment
        // Element pelo meio. O servidor usa isto para restringir o pagamento a
        // MB WAY — só é seguro fazê-lo quando o Element não está envolvido.
        direct,
        market: MARKET,
        utmSource: utmSource(),
        utmContent: utmContent(),
        fp: deviceFingerprint(), // reforço do bloqueio por dispositivo no servidor
        // Cookies do pixel do anúncio — para a Meta Conversions API (servidor)
        // casar a venda com o clique. Vazios se a pessoa não veio de anúncio.
        fbc: fbCookie("_fbc"),
        fbp: fbCookie("_fbp"),
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Erro ao iniciar o pagamento.");
    clientSecret = data.clientSecret;
  } catch (err) {
    showMessage(err.message, "error");
    setSubmitting(false);
    return;
  }

  // Multibanco: mostra a referência na nossa página (sem modal da Stripe).
  if (method === "multibanco") {
    const { error, paymentIntent } = await state.stripe.confirmMultibancoPayment(
      clientSecret,
      { payment_method: { billing_details: { name: customer.name, email: customer.email } } },
      { handleActions: false }
    );
    if (error) {
      showMessage(error.message, "error");
      setSubmitting(false);
      return;
    }
    window.location.href = `${ESTADO_BASE}?payment_intent=${paymentIntent.id}`;
    return;
  }

  // MB WAY direto (via popup): confirma com o telemóvel; sem iframe.
  if (direct && method === "mb_way") {
    const { error, paymentIntent } = await state.stripe.confirmMbWayPayment(
      clientSecret,
      {
        payment_method: {
          billing_details: { name: customer.name, email: customer.email, phone: customer.phone },
        },
      },
      { handleActions: false }
    );
    if (error) {
      showMessage(error.message, "error");
      setSubmitting(false);
      return;
    }
    window.location.href = `${ESTADO_BASE}?payment_intent=${paymentIntent.id}`;
    return;
  }

  // Cartão / Apple Pay / MB WAY via Payment Element.
  const { error, paymentIntent } = await state.stripe.confirmPayment({
    elements: state.elements,
    clientSecret,
    confirmParams: {
      return_url: `${window.location.origin}${ESTADO_BASE}`,
      payment_method_data: {
        billing_details: { name: customer.name, email: customer.email },
      },
    },
    redirect: "if_required",
  });

  if (error) {
    showMessage(error.message, "error");
    setSubmitting(false);
    return;
  }
  if (paymentIntent) {
    // Passamos também o client_secret: a página de estado usa-o como prova de
    // dono para autorizar o upsell 1-clique (cobrar o cartão guardado).
    const cs = paymentIntent.client_secret
      ? `&payment_intent_client_secret=${encodeURIComponent(paymentIntent.client_secret)}`
      : "";
    window.location.href = `${ESTADO_BASE}?payment_intent=${paymentIntent.id}${cs}`;
  }
}

// ---- Popup: última oferta MB WAY (ao escolher Multibanco) -------------------
function openMbwayUpsell(customer) {
  const o = state.config.offer || {};
  const pct = o.mbwayDiscountPct || 0;
  const subtotal = subtotalAmount();
  const mbwayTotal = subtotal - Math.round((subtotal * pct) / 100);
  const saving = subtotal - mbwayTotal;
  const gift = o.mbwayGift;

  const el = document.createElement("div");
  el.className = "mbw-overlay";
  el.innerHTML = `
    <div class="mbw-modal" role="dialog" aria-modal="true">
      <button class="mbw-close" aria-label="Fechar">✕</button>
      <div class="mbw-emoji">🎁</div>
      <h3 class="mbw-title">${pct > 0 ? `Poupa ${pct}% a pagar com MB WAY` : "Paga num instante com MB WAY"}</h3>
      <p class="mbw-sub">Aprovas no telemóvel em segundos${gift ? ` e recebes uma ${gift}` : ""}.</p>

      <div class="mbw-compare">
        <div class="mbw-opt best">
          <span class="mbw-opt-name">MB WAY ${pct > 0 ? `<span class="mbw-badge">−${pct}%</span>` : ""}</span>
          <span class="mbw-opt-price">${euros(mbwayTotal)}</span>
        </div>
        <div class="mbw-opt">
          <span class="mbw-opt-name">Multibanco</span>
          <span class="mbw-opt-price mbw-old">${euros(subtotal)}</span>
        </div>
      </div>
      ${saving > 0 ? `<div class="mbw-saving">🎉 Poupas ${euros(saving)} agora mesmo</div>` : ""}

      <label class="mbw-field">
        <span>O teu número MB WAY</span>
        <div class="phone-group">
          <span class="phone-prefix">🇵🇹 +351</span>
          <input type="tel" id="mbw-phone" inputmode="numeric" autocomplete="tel-national"
                 placeholder="912 345 678" value="${customer.phoneRaw || ""}" />
        </div>
        <small class="mbw-err" id="mbw-err" hidden>Introduz um número de telemóvel válido.</small>
      </label>

      <button type="button" class="mbw-pay" id="mbw-pay">
        Pagar ${euros(mbwayTotal)} com MB WAY →
      </button>
      <div class="mbw-reinforce">
        <span>⚡ Aprovas em segundos</span>
        <span>🔒 100% seguro</span>
        <span>✅ Acesso imediato</span>
      </div>
      <button type="button" class="mbw-keep" id="mbw-keep">
        Prefiro pagar por Multibanco (${euros(subtotal)})
      </button>
    </div>`;

  document.body.appendChild(el);
  document.body.style.overflow = "hidden";
  track("mbw_shown"); // popup de última oferta MB WAY apareceu
  const close = () => {
    el.remove();
    document.body.style.overflow = "";
  };

  el.addEventListener("click", (e) => { if (e.target === el) close(); });
  el.querySelector(".mbw-close").addEventListener("click", close);

  // Pagar com MB WAY (usa o telemóvel do popup).
  const phoneInput = el.querySelector("#mbw-phone");
  const phoneGroup = el.querySelector(".mbw-field .phone-group");
  const errEl = el.querySelector("#mbw-err");
  // Limpa o erro assim que a pessoa começa a corrigir.
  phoneInput.addEventListener("input", () => {
    errEl.hidden = true;
    phoneGroup.classList.remove("invalid");
  });
  el.querySelector("#mbw-pay").addEventListener("click", () => {
    const raw = phoneInput.value.replace(/[^\d]/g, "");
    if (raw.length < 9) {
      errEl.hidden = false;
      phoneGroup.classList.add("invalid");
      phoneInput.focus();
      return;
    }
    // Nota: NÃO disparamos "pay_click" aqui — já foi contado quando a pessoa
    // clicou em pagar (evita contar o mesmo cliente a dobrar no funil).
    fbEvent("AddPaymentInfo", { payment_method: "mb_way" });
    track("mbw_pay"); // aceitou o upsell: vai pagar com MB WAY
    close();
    runPayment({ ...customer, phoneRaw: raw, phone: `+351${raw}` }, "mb_way", { direct: true });
  });

  // Manter Multibanco.
  el.querySelector("#mbw-keep").addEventListener("click", () => {
    track("mbw_keep"); // recusou o upsell: mantém Multibanco
    close();
    runPayment(customer, "multibanco");
  });
}

// ---- UI helpers -------------------------------------------------------------
function setSubmitting(on) {
  state.submitting = on;
  document.getElementById("pay-button").disabled = on;
  document.getElementById("pay-spinner").hidden = !on;
  document.getElementById("pay-check").hidden = on;
  document.getElementById("pay-button-text").textContent = on
    ? (TX.processing || "A processar…")
    : (TX.buyNow || "COMPRAR AGORA");
}

function showMessage(text, type = "error") {
  const el = document.getElementById("payment-message");
  el.textContent = text;
  el.className = "payment-message " + type;
  el.hidden = false;
  el.scrollIntoView({ behavior: "smooth", block: "center" });
}
function clearMessage() {
  const el = document.getElementById("payment-message");
  el.hidden = true;
  el.textContent = "";
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])
  );
}
