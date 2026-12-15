import { ManualSubmissionRejectedError } from "../../modules/events/manual-event-service.js";
import {
  alertSetMutationInputSchema,
  type AlertEditorErrorReportInput,
  type AlertEditorErrorReportResult,
  type AlertSetMutationInput
} from "@stream-jams/core";
import { sendHttpError } from "../errors.js";
import {
  AlertEditorDeliveryBlockedError,
  AlertEditorLiveImpactConfirmationRequiredError,
  AlertEditorNotFoundError,
  AlertEditorValidationError
} from "../../modules/alerts/alert-editor-service.js";
import { AlertAggregateConflictError } from "../../modules/alerts/alert-aggregate-mutation-store.js";

type ErrorReply = Parameters<typeof sendHttpError>[0];

export interface AlertEditorErrorReporter {
  readonly reportAlertEditorError: (
    alertId: string,
    input: AlertEditorErrorReportInput
  ) => Promise<AlertEditorErrorReportResult>;
}

export interface AlertEditorErrorContext extends AlertEditorErrorReporter {
  readonly generateErrorId: () => string;
  readonly alertId: string;
  readonly setId: string | null;
  readonly summary: string;
  readonly nextStep: string;
}

export async function sendAlertEditorCommandError(
  reply: ErrorReply,
  error: unknown,
  context: AlertEditorErrorContext
) {
  if (error instanceof ManualSubmissionRejectedError) {
    return recordAlertEditorError(reply, { ...context, generateErrorId: () => error.referenceId }, 422, "MANUAL_SUBMISSION_REJECTED", error.message);
  }
  if (error instanceof AlertEditorNotFoundError) {
    return recordAlertEditorError(
      reply,
      context,
      404,
      error.code,
      "The selected alert no longer exists. Return to the alert set and choose another alert."
    );
  }
  if (error instanceof AlertEditorValidationError) {
    return recordAlertEditorError(
      reply,
      context,
      422,
      error.code,
      `${error.message} Review the highlighted editor settings and try again.`
    );
  }
  if (error instanceof AlertEditorDeliveryBlockedError) {
    return recordAlertEditorError(reply, context, 409, error.code, error.message);
  }
  if (error instanceof AlertEditorLiveImpactConfirmationRequiredError) {
    return sendHttpError(reply, 409, { code: error.code, message: error.message });
  }
  if (error instanceof AlertAggregateConflictError) {
    return recordAlertEditorError(
      reply,
      { ...context, nextStep: "Reload the editor to see the latest version, then reapply your edit." },
      409,
      error.code,
      "This alert changed while your edit was being saved. Reload the editor to see the latest version, then reapply your edit."
    );
  }
  throw error;
}

export async function recordAlertEditorError(
  reply: ErrorReply,
  context: AlertEditorErrorContext,
  statusCode: number,
  code: string,
  message: string
) {
  const referenceId = context.generateErrorId();
  await context.reportAlertEditorError(context.alertId, {
    setId: context.setId,
    error: {
      summary: context.summary,
      cause: message,
      nextStep: context.nextStep,
      severity: "error",
      occurredAt: new Date().toISOString(),
      referenceId,
      correction: null
    }
  });
  return sendHttpError(reply, statusCode, { code, id: referenceId, message });
}

export function readAlertSetMutationInput(body: unknown, reply: ErrorReply): AlertSetMutationInput | null {
  const input = alertSetMutationInputSchema.safeParse(body);
  if (input.success) return input.data;
  sendHttpError(reply, 400, {
    code: "INVALID_ALERT_SET_NAME",
    message: "Enter an alert set name between 1 and 120 characters."
  });
  return null;
}

interface RuntimeContract<T> {
  parse(input: unknown): T;
}

export function parseList<T>(input: readonly unknown[], contract: RuntimeContract<T>): readonly T[] {
  return input.map((item) => contract.parse(item));
}

export function readValue(record: unknown, key: string): unknown {
  return typeof record === "object" && record !== null
    ? (record as Record<string, unknown>)[key]
    : undefined;
}

export function readParam(params: unknown, key: string): string {
  const value = readValue(params, key);
  return typeof value === "string" ? value : "";
}
