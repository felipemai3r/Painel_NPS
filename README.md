# Painel NPS Geral — página (somente leitura)

Página estática (HTML + CSS + JS puros, sem build) que mostra o **Diagnóstico por Cliente — NPS, Causas e Ações** no padrão visual Arrow. Consome o JSON da seção 4 de `docs/CONTRATO_DADOS.md`.

```
web/
├── index.html              página (tela de acesso, painel, legenda)
├── config.js               API_URL e demais ajustes — nunca o token
├── assets/
│   ├── painel.css          camada da página (só tokens Arrow)
│   ├── painel.js           dados, filtros, tabela, CSV, legenda
│   └── arrow/              DNA Arrow copiada do skill (arrow-style.css + tokens/*.css)
├── dados/exemplo.json      base de migração no formato do contrato (modo demonstração)
└── tools/gerar_exemplo.py  gera o exemplo.json a partir de dados/casos_migracao_html.csv (+ lista `motivos` de categorias/motivos_sense.csv)
```

## Testar em modo demonstração

```bash
cd web
python3 -m http.server 8000
# abra http://localhost:8000/            (API_URL vazio → demonstração)
# ou  http://localhost:8000/?demo=1      (força demonstração mesmo com API_URL)
```

Abrir o `index.html` direto (`file://`) não funciona: o navegador bloqueia a leitura do `exemplo.json`. A página avisa isso na tela.

Para regenerar o exemplo (da raiz do projeto):

```bash
python3 web/tools/gerar_exemplo.py
# 423 linhas lidas · 71 excluídas pela regra de planos · 352 casos gravados
```

## Configurar a API

Edite `config.js`:

```js
window.PAINEL_CONFIG = {
  API_URL: "https://SEU-N8N/webhook/nps/dados",
  DEMO_URL: "dados/exemplo.json",
  JIRA_BASE: "https://effecti.atlassian.net/browse/",
  TIMEOUT_MS: 30000
};
```

A página faz `GET API_URL` com o header `X-Painel-Token: <token>`.

**Token**
- Pedido na tela de acesso e guardado no `localStorage` deste navegador. O botão **Sair** apaga.
- Também dá para mandar um link já autenticado: `https://…/painel/#token=XYZ`. A página lê o token, guarda e **limpa o endereço** na hora. O fragmento `#` não vai para o servidor nem para o `Referer`.
- Nunca coloque o token no `config.js` nem no repositório.

**Respostas tratadas**
| Situação | O que a página faz |
|---|---|
| `401`/`403` | Apaga o token salvo e volta para a tela de acesso com “Token inválido”. |
| Sem resposta / CORS bloqueado | Mensagem de conexão/CORS com “Tentar de novo” e “Sair”. |
| Corpo vazio, JSON inválido ou sem `casos` | Mensagem de formato inesperado. |
| `casos: []` | Painel aberto com estado vazio. |
| Demora > `TIMEOUT_MS` | Mensagem de tempo esgotado. |

A página aceita a resposta embrulhada pelo n8n (`[ {…} ]` ou `{ "json": {…} }`).

### CORS no n8n

O header `X-Painel-Token` faz o navegador mandar um **preflight `OPTIONS`** antes do `GET`. O webhook precisa responder aos dois com:

```
Access-Control-Allow-Origin:  https://<org>.github.io      (a origem exata do Pages, sem barra final)
Access-Control-Allow-Methods: GET, OPTIONS
Access-Control-Allow-Headers: X-Painel-Token, Accept
```

No nó **Webhook** do n8n, use a opção *Allowed Origins (CORS)* com a origem do Pages (o n8n responde o preflight sozinho). Se a resposta sair por um nó *Respond to Webhook*, inclua os mesmos headers nele. Não use `*` junto com credenciais; a página envia `credentials: 'omit'`.

## Publicar no GitHub Pages

1. Copie o conteúdo de `web/` para o repositório (na raiz ou numa pasta `docs/`).
2. *Settings → Pages → Build and deployment*: “Deploy from a branch”, branch `main`, pasta `/ (root)` ou `/docs`.
3. Ajuste `API_URL` no `config.js` e libere a origem `https://<org>.github.io` no CORS do webhook.
4. O `<meta name="robots" content="noindex">` evita indexação, mas o Pages é público: a proteção dos dados é o token na API. O `exemplo.json` contém dados reais de clientes — avalie **não publicá-lo** (sem ele, o modo demonstração mostra a mensagem de erro).

### Servir pelo próprio n8n (teste)

