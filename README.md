# VERION — site institucional (V1)

Site estático da assistência técnica **VERION**. Sem frameworks, sem build: HTML + CSS + JS puro, responsivo (celular, tablet, desktop) e com identidade azul-marinho.

## Estrutura

```
VERION/
├── docs/                  # site publicado (Cloudflare Pages / GitHub Pages)
│   ├── index.html         # página única: hero, serviços, processo, diferenciais, depoimentos, FAQ, contato
│   ├── style.css          # tema azul-marinho, animações e responsividade
│   ├── site.js            # CONFIG de contato + menu mobile, reveal, contadores, FAQ
│   ├── 404.html
│   ├── manifest.webmanifest
│   ├── _headers           # CSP e cache (Cloudflare Pages)
│   ├── robots.txt · sitemap.xml
│   └── assets/            # ícones, logo, imagem OpenGraph
└── README.md
```

## Personalizar contato

Tudo fica em `docs/site.js`, no bloco `CONFIG`:

```js
whatsapp: "5500000000000",           // 55 + DDD + número, só dígitos
whatsappMessage: "Olá! Vim pelo site...",
email: "contato@verion.com.br",
hours: "Seg a Sex, 9h–18h · Sáb, 9h–13h",
address: "Atendimento presencial e por envio",
```

Depois de editar, publique de novo. Nenhum outro arquivo precisa mudar.

## Rodar localmente

```bash
cd docs
python3 -m http.server 8080
# http://localhost:8080
```

## Publicação

- **GitHub**: `mooNXy7/VERION` (branch `main`, site na pasta `docs/`).
- **Cloudflare Pages**: projeto `verion`, output directory `docs`, build command vazio.
- **GitHub Pages**: Settings → Pages → branch `main`, pasta `/docs`.

## Checklist antes de divulgar

- [ ] Trocar `whatsapp` e `email` em `docs/site.js`
- [ ] Ajustar `hours` e `address`
- [ ] Opcional: adicionar Instagram em `CONFIG.instagram` e no rodapé
- [ ] Trocar `og:url`/`canonical` e `sitemap.xml` se usar domínio próprio
