// Configuração do checkout — produto, order bumps, textos e depoimentos.
// Mapeamento aos PDFs reais em /public/downloads/

const i18n = {
  pt: {
    // Topo e barra de urgência
    endsIn: "Termina em",
    exclusiveFlag: "🇵🇹 Exclusivo para Portugal BLACK FRIDAY",
    topOffer: "🔥 DESCONTO DE INÍCIO DE MÊS, {date} · {pct}% DE DESCONTO ATÉ ÀS 23H59",
    lastDay: "⏰ Último dia a este preço — termina hoje, {date}, às 23h59",
    lastDayDawn: "⏰ Último dia a este preço — termina hoje às 07h",
    topOfferDawn: "🔥 Último dia a este preço — termina hoje às 07h",

    // Secções
    loading: "A carregar…",
    priceNote: "✔ Pagamento único · Acesso vitalício",
    yourDataTitle: "Preenche os teus dados",
    nameLabel: "Nome completo",
    namePlaceholder: "O teu nome",
    emailLabel: "O teu melhor e-mail",
    emailPlaceholder: "exemplo@email.com",
    emailHint: "É para aqui que enviamos o teu acesso.",
    phoneLabel: "Telemóvel",
    phonePlaceholder: "912 345 678",
    phoneCountryLabel: "Indicativo do país",

    bumpsSub: "Adiciona ao teu pedido com desconto — só nesta página.",
    bumpsCount: "Junta e poupa mais",
    bumpUrgency: "Só nesta página, por este preço.",
    todayLabel: "hoje",

    paymentTitle: "Como preferes pagar?",

    totalToday: "Total a pagar hoje",
    scarcityLeft: "Restam apenas {n} unidades a este preço",
    scarcityReserved: "{pct}% já reservado",
    trust: "🔒 Pagamento seguro · Protegido por",
    digitalNote: "📱 Produto 100% digital · acesso imediato após a compra",
    testiTitle: "Quem já experimentou",

    payButtonInitial: "QUERO AS MINHAS RECEITAS",
    buyNow: "COMPRAR AGORA",
    processing: "A processar…",
    fillFields: "Preenche o nome, o e-mail e o telemóvel corretamente.",
    loadError: "Não foi possível carregar o checkout. Recarrega a página.",
    checkoutPreviewNotice: "Checkout em modo pré-visualização — pagamentos não serão processados.",
    checkoutPreviewButton: "Pré-visualização",

    couponApplied: "🎟️ Cupão {code} aplicado",
    buyersSuffix: "compraram",

    pageTitle: "Finalizar compra — 500 Receitas Anti-inflamatórias",
  },
};

