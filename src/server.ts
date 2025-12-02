import { stdin as input, stdout as output, stderr } from "node:process";
import { join } from "node:path";
import { stat } from "node:fs/promises";
import { appendFileSync } from "node:fs";
import { loadConfig } from "./lib/config.js";
import { loadSpec } from "./lib/spec_manager.js";
import { DEFAULTS as SPEC_DEFAULTS } from "./lib/spec_manager.js";
import { HttpClient } from "./lib/http_client.js";
import { buildToolsFromSpec, type Tool } from "./tools/tool_registry.js";

type JsonRpcRequest = {
  id: string | number | null;
  method: string;
  params?: Record<string, unknown>;
};

type JsonRpcResponse = {
  id: string | number | null;
  jsonrpc?: "2.0";
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
};

const shouldLog = () =>
  (process.env.ASAAS_LOG ?? "").toLowerCase() === "debug" ||
  (process.env.DEBUG ?? "").toLowerCase().includes("asaas");

// Default to line-delimited JSON; can force LSP framing with ASAAS_LSP_FRAMING=true.
let useLspFraming =
  (process.env.ASAAS_LSP_FRAMING ?? "").toLowerCase() === "true";

const log = (...args: unknown[]) => {
  if (shouldLog()) {
    const line = `[asaas-mcp] ${args.map(String).join(" ")}\n`;
    stderr.write(line);
    const file = process.env.ASAAS_LOG_FILE;
    if (file) {
      try {
        appendFileSync(file, line);
      } catch (_err) {
        // ignore file log errors
      }
    }
  }
};

const writeMessage = (msg: JsonRpcResponse) => {
  const payload = { jsonrpc: "2.0", ...msg };
  const json = JSON.stringify(payload);
  log("Sending", json.slice(0, 200));
  if (useLspFraming) {
    const bytes = Buffer.from(json, "utf8");
    const header = Buffer.from(
      `Content-Length: ${bytes.length}\r\nContent-Type: application/json\r\n\r\n`,
      "utf8",
    );
    output.write(Buffer.concat([header, bytes, Buffer.from("\r\n", "utf8")]));
  } else {
    output.write(`${json}\n`);
  }
};

const sendError = (id: string | number | null, code: number, message: string, data?: unknown) => {
  writeMessage({ id, error: { code, message, data } });
};

