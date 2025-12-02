# Asaas MCP Server

Servidor MCP que gera ferramentas dinamicamente a partir do OpenAPI do Asaas e executa chamadas reais via STDIO/JSON-RPC.

## Requisitos
- Node.js 24+
- `SANDBOX_API_KEY` ou `ASAAS_API_KEY` no `.env` (sandbox por padrão).

## Uso
```bash
npm run dev
```

Exemplos de mensagens JSON-RPC (linha única):
- Listar ferramentas:
  ```json
  {"id":1,"method":"list_tools"}
  ```
- Chamar ferramenta (ex. listar clientes):
  ```json
  {"id":2,"method":"call_tool","params":{"name":"asaas_customer_list-customers","arguments":{"query":{"limit":1}}}}
  ```

## Variáveis de ambiente
- `ASAAS_ENV`: `sandbox` (default) ou `production`.
- `ASAAS_BASE_URL`: override do baseUrl.
- `ASAAS_API_KEY` / `SANDBOX_API_KEY`: token de acesso (header `access_token`).
- `ASAAS_TIMEOUT_MS`: timeout das requisições (default 10000).
- `ASAAS_RETRY_ATTEMPTS`, `ASAAS_RETRY_BACKOFF_MS`, `ASAAS_RETRY_MAX_BACKOFF_MS`: política de retry (429/erros de rede).
- `ASAAS_SPEC_PATH`: usa um OpenAPI local em vez de baixar.
- `ASAAS_SPEC_CACHE_ONLY`: se `true`, não faz requisições HEAD/GET; usa apenas o cache local (falha se o cache não existir).
- `ASAAS_LOG=debug`: logs de inicialização/execução no stderr (útil para depurar handshake no Codex).
- `ASAAS_LOG_FILE=/tmp/asaas-mcp.log`: opcional, espelha logs em arquivo para depuração offline.
- `ASAAS_TOOL_LIMIT`: opcional, número máximo de ferramentas retornadas em `tools/list` (útil para testar handshake com payload menor).
- `ASAAS_TOOL_FILTER`: opcional, lista de substrings separadas por vírgula para filtrar ferramentas por nome (case-insensitive).
- `ASAAS_SCHEMA_MINIMAL`: se `true`, schemas das tools ficam `{type:object}` para reduzir payload.
- `ASAAS_LSP_FRAMING`: se `true`, usa framing com `Content-Length` (estilo LSP/MCP). Por padrão usa JSON por linha (`\n`).

## OpenAPI dinâmico
- Fonte oficial: `https://www.asaas.com/openApi/document?version=3&languageCode=en-US`.
- Cache em `cache/asaas-openapi.json` + meta (`etag`, `lastModified`, `sha256`). No start tenta `If-None-Match/If-Modified-Since`; se mudar, baixa e regenera ferramentas automaticamente.
- Use `ASAAS_SPEC_CACHE_ONLY=true` para rodar offline/sem checagem remota (requer cache pré-existente) ou `ASAAS_SPEC_PATH` para um arquivo local.

## Convenções
- Nome das ferramentas: `asaas_<tag>_<operationId>` (ex.: `asaas_customer_list-customers`).
- Schemas de entrada agrupam `path`, `query` e `body` conforme o spec.
- User-Agent padrão: `asaas-mcp/<versão>`.

## Scripts
- `npm run setup` — instala deps
- `npm run fmt` — Prettier
- `npm run lint` — ESLint
- `npm test` — Vitest
- `npm run dev` — inicia o servidor MCP (STDIO/JSON-RPC)

## Pendências / ideias
- Resolver alertas moderados do `npm audit`.
- Opcional: resolver `$ref` do OpenAPI para enriquecer schemas de ferramentas.
- Adicionar testes integrados reais (executar só se `SANDBOX_API_KEY` estiver set).  
testador de mcp: npx @modelcontextprotocol/inspector node_modules/.bin/tsx src/server.ts
