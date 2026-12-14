import { ManualSubmissionRejectedError } from "../../modules/events/manual-event-service.js";
import {
  manualEventSubmissionSchema,
  type ManualEventSubmission,
  type ManualSubmissionReceipt,
  type AlertService
} from "@stream-jams/core";
import type { FastifyInstance, preHandlerHookHandler } from "fastify";
import { sendHttpError } from "../errors.js";

export interface AlertRuleRouteDependencies {
  readonly submitAlertSimulation?: (input: ManualEventSubmission) => Promise<ManualSubmissionReceipt>;
  readonly alertService: Pick<AlertService, "getActivationState">;
  readonly managementAuthPreHandler: preHandlerHookHandler;
  readonly managementRateLimitPreHandler: preHandlerHookHandler;
}

export function registerAlertRoutes(app: FastifyInstance, dependencies: AlertRuleRouteDependencies): void {
  const preHandler = [dependencies.managementRateLimitPreHandler, dependencies.managementAuthPreHandler];

  app.get("/alerts/activation", { preHandler }, async () => dependencies.alertService.getActivationState());

  if (dependencies.submitAlertSimulation !== undefined) {
    app.post("/alerts/test", { preHandler, bodyLimit: 65_536 }, async (request, reply) => {
      try {
        const event = { ...readObjectBody(request.body) };
        delete event.id;
        delete event.occurredAt;
        return await dependencies.submitAlertSimulation!(manualEventSubmissionSchema.parse({ action: { kind: "simulate-canonical", event } }));
      } catch (error) { return sendAlertError(reply, error); }
    });
  }
}

function readObjectBody(body: unknown): Record<string, unknown> {
  return typeof body === "object" && body !== null ? (body as Record<string, unknown>) : {};
}

function sendAlertError(reply: Parameters<typeof sendHttpError>[0], error: unknown) {
  if (error instanceof ManualSubmissionRejectedError) return sendHttpError(reply, 422, { code: "MANUAL_SUBMISSION_REJECTED", message: error.message, id: error.referenceId });
  if (isZodError(error)) {
    return sendHttpError(reply, 400, {
      code: "INVALID_ALERT_RULE_REQUEST",
      message: "Invalid alert rule request"
    });
  }

  throw error;
}

function isZodError(error: unknown): boolean {
  return error instanceof Error && error.name === "ZodError";
}