const config = {
  pt: {
    publishableKey: process.env.STRIPE_PUBLISHABLE_KEY || "",
    market: "pt",
    currency: "eur",
    checkoutEnabled: true,
    saveCard: false,
    lang: "pt-PT",
    stripeLocale: "pt",
    phonePrefix: "+351",
    i18n: i18n.pt,

    // === PRODUTO PRINCIPAL ===
    product: {
      id: "500-receitas",
      name: "500 Receitas Anti-inflamatórias + 6 Bónus Exclusivos",
      description: "+ 6 bónus exclusivos para reduzir dores e inflamação no dia a dia",
      image: "/img/capa.webp",
      price: 1999,            // em cêntimos (19,99€)
      originalPrice: 5700,
      rating: 4.9,
      reviews: 2384,
      buyers: "9.243+",
      // Ficheiros para entrega (2 PDFs - parte 1 e parte 2)
      deliverables: [
        { file: "500-receitas-parte-1.pdf", label: "500 Receitas Anti-inflamatórias - Parte 1" },
        { file: "500-receitas-parte-2.pdf", label: "500 Receitas Anti-inflamatórias - Parte 2" },
      ],
      // Os 6 bónus são entregues automaticamente com a compra do principal
      bonuses: [
        { file: "guia-keto-facil.pdf",                           label: "Guia Keto Fácil" },
        { file: "programa-anticelulite-21-dias.pdf",             label: "Programa Anticelulite Natural: 21 Dias" },
        { file: "desafio-seca-barriga.pdf",                      label: "Desafio Seca Barriga - Detox" },
        { file: "limpar-organismo-21-dias.pdf",                  label: "Limpar Organismo em 21 Dias" },
        { file: "melhorar-alimentacao-dores.pdf",                label: "Melhorar Alimentação para Reduzir Dores" },
        { file: "alimentacao-doenca-inflamatoria-intestino.pdf", label: "Alimentação para Doença Inflamatória do Intestino" },
      ],
      benefits: [
        "500 receitas anti-inflamatórias fáceis e saborosas",
        "6 bónus exclusivos: planos, listas de compras e guias",
        "Ingredientes simples que encontras em qualquer supermercado",
        "Acesso imediato e vitalício — no telemóvel, tablet ou computador",
        "Passo a passo simples, pensado para o dia a dia",
      ],
    },

    // === ORDER BUMPS (3 produtos extra opcionais no checkout) ===
    orderBumps: [
      {
        id: "300-receitas-detox",
        badge: "MAIS VENDIDO",
        name: "300 Receitas Detox para Emagrecer",
        description: "Receitas pensadas para acelerar o metabolismo, reduzir inchaço e ajudar a emagrecer de forma natural.",
        image: "/img/sumos-capa.webp",
        originalPrice: 1900,
        price: 599,
        recommended: true,
        file: "300-receitas-detox.pdf",
      },
      {
        id: "sucos-detox",
        badge: "ENERGIA DIÁRIA",
        name: "Sucos Detox - Melhore seu Dia",
        description: "Sumos criados para começar o dia com energia, limpar o organismo e reduzir o cansaço.",
        image: "/img/detox-capa.webp",
        originalPrice: 1200,
        price: 599,
        recommended: true,
        file: "sucos-detox.pdf",
      },
      {
        id: "dieta-anti-inflamatoria",
        badge: "GUIA ESSENCIAL",
        name: "Guia da Dieta Anti-inflamatória",
        description: "Compreende em minutos o que comer e o que evitar para reduzir inflamação de forma sustentada.",
        image: "/img/capa-airfryer.webp",
        originalPrice: 2700,
        price: 599,
        recommended: true,
        file: "dieta-anti-inflamatoria.pdf",
      },
    ],

    offer: {
      countdownMinutes: 15,
      spotsLeft: 23,
      spotsTotal: 60,
      mbwayDiscountPct: 5,
      mbwayGift: "oferta surpresa",
      couponCode: "BF70",
      country: "PT",
      paymentMethods: ["mb_way", "card", "multibanco"],
    },

    testimonials: [
      // ---- Com depoimento escrito + foto (primeiro) ----
      { name: "Isabel L.", rating: 5, title: "Recomendado a 100%!",
        text: "Adoro estas receitas! Imprimi tudo para ter à mão na cozinha. Simples, saborosas e uso-as sempre. Recomendo muito!",
        image: "/img/depoimento1.webp" },
      { name: "Carla R.", rating: 5, title: "SEGUI A RECEITA E FICOU ASSIM… 😍",
        text: "Segui a receitinha e ficou igual à foto! A família adorou.",
        image: "/img/depoimento05.webp" },
      { name: "Silvia R.", rating: 5, title: "Excecional!",
        text: "Estava com receio de não conseguir por ser tudo digital, mas não é nada complicado. Agora abro as receitas sozinha quando vou cozinhar.",
        image: "/img/depoimento02.webp" },
      { name: "Maria José A.", rating: 5, title: "Vale muito a pena!",
        text: "Imprimi todas as receitas e agora ando sempre com o livrinho na cozinha… são uma maravilha.",
        image: "/img/depoimento03.webp" },
      { name: "Tizi B.", rating: 5, title: "Excecional!",
        text: "Os resultados veem-se nas fotos: perdi peso e recuperei muita energia.",
        image: "/img/depoimentotizi.webp" },
      { name: "Joana L.", rating: 5, title: "Ótima relação qualidade-preço!",
        text: "Recebi tudo no tablet e adoro! Tão prático de seguir na cozinha. Receitas fáceis e muito boas!",
        image: "/img/depoimento04.webp" },
      { name: "Maria J. F.", rating: 5, title: "Adorei",
        text: "Mandei imprimir tudo e encadernar. Agora uso o livro praticamente todos os dias.",
        image: "/img/depoimento6.webp" },
      // ---- Só foto, sem depoimento escrito (por último) ----
      { image: "/img/depoimento7.webp" },
      { image: "/img/depoimento8.webp" },
    ],
  },
};

function getPublicConfig(market = "pt") {
  const m = config[market] || config.pt;
  // Remover ficheiros/entregáveis da resposta pública (segurança)
  const { deliverables, bonuses, ...publicProduct } = m.product;
  const publicBumps = m.orderBumps.map(({ file, ...rest }) => rest);
  return { ...m, product: publicProduct, orderBumps: publicBumps };
}

function priceBundle(market, bumpIds = []) {
  const m = config[market] || config.pt;
  let amount = m.product.price;
  const items = [{ id: m.product.id, name: m.product.name, price: m.product.price }];
  for (const b of m.orderBumps) {
    if (bumpIds.includes(b.id)) {
      amount += b.price;
      items.push({ id: b.id, name: b.name, price: b.price });
    }
  }
  return { amount, items, currency: m.currency, country: m.offer.country };
}

function applyMbwayDiscount(market, amount, method) {
  const m = config[market] || config.pt;
  const pct = m.offer.mbwayDiscountPct || 0;
  if (method === "mb_way" && pct > 0) {
    return Math.round(amount * (1 - pct / 100));
  }
  return amount;
}

// Devolve lista de ficheiros a entregar com base no que foi comprado.
// Produto principal → sempre entrega as 2 partes + 6 bónus.
// Cada order bump comprado → entrega o seu ficheiro.
function getDeliverables(market, bumpIds = []) {
  const m = config[market] || config.pt;
  const files = [];
  // Produto principal (2 partes)
  for (const d of (m.product.deliverables || [])) {
    files.push({ file: d.file, label: d.label });
  }
  // 6 bónus
  for (const b of (m.product.bonuses || [])) {
    files.push({ file: b.file, label: b.label });
  }
  // Order bumps comprados
  for (const bump of m.orderBumps) {
    if (bumpIds.includes(bump.id) && bump.file) {
      files.push({ file: bump.file, label: bump.name });
    }
  }
  return files;
}

module.exports = { config, getPublicConfig, priceBundle, applyMbwayDiscount, getDeliverables };
