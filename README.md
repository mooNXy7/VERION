# VERION — site + chat + aluguel do app (V3)

Aluguel do aplicativo **VERION** de remoção de FRP para celulares Motorola: o cliente baixa o app no celular auxiliar, aluga uma licença por Pix e desbloqueia o aparelho bloqueado usando **outro celular + cabo OTG**.

- Site: https://verion-assistencia-oficial.pages.dev/
- Espelho (GitHub Pages): https://moonxy7.github.io/VERION/
- Repositório: https://github.com/mooNXy7/VERION
- API + chat (Worker): https://verion-chat.monteirodelima077.workers.dev

## Estrutura

```
VERION/
├── docs/                      # site publicado (Cloudflare Pages)
│   ├── index.html             # landing V3: hero OTG, o app, passo a passo, planos, avaliações, FAQ, checkout
│   ├── style.css              # tema azul-marinho, planos, modal Pix, chat, responsivo
│   ├── site.js                # CONFIG (apiBase/chatWs), menu, reveal, contadores, checkout Pix
│   ├── chat.js                # widget de chat do visitante (WebSocket)
│   ├── admin.html             # painel: conversas + pedidos/licenças (noindex)
│   ├── admin.js · admin-orders.js
│   ├── _headers               # CSP (Worker https + wss) e cache
│   ├── 404.html · manifest.webmanifest · robots.txt · sitemap.xml
│   └── assets/                # ícones, logo, OpenGraph, vendor/qrcode.js
└── worker/                    # Cloudflare Worker: chat + loja/licenças
    ├── wrangler.toml          # Durable Objects ChatRoom e StoreRoom (SQLite, plano free)
    └── src/index.js           # WebSocket, pedidos Pix, licenças ECDSA, webhook MP
```

## Fluxo de aluguel (como funciona)

1. **App**: o cliente baixa `VERION.apk` (release `app-v3` no GitHub) e abre. A tela de ativação mostra o **código do aparelho** (`VN-XXXX-XXXX-XXXX-XXXX`, derivado de um segredo local + Android ID) e tem os botões “Comprar licença no site” e “Já paguei — verificar agora”.
2. **Checkout**: no site, o cliente escolhe o plano (24h R$ 19,90 · 7 dias R$ 39,90 · 30 dias R$ 69,90), informa o código do aparelho e gera o Pix (`POST /api/orders`). O site mostra QR Code + copia e cola e consulta `GET /api/orders/:id` a cada 4 s.
3. **Pagamento**:
   - **Pix direto** (`PIX_KEY` configurado): o Worker monta o BR Code com txid = id do pedido; o dono confirma em **/admin.html → Pedidos** (botão “Confirmar pagamento e liberar”). Só depois disso a licença é emitida.
   - **Mercado Pago** (`MP_ACCESS_TOKEN` configurado): o Worker cria a cobrança Pix (`/v1/payments`) e confirma sozinho pelo webhook `POST /api/webhooks/mercadopago` (consulta o pagamento antes de liberar).
4. **Licença**: ao confirmar, o `StoreRoom` grava `license:<device>` com validade (`days`). O site e o app recebem um token assinado ECDSA P-256 (`payload.sig`), com `d` (aparelho), `e` (expiração), `p` (plano), `k` (chave AES dos assets) e `i` (emissão). A chave privada fica só nos secrets do Worker (`LICENSE_PRIVATE_KEY`).
5. **Proteção do app**:
   - O app verifica a assinatura do token com a chave pública embutida, o código do aparelho e a validade; relógio voltando invalida a sessão.
   - Confere o SHA-256 do próprio certificado de assinatura (APK repackado não ativa).
   - `preloader_lamu.bin` e `DA_BR_lamu.bin` ficam cifrados no APK (AES-256-CBC) e só são decifrados com a chave `k` que vem dentro da licença válida.
   - Sem licença válida o app não abre a tela de operação; com licença expirada volta para a ativação.

### Rotas do Worker

| Rota | Método | Uso |
|---|---|---|
| `/api/ws` | WS | chat do site e painel |
| `/api/plans` | GET | planos e se o Pix está configurado |
| `/api/orders` | POST | cria pedido + cobrança Pix |
| `/api/orders/:id` | GET | status do pedido; devolve `license` quando pago |
| `/api/license?device=...` | GET | app busca a licença do aparelho |
| `/api/webhooks/mercadopago` | POST | confirmação automática do MP |
| `/api/admin/orders` | GET | lista pedidos (Bearer `ADMIN_TOKEN`) |
| `/api/admin/orders/:id/confirm` | POST | confirma Pix manual e libera |
| `/api/admin/orders/:id` | DELETE | exclui pedido |
| `/api/admin/licenses` | POST | gera licença manual (device + days) |
| `/api/admin/license?device=...` | GET | token de licença de um aparelho |

## Secrets e configuração

```bash
cd worker
wrangler secret put ADMIN_TOKEN          # chave do painel (também em ~/.config/verion_chat_admin)
wrangler secret put LICENSE_PRIVATE_KEY # JWK da chave ECDSA P-256 (~/.config/verion_license_key.json)
wrangler secret put ASSET_KEY           # chave AES (base64) dos assets (~/.config/verion_asset_key)
wrangler secret put PIX_KEY             # chave Pix (aleatória, e-mail ou telefone) — Pix direto
# opcionais:
wrangler secret put PIX_MERCHANT_NAME   # padrão VERION
wrangler secret put PIX_MERCHANT_CITY   # padrão SAO PAULO
wrangler secret put MP_ACCESS_TOKEN     # ativa o Pix automático via Mercado Pago
wrangler secret put MP_PAYER_EMAIL      # e-mail do pagador exigido pela API do MP
```

Chave pública de verificação: `~/.config/verion_license_pub` (embutida em `LicenseManager.java`).

### Publicar mudanças

```bash
# Worker (só quando mexer em worker/)
cd worker && wrangler deploy

# Site (Cloudflare Pages)
cd .. && wrangler pages deploy docs --project-name verion-assistencia-oficial --branch main
```

Variáveis necessárias: `CLOUDFLARE_API_TOKEN` e `CLOUDFLARE_ACCOUNT_ID` (arquivos em `~/.config/`).

## Gerar o APK

Fontes em `/tmp/opencode/frp/apk` (build: `bash build.sh` → `FRP-MotoG05.apk`, publicar como asset da release `app-v3`).

- `src/com/mtkfrp/app/LicenseManager.java`: código do aparelho, verificação ECDSA, assinatura do APK, busca da licença.
- `prep_assets.py`: cifra preloader e DA com a chave de `~/.config/verion_asset_key`.
- `MainActivity.java`: tela de ativação, polling de licença, entrada no app só com licença válida.

## Painel administrativo

`https://verion-assistencia-oficial.pages.dev/admin.html` — chave `ADMIN_TOKEN` (`~/.config/verion_chat_admin`).

- **Conversas**: chat ao vivo com os visitantes.
- **Pedidos**: pedidos pendentes e pagos, confirmar Pix manual, excluir pedido e gerar licença manual.

## Checklist

- [ ] Configurar `PIX_KEY` (ou `MP_ACCESS_TOKEN`) antes de divulgar o checkout
- [ ] Conferir `~/.config/verion_chat_admin` antes de divulgar o painel
- [ ] Trocar `canonical`/`og:url` e `sitemap.xml` se usar domínio próprio
