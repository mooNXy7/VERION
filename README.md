# VERION — site + chat (V2)

Site estático da **VERION** (remoção de FRP para celulares Motorola) com **chat em tempo real** próprio, rodando em Cloudflare Pages + Cloudflare Workers (Durable Objects).

- Site: https://verion-assistencia-oficial.pages.dev/
- Espelho (GitHub Pages): https://moonxy7.github.io/VERION/
- Repositório: https://github.com/mooNXy7/VERION

## Estrutura

```
VERION/
├── docs/                    # site publicado (Cloudflare Pages)
│   ├── index.html           # landing FRP-only: hero, serviço, processo, diferenciais, avaliações, FAQ, CTA
│   ├── style.css            # tema azul-marinho + responsividade + widget de chat
│   ├── site.js              # CONFIG (horário/endereço/URL do chat), menu, reveal, contadores, FAQ
│   ├── chat.js              # widget de chat do visitante (WebSocket)
│   ├── admin.html · admin.js# painel de atendimento (não linkado no site; noindex)
│   ├── _headers             # CSP (inclui wss do Worker) e cache
│   ├── 404.html · manifest.webmanifest · robots.txt · sitemap.xml
│   └── assets/              # ícones, logo, OpenGraph
└── worker/                  # Cloudflare Worker do chat
    ├── wrangler.toml        # Durable Object ChatRoom (SQLite, plano free)
    └── src/index.js         # protocolo WebSocket + persistência das conversas
```

## Como o chat funciona

1. O visitante abre o widget no canto inferior direito, informa o nome e conversa.
2. Cada conversa tem um id salvo no navegador (`localStorage`); o histórico fica no Durable Object (`conv:<id>`), então sobrevive a recarregamentos e reconexões.
3. O atendente abre **https://verion-assistencia-oficial.pages.dev/admin.html**, digita a chave de acesso e vê a lista de conversas + mensagens ao vivo, podendo responder pelo painel. O visitante recebe na hora.
4. A chave admin é um segredo do Worker (`ADMIN_TOKEN`), guardada localmente em `~/.config/verion_chat_admin` — não fica no repositório.

Worker: `https://verion-chat.monteirodelima077.workers.dev` (WebSocket em `/api/ws`).

### Publicar mudanças

```bash
# Worker (só quando mexer em worker/)
cd worker
wrangler deploy

# Site (Cloudflare Pages)
cd ..
wrangler pages deploy docs --project-name verion-assistencia-oficial --branch main
```

Variáveis necessárias: `CLOUDFLARE_API_TOKEN` e `CLOUDFLARE_ACCOUNT_ID` (arquivos em `~/.config/`).

## Personalizar textos

- Horário e endereço: bloco `CONFIG` em `docs/site.js`.
- Endereço do WebSocket: `chatWs` no mesmo `CONFIG` (e `WS_URL` em `docs/admin.js` e `docs/chat.js`).
- Preços/prazos: não há valores fixos no site; tudo é combinado pelo chat.

## Checklist

- [ ] Ajustar `hours` e `address` em `docs/site.js` se mudar o atendimento
- [ ] Conferir a chave admin antes de divulgar o painel
- [ ] Trocar `canonical`/`og:url` e `sitemap.xml` se usar domínio próprio