const main = async () => {
  log("Booting server");
  process.on("exit", (code) => log("Process exit", code));
  process.on("uncaughtException", (err) => log("Uncaught exception", err));
  process.on("unhandledRejection", (reason) => log("Unhandled rejection", reason));

  const config = loadConfig({ apiKeyRequired: true });
  const cacheFlag = (process.env.ASAAS_SPEC_CACHE_ONLY ?? "").toLowerCase();
  let cacheOnly = cacheFlag === "true";
  const specPath = join(SPEC_DEFAULTS.cacheDir, SPEC_DEFAULTS.specFilename);
  if (!cacheOnly) {
    try {
      await stat(specPath);
      cacheOnly = true; // prefer cache if available to avoid network timeouts
    } catch (_err) {
      cacheOnly = false;
    }
  }

  const spec = await loadSpec({
    cacheOnly,
  });
  log(`Spec loaded from ${spec.path} (cacheOnly=${cacheOnly}, fromCache=${spec.fromCache})`);
  const client = new HttpClient(config);
  let tools = buildToolsFromSpec(spec.spec, client);

  const toolLimitEnv = process.env.ASAAS_TOOL_LIMIT;
  const toolFilterEnv = process.env.ASAAS_TOOL_FILTER;
  if (toolFilterEnv) {
    const filters = toolFilterEnv
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    if (filters.length) {
      tools = tools.filter((t) =>
        filters.some((f) => t.name.toLowerCase().includes(f)),
      );
    }
  }
  if (toolLimitEnv) {
    const limit = Number.parseInt(toolLimitEnv, 10);
    if (Number.isFinite(limit) && limit > 0) {
      tools = tools.slice(0, limit);
    }
  }

  log(`Tools built: ${tools.length}`);

  const toolMap = new Map<string, Tool>();
  tools.forEach((t) => toolMap.set(t.name, t));

  let buffer = Buffer.alloc(0);
  input.resume(); // keep process alive while stream open

  input.on("end", () => log("stdin end"));
  input.on("close", () => log("stdin close"));
  input.on("error", (err) => log("stdin error", err));
  output.on("error", (err) => log("stdout error", err));
  process.on("SIGPIPE", () => log("Received SIGPIPE (stdout closed)"));

  // Keep event loop alive for debugging; interval cleared on exit automatically.
  const keepAlive = setInterval(() => {}, 1 << 30);

  input.on("data", async (chunk: Buffer) => {
    buffer = Buffer.concat([buffer, chunk]);

    const processMessage = async (body: string) => {
      let req: JsonRpcRequest;
      try {
        req = JSON.parse(body);
      } catch (err: unknown) {
        sendError(null, -32700, "Parse error", { body, err: String(err) });
        return;
      }

      const { id, method, params } = req;
      log("Received method", method);

      if (method === "initialize") {
        // Echo back protocol version if provided; otherwise default to DRAFT-2025-v3.
        const requestedVersion =
          (params as any)?.protocolVersion ?? "DRAFT-2025-v3";
        writeMessage({
          id,
          result: {
            protocolVersion: requestedVersion,
            serverInfo: { name: "asaas-mcp", version: "0.1.0" },
            capabilities: {
              tools: { listChanged: false },
            },
          },
        });
        return;
      }

      // Notifications we ignore
      if (id === null || id === undefined) {
        return;
      }

      if (method === "list_tools" || method === "tools/list") {
        try {
          const buildInputSchema = (tool: Tool) => {
            const properties: Record<string, unknown> = {};
            const required: string[] = [];

            if (tool.operation.pathParams.length) {
              properties.path = { type: "object", additionalProperties: true };
              required.push("path");
            }

            if (tool.operation.queryParams.length) {
              properties.query = { type: "object", additionalProperties: true };
            }

            if (tool.operation.requestBodyRequired || tool.operation.inputSchema.properties?.body) {
              properties.body = { type: "object", additionalProperties: true };
              if (tool.operation.requestBodyRequired) {
                required.push("body");
              }
            }

            return {
              type: "object",
              properties,
              required: required.length ? required : undefined,
              additionalProperties: true,
            };
          };

          const list = tools.map((t) => ({
            name: t.name,
            description: t.description,
            inputSchema: buildInputSchema(t),
            outputSchema: { type: "object", additionalProperties: true },
          }));
          writeMessage({ id, result: { tools: list } });
          log(`Listed tools (${tools.length})`);
        } catch (err: unknown) {
          sendError(id, -32001, "Failed to list tools", err);
          log("Error listing tools", err);
        }
        return;
      }

      if (method === "call_tool" || method === "tools/call") {
        const name = params?.name as string;
        const args = (params?.arguments as Record<string, unknown>) ?? {};
        const tool = toolMap.get(name);
        if (!tool) {
          sendError(id, -32602, `Tool not found: ${name}`);
          log(`Tool not found: ${name}`);
          return;
        }
        try {
          const res = await tool.run(args);
          const textContent =
            typeof res.data === "string"
              ? res.data
              : JSON.stringify(res.data, null, 2);
          writeMessage({
            id,
            result: {
              content: [{ type: "text", text: textContent }],
              structuredContent: {
                status: res.status,
                data: res.data,
                headers: res.headers,
                rateLimit: res.rateLimit,
              },
              isError: false,
            },
          });
          log(`Tool executed: ${name} status=${res.status}`);
        } catch (err: unknown) {
          const errorMessage = err instanceof Error ? err.message : "Unknown error";
          writeMessage({
            id,
            result: {
              content: [{ type: "text", text: errorMessage }],
              structuredContent: { error: errorMessage },
              isError: true,
            },
          });
          log("Error calling tool", name, errorMessage);
        }
        return;
      }

      sendError(id, -32601, `Method not found: ${method}`);
    };

    // Try framing with Content-Length first
    while (true) {
      const sepIndex = buffer.indexOf("\r\n\r\n");
      if (sepIndex === -1) break;
      const headerPart = buffer.slice(0, sepIndex).toString("utf8");
      const contentLengthMatch = headerPart.match(/Content-Length:\s*(\d+)/i);
      if (!contentLengthMatch) break;
      const contentLength = Number.parseInt(contentLengthMatch[1], 10);
      const bodyStart = sepIndex + 4;
      const totalNeeded = bodyStart + contentLength;
      if (buffer.length < totalNeeded) break;
      const body = buffer.slice(bodyStart, totalNeeded).toString("utf8");
      buffer = buffer.slice(totalNeeded);
      await processMessage(body);
    }

    // Fallback: newline-delimited JSON (if any)
    const newlineIndex = buffer.indexOf("\n");
    if (newlineIndex !== -1) {
      const line = buffer.slice(0, newlineIndex).toString("utf8").trim();
      buffer = buffer.slice(newlineIndex + 1);
      if (line) {
        useLspFraming = false;
        await processMessage(line);
      }
    }
  });

  // Keep alive indefinitely; the host (Codex) will SIGTERM/close stdio when needed.
  await new Promise(() => {});
};

main().catch((err: unknown) => {
  // eslint-disable-next-line no-console
  console.error("Fatal error starting server", err);
  process.exit(1);
});
