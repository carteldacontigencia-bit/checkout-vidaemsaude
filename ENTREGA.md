# Sistema de Entrega — 100% automático

Depois de pagar, o cliente é **automaticamente redireccionado** para a página `/estado`, onde vê **todos os botões de download** dos seus ficheiros.

## Setup necessário

**Apenas Stripe + Render.** Zero email, zero outros serviços.

- ✅ Stripe (para receber pagamentos)
- ✅ Render (para correr o servidor)
- ❌ Resend / Email / Mailgun / etc. — **NÃO precisa**

## Fluxo completo

```
1. Cliente paga no checkout
2. Stripe confirma o pagamento
3. Cliente é redireccionado para /estado?payment_intent=pi_xxx
4. A página de obrigado consulta /api/order-items
5. Servidor verifica pagamento na Stripe (succeeded?)
6. Servidor gera links assinados para cada PDF comprado
7. Página mostra botões "⬇ Baixar PDF" para cada ficheiro
8. Cliente clica → descarrega
```

## O que vai na página de obrigado

### Para quem compra só o produto principal:
Aparecem 8 botões (2 partes do livro + 6 bónus):
- 500 Receitas Anti-inflamatórias - Parte 1
- 500 Receitas Anti-inflamatórias - Parte 2
- Guia Keto Fácil
- Programa Anticelulite Natural: 21 Dias
- Desafio Seca Barriga - Detox
- Limpar Organismo em 21 Dias
- Melhorar Alimentação para Reduzir Dores
- Alimentação para Doença Inflamatória do Intestino

### Para quem compra + order bumps:
Aparecem os 8 de cima + mais 1 por cada bump comprado:
- 300 Receitas Detox para Emagrecer
- Sucos Detox - Melhore seu Dia
- Guia da Dieta Anti-inflamatória

## Segurança

- **PDFs bloqueados** no acesso direto (`/downloads/*.pdf` → 403)
- Só descarregam via `/download/<token>` onde o token é assinado com HMAC-SHA256
- Cada link tem: ficheiro + email + expiração (30 dias)
- Qualquer tentativa de modificar o link → inválido
- Token diferente por cliente — impossível partilhar

## O que acontece em cada status Stripe

| Status | O que o cliente vê |
|---|---|
| `succeeded` | 🎉 "Obrigado" + lista de downloads |
| `processing` | ⏳ "A processar" + recarrega auto a cada 5s |
| `requires_action` | 💳 "Falta pagar por Multibanco" + info |
| erro | ⚠️ "Pagamento não concluído" + botão voltar |

## Email opcional (podes ignorar)

O código inclui `deliver.js` com suporte a email via Resend. **Não é usado por default.**

Se mais tarde quiseres enviar email também (como backup), basta:
1. Criar conta Resend → `RESEND_API_KEY=re_...` no `.env`
2. Definir `MAIL_FROM=Encomendas <encomendas@teudominio.com>`
3. No webhook da Stripe, descomentar a chamada `sendDeliveryEmail(...)`

## Reenviar links depois

Se o cliente perder o link, podes:

1. Entrar no dashboard Stripe → procurar o pagamento
2. Copiar o `pi_...` ID
3. Abrir `https://o-teu-checkout.onrender.com/estado?payment_intent=pi_xxx`
4. Enviar esse URL ao cliente

Os links continuam válidos 30 dias desde a compra.
