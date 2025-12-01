import { HttpClient, type HttpResponse } from "../lib/http_client.js";
import {
  parseOperations,
  type OperationSpec,
  type JsonSchema,
} from "../lib/openapi_parser.js";

export type Tool = {
  name: string;
  description?: string;
  schema: JsonSchema;
  operation: OperationSpec;
  run: (input: Record<string, unknown>) => Promise<HttpResponse>;
};

const substitutePathParams = (template: string, pathParams: Record<string, unknown>) => {
  return template.replace(/{(.*?)}/g, (_match, p1) => {
    const key = String(p1);
    if (!(key in pathParams)) {
      throw new Error(`Missing path parameter: ${key}`);
    }
    return encodeURIComponent(String(pathParams[key]));
  });
};

const buildTool = (operation: OperationSpec, client: HttpClient): Tool => {
  const schema = operation.inputSchema;

  const run = async (input: Record<string, unknown>): Promise<HttpResponse> => {
    const pathParams = (input.path as Record<string, unknown>) ?? {};
    const query = (input.query as Record<string, unknown>) ?? {};
    const body = input.body;

    const resolvedPath = substitutePathParams(operation.path, pathParams);

    return client.request({
      method: operation.method.toUpperCase(),
      path: resolvedPath,
      params: query,
      body,
    });
  };

  return {
    name: operation.name,
    description: operation.summary ?? operation.description,
    schema,
    operation,
    run,
  };
};

export const buildToolsFromSpec = (spec: unknown, client: HttpClient): Tool[] => {
  if (
    !spec ||
    typeof spec !== "object" ||
    !("paths" in (spec as Record<string, unknown>)) ||
    !(spec as Record<string, any>).paths
  ) {
    throw new Error("Invalid OpenAPI spec: missing paths");
  }
  const operations = parseOperations(spec as any);
  return operations.map((op) => buildTool(op, client));
};
