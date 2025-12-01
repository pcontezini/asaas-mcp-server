type HttpMethod = "get" | "post" | "put" | "patch" | "delete" | "options" | "head";

export type JsonSchema = Record<string, unknown>;

export type ParameterSpec = {
  name: string;
  in: "path" | "query" | "header" | "cookie";
  required: boolean;
  schema?: JsonSchema;
  description?: string;
};

export type OperationSpec = {
  name: string;
  operationId: string;
  method: HttpMethod;
  path: string;
  tag?: string;
  summary?: string;
  description?: string;
  inputSchema: JsonSchema;
  pathParams: ParameterSpec[];
  queryParams: ParameterSpec[];
  requestBodyRequired: boolean;
};

type OpenApiSpec = {
  paths: Record<string, Record<string, any>>;
};

const httpMethods: HttpMethod[] = ["get", "post", "put", "patch", "delete", "options", "head"];

const toSnake = (value: string): string =>
  value
    .replace(/[^a-zA-Z0-9]+/g, "_")
    .replace(/_{2,}/g, "_")
    .replace(/^_+|_+$/g, "")
    .toLowerCase();

const buildParamSchema = (params: ParameterSpec[]) => {
  if (!params.length) return undefined;
  const properties: Record<string, JsonSchema> = {};
  const required: string[] = [];
  params.forEach((param) => {
    properties[param.name] = param.schema ?? {};
    if (param.description) {
      properties[param.name].description = param.description;
    }
    if (param.required) required.push(param.name);
  });
  return {
    type: "object",
    properties,
    required: required.length ? required : undefined,
    additionalProperties: false,
  };
};

const pickRequestBodySchema = (op: any): { schema?: JsonSchema; required: boolean } => {
  const body = op.requestBody;
  if (!body?.content) return { schema: undefined, required: false };
  const contentTypes = Object.keys(body.content);
  const jsonType =
    contentTypes.find((ct) => ct.toLowerCase().includes("json")) ?? contentTypes[0];
  const selected = body.content[jsonType];
  return { schema: selected?.schema, required: Boolean(body.required) };
};

const buildInputSchema = (
  pathParams: ParameterSpec[],
  queryParams: ParameterSpec[],
  bodySchema?: JsonSchema,
  bodyRequired?: boolean,
): JsonSchema => {
  const properties: Record<string, JsonSchema> = {};
  const required: string[] = [];

  const pathSchema = buildParamSchema(pathParams);
  if (pathSchema) {
    properties.path = pathSchema;
    if (pathSchema.required && pathSchema.required.length > 0) {
      required.push("path");
    }
  }

  const querySchema = buildParamSchema(queryParams);
  if (querySchema) {
    properties.query = querySchema;
  }

  if (bodySchema) {
    properties.body = bodySchema;
    if (bodyRequired) required.push("body");
  }

  return {
    type: "object",
    properties,
    required: required.length ? required : undefined,
    additionalProperties: false,
  };
};

export const parseOperations = (spec: OpenApiSpec): OperationSpec[] => {
  const operations: OperationSpec[] = [];

  Object.entries(spec.paths || {}).forEach(([path, methods]) => {
    Object.entries(methods).forEach(([method, op]) => {
      if (!httpMethods.includes(method as HttpMethod)) return;
      const httpMethod = method as HttpMethod;
      const operationId: string = op.operationId ?? `${httpMethod}_${path}`;
      const tag: string | undefined = Array.isArray(op.tags) ? op.tags[0] : undefined;
      const pathParams: ParameterSpec[] = (op.parameters || [])
        .filter((p: any) => p.in === "path")
        .map((p: any) => ({
          name: p.name,
          in: "path" as const,
          required: Boolean(p.required),
          schema: p.schema,
          description: p.description,
        }));
      const queryParams: ParameterSpec[] = (op.parameters || [])
        .filter((p: any) => p.in === "query")
        .map((p: any) => ({
          name: p.name,
          in: "query" as const,
          required: Boolean(p.required),
          schema: p.schema,
          description: p.description,
        }));

      const { schema: bodySchema, required: bodyRequired } = pickRequestBodySchema(op);

      const nameParts = ["asaas"];
      if (tag) nameParts.push(toSnake(tag));
      nameParts.push(toSnake(operationId));

      const inputSchema = buildInputSchema(pathParams, queryParams, bodySchema, bodyRequired);

      operations.push({
        name: nameParts.join("_"),
        operationId,
        method: httpMethod,
        path,
        tag,
        summary: op.summary,
        description: op.description,
        inputSchema,
        pathParams,
        queryParams,
        requestBodyRequired: Boolean(bodyRequired),
      });
    });
  });

  return operations;
};