Um webhook pode devolver o `index.html` com *Respond to Webhook → Text* e `Content-Type: text/html`. Como a página usa arquivos relativos (`assets/…`, `config.js`), adicione `<base href="https://<org>.github.io/<repo>/">` no `<head>` para que ela busque os arquivos no Pages, ou sirva cada arquivo por um webhook próprio.

## O que a página faz

- **Cabeçalho:** data de atualização de cada fonte (`fonte_atualizada_em`: slack, jira, sensedata), Legenda, Exportar CSV (casos filtrados, na ordem da tabela, `;` + BOM UTF-8), Imprimir/PDF (A4 paisagem), recarregar, tema claro/escuro, Sair.
- **Filtros** (recalculam na hora, sem nova chamada): período com atalhos de mês gerados a partir dos dados; categoria NPS (padrão = detratores + neutros; clicar de novo no ativo volta ao padrão); busca (cliente, código, comentário, card Jira); categoria de motivo; status SenseData; CS responsável; tipo de cliente; plano; com/sem Jira. Visão inicial = mês corrente até hoje; se vazio, último mês com dados. **Limpar** = período completo dos dados.
- **Faixa de totais:** casos (com divisão por categoria), nota média, MRR em risco, casos com card no Jira, distribuição por status SenseData (clicável) e “Exibindo X de Y casos”.
- **Seção 1:** tabela com cabeçalho fixo, duas primeiras colunas fixas (≥ 900 px), barra de rolagem superior sincronizada, ordenação por coluna, textos longos com “Ver mais” (ou o seletor “Textos completos”), link “Ver no Slack” quando há `slack_link`, cards Jira com link/status/tickets associados/causa raiz, selo “sugerida” na categoria, origem (migração/agente) e confiança.
- **Seção 2 — Dúvidas dos Clientes no Disputar (Movidesk):** com `disputar: null` mostra o estado vazio explicando que a fonte não está conectada. A estrutura (KPIs, ranking por assunto, tabela com “Mostrar mais”) já está pronta e respeita só o filtro de período. Formato aceito, **provisório** até o contrato fechar:

  ```json
  "disputar": { "tickets": [ { "data": "2026-11-10", "assunto": "3.2.19 Adicionar licitação", "codigo": "11812",
                               "cliente": "…", "resumo": "…", "ticket": "123456", "status": "Resolvido", "link": "https://…" } ] }
  ```
  (também aceita a lista direto em `disputar`; `organizacao`, `descricao`, `protocolo`/`id` e `data_abertura`/`criado_em` são lidos como sinônimos).

- **Motivos do SenseData (contrato v2.2):** lê `motivo_sense`, `tag_cs` e `concorda_cs` de cada caso e `motivos: [{ id, nome, grupo_id }]` na raiz (o grupo é traduzido pelo `id` de `categorias`). Mostra a coluna "Motivo (SenseData)" na tabela (motivo do agente, tag do CS e o selo concorda/diverge), o KPI "Agente × CS" (% de concordância entre os casos que têm os dois; "—" quando nenhum tem) e o bloco "Motivos do SenseData" com o ranking dos motivos dos casos filtrados (respeita todos os filtros, inclusive categoria de motivo). Sem os campos novos (dados antigos ou `exemplo.json` da migração), os blocos mostram estado vazio, sem erro. O CSV exportado ganha `motivo_sense`, `tag_cs` e `concorda_cs`.

- **Legenda:** `<dialog>` modal (Esc, botão fechar, clique fora), seções recolhíveis com as regras da seção 2 do contrato, a regra de planos e o total excluído vindos do JSON e a lista de categorias.

## Notas de implementação

- Visual: só tokens semânticos do Arrow (`--color-*`, `--space-*`, `--shape-*`, `--type-*`, `--elevation-*`, `--motion-*`). Componentes Arrow reproduzidos pelas classes do `arrow-style.css` (`arrow-btn`, `arrow-iconbtn`, `arrow-badge`, `arrow-input`, `arrow-switch`). Inter via Google Fonts. Tema escuro pelo `[data-theme="dark"]` do próprio Arrow; a escolha fica no `localStorage`.
- Ícones: SVG inline com os nomes do acervo Arrow (os SVGs originais não vêm no skill; os traços foram redesenhados no mesmo estilo).
- Datas `AAAA-MM-DD` são comparadas como texto, sem `new Date()`, para não sofrer com fuso.
- Todo dado externo é escapado antes de ir para o HTML; links externos só com `https://`.
