import {
  manualEventSubmissionSchema,
  type ManualEventSubmission,
  type ManualSubmissionReceipt,
  type AlertService
} from "@stream-jams/core";
import type { FastifyInstance, preHandlerHookHandler } from "fastify";
import { mapDomainErrors } from "../domain-error-table.js";

export interface AlertRuleRouteDependencies {
  readonly submitManualSimulation?: (input: ManualEventSubmission) => Promise<ManualSubmissionReceipt>;
  readonly alertService: Pick<AlertService, "getActivationState">;
  readonly managementAuthPreHandler: preHandlerHookHandler;
  readonly managementRateLimitPreHandler: preHandlerHookHandler;
}

export function registerAlertRoutes(app: FastifyInstance, dependencies: AlertRuleRouteDependencies): void {
  const preHandler = [dependencies.managementRateLimitPreHandler, dependencies.managementAuthPreHandler];

  app.get("/alerts/activation", { preHandler }, async () => dependencies.alertService.getActivationState());

  if (dependencies.submitManualSimulation !== undefined) {
    app.post("/alerts/test", { preHandler, bodyLimit: 65_536 }, mapDomainErrors("alert-test", async (request) => {
      const event = { ...readObjectBody(request.body) };
      delete event.id;
      delete event.occurredAt;
      return await dependencies.submitManualSimulation!(manualEventSubmissionSchema.parse({ action: { kind: "simulate-canonical", event } }));
    }));
  }
}

function readObjectBody(body: unknown): Record<string, unknown> {
  return typeof body === "object" && body !== null ? (body as Record<string, unknown>) : {};
}
