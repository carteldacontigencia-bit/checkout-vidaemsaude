# Checkout — 500 Receitas Anti-inflamatórias

Clone 1:1 do checkout original, com backend Node.js próprio integrado com a Stripe.

Suporta cartão (+ Apple Pay / Google Pay), **MB WAY** e **Multibanco**. Tem order bumps, countdown, barra de escassez, upsell do MB WAY e página de confirmação.

## Estrutura

```
checkout/
├── server.js             Express + Stripe
├── config.js             Produto, order bumps, textos, depoimentos
├── package.json
├── .env.example          Copia para .env e preenche
├── public/               Ficheiros servidos ao browser
│   ├── index.html        Página de checkout
│   ├── estado.html       Confirmação / referência Multibanco
│   ├── styles.css        CSS original
│   ├── checkout.js       JS original (Stripe Payment Element)
│   ├── pixel.js          Stub Meta Pixel (ajusta os IDs)
│   ├── sales-pixel.js    Stub para as landings
│   ├── img/              Capas e fotos de depoimentos
│   └── uploads/
└── README.md
```

## Setup

```bash
# 1. Instalar dependências
npm install

# 2. Configurar chaves da Stripe
cp .env.example .env
# Edita .env e coloca STRIPE_SECRET_KEY e STRIPE_PUBLISHABLE_KEY (tira em dashboard.stripe.com/apikeys)

# 3. Correr localmente
npm start
# → http://localhost:3000
```

## Ligar à Stripe

### 1. Produtos
Não precisas de criar produtos na Stripe — os preços estão em `config.js` e o PaymentIntent é criado com o valor exato calculado no servidor.

### 2. Ativar MB WAY e Multibanco
Em [dashboard.stripe.com → Settings → Payment methods](https://dashboard.stripe.com/settings/payment_methods), ativa:
- **Card** (sempre)
- **MB WAY** (precisa da conta configurada para PT)
- **Multibanco** (precisa da conta configurada para PT)
- **Apple Pay** e **Google Pay** (ativam-se automaticamente com card)

### 3. Webhook
Para libertares o produto só quando o pagamento for realmente confirmado:

1. Instala o Stripe CLI local: `stripe listen --forward-to localhost:3000/webhook`
2. Em produção: dashboard.stripe.com → Developers → Webhooks → Add endpoint → `https://o-teu-dominio.com/webhook`, escolhe os eventos:
   - `payment_intent.succeeded`
   - `payment_intent.payment_failed`
   - `charge.succeeded`
3. Copia o **Signing secret** (`whsec_...`) para `STRIPE_WEBHOOK_SECRET` no `.env`
4. Em `server.js`, no `case "payment_intent.succeeded"`, adiciona o teu código:
   - Enviar email com link de acesso
   - Criar utilizador na tua plataforma
   - Registar venda na BD / Google Sheets

## Endpoints

| Método | Rota                       | Descrição                                      |
|--------|----------------------------|-----------------------------------------------|
| GET    | `/`                        | Página de checkout                             |
| GET    | `/estado`                  | Página pós-pagamento (confirmação ou ref MB)   |
| GET    | `/api/config?market=pt`    | Configuração pública do mercado                |
| POST   | `/create-payment-intent`   | Cria PaymentIntent, devolve `{clientSecret}`   |
| POST   | `/webhook`                 | Recebe eventos da Stripe                       |
| POST   | `/api/track`               | Analytics (no-op; implementa se precisares)    |
| POST   | `/api/presence`            | Analytics (no-op)                              |

## Ligar as duas landing pages

Nas duas landings (`landing-1` e `landing-2`), os botões CTA já apontam para:
- `/checkout?p=500-receitas-pt` (da landing 1)
- `/checkout?p=ementa-catarina` (da landing 2)

Deploys sugeridos:
- Serve as duas landings e o checkout do **mesmo domínio** (ex: `receitas.teudominio.com`) com Nginx a rotear:
  ```nginx
  location /receitas-pt/   { root /var/www/landing-1; try_files $uri /index.html; }
  location /ementa/        { root /var/www/landing-2; try_files $uri /index.html; }
  location /checkout       { proxy_pass http://127.0.0.1:3000; }
  location /api/           { proxy_pass http://127.0.0.1:3000; }
  location /create-payment-intent { proxy_pass http://127.0.0.1:3000; }
  location /estado         { proxy_pass http://127.0.0.1:3000; }
  location /webhook        { proxy_pass http://127.0.0.1:3000; }
  ```
- Ou deploy separado (Render, Railway, Fly, VPS) e cada landing aponta para o domínio do checkout.

## Personalizar

- **Preço e produto:** edita `config.js` → `product` (em cêntimos)
- **Order bumps:** adiciona/remove no array `orderBumps`
- **Depoimentos:** array `testimonials`
- **Textos (i18n):** objeto `i18n.pt` no topo de `config.js`
- **Desconto MB WAY:** `offer.mbwayDiscountPct` (padrão 5%)
- **Countdown:** `offer.countdownMinutes` (padrão 15)
- **Escassez:** `offer.spotsLeft` / `spotsTotal`

Para adicionar outro mercado (ex: `br`), duplica o bloco `pt:` em `config.js` e muda `currency`, `lang`, `phonePrefix`, `offer.country` e `offer.paymentMethods`.

## Deploy em produção

Qualquer serviço que corra Node ≥ 18 serve:
- **Render.com:** `npm start`, env vars no painel. Grátis para testar.
- **Railway/Fly.io:** igual.
- **VPS própria:** `pm2 start server.js` + Nginx como reverse proxy.

Lembra-te de:
- Usar HTTPS (Stripe exige em produção)
- Definir `PUBLIC_BASE_URL` com o teu domínio real
- Configurar o webhook da Stripe para apontar ao teu domínio
