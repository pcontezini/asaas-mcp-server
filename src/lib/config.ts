import "dotenv/config";
import packageJson from "../../package.json" assert { type: "json" };

export type RetryConfig = {
  attempts: number;
  backoffMs: number;
  maxBackoffMs: number;
};

export type AppConfig = {
  baseUrl: string;
  apiKey?: string;
  timeoutMs: number;
  retries: RetryConfig;
  userAgent: string;
};

export type ConfigOverrides = Partial<AppConfig> & {
  apiKeyRequired?: boolean;
};

const SANDBOX_BASE_URL = "https://api-sandbox.asaas.com";
const PRODUCTION_BASE_URL = "https://api.asaas.com";

const parseInteger = (value: string | undefined, fallback: number): number => {
  if (!value) return fallback;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
};

const resolveBaseUrl = (): string => {
  if (process.env.ASAAS_BASE_URL) return process.env.ASAAS_BASE_URL;
  const env = (process.env.ASAAS_ENV ?? "sandbox").toLowerCase();
  if (env === "production" || env === "prod") return PRODUCTION_BASE_URL;
  return SANDBOX_BASE_URL;
};

export const loadConfig = (overrides: ConfigOverrides = {}): AppConfig => {
  const baseUrl = overrides.baseUrl ?? resolveBaseUrl();
  const apiKey =
    overrides.apiKey ??
    process.env.ASAAS_API_KEY ??
    process.env.SANDBOX_API_KEY ??
    process.env.API_KEY;

  if (overrides.apiKeyRequired && !apiKey) {
    throw new Error(
      "API key is required but not set. Define ASAAS_API_KEY or SANDBOX_API_KEY.",
    );
  }

  const timeoutMs = overrides.timeoutMs ?? parseInteger(process.env.ASAAS_TIMEOUT_MS, 10000);
  const retries: RetryConfig = {
    attempts:
      overrides.retries?.attempts ??
      parseInteger(process.env.ASAAS_RETRY_ATTEMPTS, 2),
    backoffMs:
      overrides.retries?.backoffMs ??
      parseInteger(process.env.ASAAS_RETRY_BACKOFF_MS, 500),
    maxBackoffMs:
      overrides.retries?.maxBackoffMs ??
      parseInteger(process.env.ASAAS_RETRY_MAX_BACKOFF_MS, 5000),
  };

  const userAgent =
    overrides.userAgent ??
    process.env.ASAAS_USER_AGENT ??
    `asaas-mcp/${packageJson.version}`;

  return {
    baseUrl,
    apiKey,
    timeoutMs,
    retries,
    userAgent,
  };
};
