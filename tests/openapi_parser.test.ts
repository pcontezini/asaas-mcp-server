import { describe, expect, it } from "vitest";
import { parseOperations } from "../src/lib/openapi_parser.js";
import spec from "./fixtures/mock_spec.json";

describe("parseOperations", () => {
  it("creates operations with names and schemas", () => {
    const ops = parseOperations(spec as any);
    expect(ops).toHaveLength(3);

    const list = ops.find((op) => op.operationId === "list-customers");
    expect(list?.name).toBe("asaas_customer_list_customers");
    expect(list?.inputSchema.properties?.query).toBeDefined();

    const get = ops.find((op) => op.operationId === "retrieve-customer");
    expect(get?.inputSchema.properties?.path).toBeDefined();
    expect(get?.pathParams[0].name).toBe("id");

    const create = ops.find((op) => op.operationId === "create-payment");
    expect(create?.requestBodyRequired).toBe(true);
    expect(create?.inputSchema.properties?.body).toBeDefined();
  });
});
