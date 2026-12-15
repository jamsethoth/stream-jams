import { screenEffectDocumentSchema, screenEffectSetInputSchema } from "@stream-jams/core";
import type { FastifyInstance, preHandlerHookHandler } from "fastify";
import type { EffectManagementService } from "../../modules/screen-effects/effect-management-service.js";
import { mapDomainErrors } from "../domain-error-table.js";

export interface ScreenEffectRouteDependencies {
  readonly effectSets?: Pick<EffectManagementService, "listSets" | "createSet" | "renameSet" | "activateSet" | "removeSet">;
  readonly effectManagementService: Pick<
    EffectManagementService,
    "list" | "get" | "create" | "update" | "remove" | "test"
  >;
  readonly managementAuthPreHandler: preHandlerHookHandler;
  readonly managementRateLimitPreHandler: preHandlerHookHandler;
}

export function registerScreenEffectRoutes(
  app: FastifyInstance,
  dependencies: ScreenEffectRouteDependencies
): void {
  const preHandler = [dependencies.managementRateLimitPreHandler, dependencies.managementAuthPreHandler];

  const sets = dependencies.effectSets;
  if (sets !== undefined) {
    app.get("/screen-effect-sets", { preHandler }, async () => sets.listSets());
    app.post("/screen-effect-sets", { preHandler }, mapDomainErrors("screen-effects", async (request, reply) => {
      const body = readObject(request.body, ["id", "name", "sourceId"]);
      const input = screenEffectSetInputSchema.parse({ id: body.id, name: body.name });
      const sourceId = body.sourceId === undefined ? undefined : parseEffectId(body.sourceId);
      return reply.status(201).send(await sets.createSet(input, sourceId));
    }));
    app.put("/screen-effect-sets/:effectId", { preHandler }, mapDomainErrors("screen-effects", async (request) => {
      const body = readObject(request.body, ["name"]);
      const input = screenEffectSetInputSchema.parse({ id: readEffectId(request.params), name: body.name });
      return await sets.renameSet(input.id, input.name);
    }));
    app.post("/screen-effect-sets/:effectId/activate", { preHandler }, mapDomainErrors("screen-effects", async (request, reply) => {
      const body = readObject(request.body, ["confirmLiveImpact"]);
      await sets.activateSet(readEffectId(request.params), body.confirmLiveImpact === true);
      return reply.status(204).send();
    }));
    app.delete("/screen-effect-sets/:effectId", { preHandler }, mapDomainErrors("screen-effects", async (request, reply) => {
      await sets.removeSet(readEffectId(request.params));
      return reply.status(204).send();
    }));
  }

  app.get("/screen-effects", { preHandler }, async () => dependencies.effectManagementService.list());

  app.get("/screen-effects/:effectId", { preHandler }, mapDomainErrors("screen-effects", async (request) =>
    await dependencies.effectManagementService.get(readEffectId(request.params))));

  app.post("/screen-effects", { preHandler }, mapDomainErrors("screen-effects", async (request, reply) => {
    const document = screenEffectDocumentSchema.parse(request.body);
    const query = readObject(request.query, ["set"]);
    const setId = query.set === undefined ? undefined : parseEffectId(query.set);
    return reply.status(201).send(await dependencies.effectManagementService.create(document, setId));
  }));

  app.put("/screen-effects/:effectId", { preHandler }, mapDomainErrors("screen-effects", async (request) => {
    const input = parseUpdateRequest(request.body);
    return await dependencies.effectManagementService.update(
      readEffectId(request.params),
      input.document,
      input.confirmLiveImpact
    );
  }));

  app.delete("/screen-effects/:effectId", { preHandler }, mapDomainErrors("screen-effects", async (request, reply) => {
    await dependencies.effectManagementService.remove(readEffectId(request.params));
    return reply.status(204).send();
  }));

  app.post("/screen-effects/:effectId/test", { preHandler }, mapDomainErrors("screen-effects", async (request) => {
    const input = parseTestRequest(request.body);
    return await dependencies.effectManagementService.test(
      readEffectId(request.params),
      input.variantId,
      input.confirmLiveImpact
    );
  }));
}

function readEffectId(params: unknown): string {
  return parseEffectId((params as { readonly effectId?: unknown }).effectId);
}

function parseUpdateRequest(body: unknown): {
  readonly document: ReturnType<typeof screenEffectDocumentSchema.parse>;
  readonly confirmLiveImpact: boolean;
} {
  const input = readObject(body, ["document", "confirmLiveImpact"]);
  return {
    document: screenEffectDocumentSchema.parse(input.document),
    confirmLiveImpact: input.confirmLiveImpact === true
  };
}

function parseTestRequest(body: unknown): { readonly variantId: string; readonly confirmLiveImpact: true } {
  const input = readObject(body, ["variantId", "confirmLiveImpact"]);
  if (input.confirmLiveImpact !== true) throw new TypeError("Live test confirmation is required");
  return { variantId: parseEffectId(input.variantId), confirmLiveImpact: true };
}

function parseEffectId(value: unknown): string {
  if (typeof value !== "string") throw new TypeError("Expected a Screen Effect ID");
  const parsed = value.trim();
  if (parsed.length === 0 || parsed.length > 120 || !/^[A-Za-z0-9_-]+$/u.test(parsed)) {
    throw new TypeError("Invalid Screen Effect ID");
  }
  return parsed;
}

function readObject(body: unknown, allowedKeys: readonly string[]): Record<string, unknown> {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw new TypeError("Expected an object request body");
  }
  const value = body as Record<string, unknown>;
  if (Object.keys(value).some((key) => !allowedKeys.includes(key))) {
    throw new TypeError("Unexpected Screen Effect request field");
  }
  return value;
}
