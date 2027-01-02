# VERION — site + chat + aluguel do app (V4)

Aluguel do aplicativo **VERION** de remoção de FRP para celulares Motorola: o cliente baixa o app no celular auxiliar, aluga uma licença por Pix e desbloqueia o aparelho bloqueado usando **outro celular + cabo OTG**.

- Site: https://verion-assistencia-oficial.pages.dev/
- Espelho (GitHub Pages): https://moonxy7.github.io/VERION/
- Repositório: https://github.com/mooNXy7/VERION
- API + chat (Worker): https://verion-chat.monteirodelima077.workers.dev

## Estrutura

```
VERION/
├── docs/                      # site publicado (Cloudflare Pages)
│   ├── index.html             # landing V4: header liquid-glass, hero 3D, o app, passo a passo, planos, avaliações, FAQ, termos, checkout
│   ├── style.css              # tema azul-marinho, header flutuante, modais, 3D/reveal, planos, chat, responsivo
│   ├── i18n.js                # textos do site em pt-BR / en / es + detecção e troca de idioma
│   ├── site.js                # CONFIG (apiBase/chatWs), bolha do menu, ações 3D, boas-vindas, termos, settings, checkout Pix
│   ├── chat.js                # widget de chat do visitante (WebSocket) com textos traduzidos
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
   - **Heartbeat**: com o app aberto, a cada 30 s ele consulta `/api/license`; se a licença for revogada ou expirada no servidor, corta a operação na hora, apaga os assets decifrados e volta para a ativação. Sem internet, segue pelo token assinado até o `exp`.
   - **Início manual (v3.2)**: o app não dispara mais a remoção ao abrir, ao conectar USB ou após erro; só começa com o botão “Iniciar remoção de FRP”. O botão “Salvar log” foi removido (o log continua visível na tela e o motor Python é o mesmo).
   - **Interface escura (v3.3)**: tela de ativação e tela de operação em preto/azul-escuro com fundo próprio, marca 3D, cartões e botões desenhados no app. Header com logo, nome e menu de três traços que abre as **Configurações**: idioma (português, inglês, espanhol), termos de uso completos, modo de licença em uso (24h / 7 dias / 30 dias), data de ativação, vencimento e cronômetro em tempo real do restante da licença.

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
| `/api/admin/licenses` | GET | lista licenças emitidas (ativas e expiradas) |
| `/api/admin/licenses` | POST | gera licença manual (device + days) |
| `/api/admin/licenses/expire` | POST | revoga a licença de um aparelho (cancela assinatura) |
| `/api/admin/license?device=...` | GET | token de licença de um aparelho |

## Site V4 — melhorias visuais

- **Header flutuante liquid-glass** em pílula, com bolha deslizante que acompanha o item ativo/hover, botão de configurações e menu mobile.
- **Ícone próprio** (tile azul-marinho com o V em gradiente), favicon SVG, ícones PWA/Apple e imagem OpenGraph 1200×630.
- **3D e animações progressivas**: celular do hero com inclinação por paralaxe, órbitas animadas e três estados clicáveis (Ativação → Conexão OTG → Remoção); cartões com tilt 3D; reveals com variações (fade, lateral e escala); barra de progresso de leitura.
- **Conteúdo enxuto**, textos mais diretos e seleção de texto sem o azul padrão.
- **Termos e responsabilidade**: seção própria + modal completo, pop-up de boas-vindas na primeira visita (com escolha de idioma e link dos termos) e aceite salvo em `localStorage` (`verion_terms_ok_v1`).
- **Idiomas**: português (pt-BR), inglês e espanhol — detecção automática pelo navegador, troca pelo painel de configurações ou pelo pop-up, persistência em `localStorage` (`verion_lang`) e atualização instantânea de todo o site, do checkout e do chat.

## Painel administrativo (`/admin.html`)

- **Conversas**: chat do site ao vivo, histórico salvo no `ChatRoom`, aviso sonoro e notificações.
- **Pedidos**: busca e filtros (Todos / Pendentes / Pagos / Revogados), detalhes completos (cliente, código do aparelho, plano, valor, modo Pix, datas, licença), confirmar pagamento manual, copiar código do aparelho, excluir pedido e **cancelar assinatura / revogar licença**.
- **Licenças**: lista de todas as licenças no servidor com dias restantes, detalhes, revogação em um clique e formulário de licença manual (device + dias).
- Revogar apaga `license:<device>` no `StoreRoom`, marca os pedidos pagos do aparelho com `revokedAt` e o app bloqueia em até 30 s pelo heartbeat.

### Segurança

- Painel aceita só as origens permitidas (`ALLOWED_ORIGINS`, padrão `https://verion-assistencia-oficial.pages.dev` e `https://moonxy7.github.io`); token do admin comparado em tempo constante.
- Webhook e polling do Mercado Pago só confirmam pagamento `approved`, método `pix`, `external_reference` igual ao pedido e **valor exato** do pedido (`mpPaymentMatches`).
- `POST /api/orders` com limite de 30 pedidos/hora por IP e no máximo 3 pedidos pendentes por aparelho em 30 min.
- Chat: id de conversa com 128 bits aleatórios, limite de 25 mensagens/10 s por visitante, máximo 1500 conversas, texto limitado a 2000 caracteres, tudo escapado no painel.
- Site com CSP sem inline script (`script-src 'self'`), `object-src 'none'`, HSTS, `X-Frame-Options: DENY`, `no-store` no painel.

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

## Checklist

- [ ] Configurar `PIX_KEY` (ou `MP_ACCESS_TOKEN`) antes de divulgar o checkout
- [ ] Conferir `~/.config/verion_chat_admin` antes de divulgar o painel
- [ ] Trocar `canonical`/`og:url` e `sitemap.xml` se usar domínio próprio
