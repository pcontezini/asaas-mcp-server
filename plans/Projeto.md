# Objetivo
- Implementar um servidor MCP em Node.js 24+ que expose ferramentas cobrindo os 142 endpoints da API Asaas (OpenAPI 3.0.0) permitindo que um LLM execute chamadas completas, com suporte a autenticacao, paginacao, tratamento padrao de respostas/erros, limites de uso e webhooks.

# Fontes consultadas
- Briefing local `plans/Briefing.md`.
- Documentacao Asaas (reference + guides) via https://docs.asaas.com, incluindo:
  - Getting started (urls sandbox/producao).
  - Authentication (uso de API key, sandbox por padrao).
  - HTTP response codes (200 sucesso, 4xx dados/credenciais, 429 rate limit, 500 interno).
  - Listing and Pagination (limit 1-100, default 10; offset 0-based; totalCount/hasMore no corpo).
  - API limits (RateLimit-Limit/Remaining/Reset nos headers; quota 25k requisicoes por conta a cada 12h).
  - Webhooks guide (POST para url configurada; pode criar/gerir via API).
- OpenAPI oficial: https://www.asaas.com/openApi/document?version=3&languageCode=en-US (servers: sandbox https://api-sandbox.asaas.com e producao https://api.asaas.com; securityScheme Authorization -> header `access_token`; 32 tags, 142 paths).

# Premissas da API
- Ambientes: sandbox para testes; producao apos troca do baseUrl.
- Auth: header `access_token` em todas as chamadas; nenhuma outra scheme exigida.
- Paginacao: params `limit` (1-100, default 10) e `offset` (0-based); corpo de lista tem `object: list`, `hasMore`, `totalCount`, `limit`, `offset`, `data`.
- Erros e limites: codigos padrao 400/401/403/404/429/500; headers RateLimit-Limit/Remaining/Reset; quota 12h 25k.
- Webhooks: eventos enviados via POST; endpoints /v3/webhooks, /v3/webhooks/{id}, /v3/webhooks/{id}/removeBackoff para gerenciar e limpar backoff.
- Principais dominios (tags OpenAPI): Customer, Payment, Payment Document, Installment, Subscription, Payment Link, Checkout, Credit Card, Anticipation, Payment Refund, Chargeback, Payment Split, Escrow Account, Notification, Credit Bureau Report, Payment Dunning, Invoice, Fiscal Info, Pix, Pix Transaction, Recurring Pix, Transfer, Bill, Mobile Phone Recharge, Financial Transaction, Finance, Account info, Webhook, Subaccount, Account Document, Sandbox Actions.

# Arquitetura proposta do MCP
- Stack e estrutura: Node 24+, projeto em `src/` com camadas `src/lib/http` (cliente), `src/lib/auth`, `src/lib/pagination`, `src/lib/errors`, `src/tools` (registracao dinamica a partir do OpenAPI), reutilizaveis em `src/common`. Tests espelhados em `tests/`.
- Config: carregar baseUrl (sandbox/prod), apiKey, timeouts e retry/backoff via env (ex.: ASAAS_API_KEY, ASAAS_BASE_URL) e permitir override por argumento do tool.
- Cliente HTTP: usar fetch nativo ou axios com interceptors; adicionar headers padrao (accept/content-type json, access_token); anexar user-agent identificando MCP; tratar 429 com retry exponencial opcional e surface de RateLimit-Remaining/Reset.
- Geracao de ferramentas: parser do OpenAPI para registrar uma ferramenta por operacao (142) usando tags para agrupamento; nomes de ferramenta claros (ex.: `asaas_customer_create`, `asaas_payment_list`), schema de input derivado de params + requestBody; validacao de obrigatorios e enums; execucao via cliente HTTP.
- Respostas: normalizar sucesso retornando objeto JSON bruto + metadados (status, headers relevantes, paginacao); erros convertidos para estrutura padronizada (status, message, details, requestId se presente).
- Paginacao: helper que aceita `limit/offset` e, opcionalmente, `all=true` para iterar ate `hasMore` acumulando `data`; respeitar limites de requests e superficie de progresso.
- Webhooks: ferramentas para criar/listar/atualizar/apagar webhooks e remover backoff; documentar campos de eventos suportados; opcionalmente helper para validar assinatura se cabivel (avaliar se ha header especifico na doc).
- Sandbox actions: ferramentas segregadas para recursos exclusivos do sandbox (tag Sandbox Actions).
- Observabilidade/seguranca: logs estruturados sem vazar tokens; mascarar campos sensiveis; tratar timeouts e conexoes; bloquear input potencialmente perigoso (evitar comandos arbitrarios).
- CLI/Make: adicionar Makefile/Taskfile com targets setup/fmt/lint/test/dev; npm scripts equivalentes.

# Plano de execucao (alto nivel)
1) Preparar base do repo
   - Criar package.json, Makefile, eslint/prettier configs, scripts (setup/fmt/lint/test/dev).
   - Definir estrutura de pastas conforme guia (src/common|lib|tools, tests/, plans/).
2) Cliente HTTP e configuracao
   - Implementar loader de env/config (baseUrl, apiKey, timeout, retries).
   - Construir wrapper HTTP com headers, serializacao, controle de erro/429/500 e logging minimo.
3) Parser OpenAPI e registry de ferramentas
   - Baixar/embeber o spec (caching local) e montar gerador que cria metadata de cada operacao (nome, metodo, path, params, schema do body).
   - Registrar ferramentas dinamicamente no MCP com schemas JSON compatíveis.
4) Features transversais
   - Paginacao: util com `limit/offset` e opcao de agregacao `all`.
   - Tratamento de erros: mapear status codes e mensagens padrao; incluir RateLimit headers.
   - Suporte a escolha de ambiente (switch dinamico sandbox/prod).
5) Cobertura por dominio
   - Implementar ferramentas por tag (Customer, Payment, Pix, Transfer, etc.), priorizando CRUD principais, pagamentos, transacoes Pix, e gestao financeira.
   - Validar campos obrigatorios e formatos (cpf/cnpj, emails, datas ISO).
6) Webhooks
   - Ferramentas para criar/listar/atualizar/deletar webhooks e remover backoff.
   - Documentar configuracao de URL e eventos; opcional helper de replay se existir no spec.
7) Qualidade e testes
   - Testes unitarios para cliente HTTP, parser do spec e paginacao.
   - Testes integrados condicionais com sandbox (executados apenas com env habilitado).
   - Lint/fmt no CI e pre-commit.
8) Documentacao e DX
   - README/ docs breves sobre setup, configuracao de ambiente, exemplos de chamadas de ferramentas.
   - Comentarios curtos apenas onde necessario para esclarecer fluxos nao triviais.

# Riscos e mitigacao
- Volume de endpoints: usar geracao automatica a partir do OpenAPI para evitar divergencias.
- Rate limit/quota: expor headers de limite e opcao de retry/backoff configuravel.
- Divergencias sandbox vs prod: permitir baseUrl dinamico e documentar endpoints exclusivos do sandbox.
- Campos sensiveis: garantir redacao de tokens em logs e nao persistir respostas contendo dados delicados.

# Entradas pendentes
- API key de sandbox para testes automatizados.
- Confirmacao se ha cabecalhos de assinatura de webhook a validar (nao consta no spec atual).
