import { useEffect, useMemo, useSyncExternalStore, type RefObject } from "react";
import {
  AlertEditorSession,
  type AlertEditorSessionApi,
  type AlertEditorSessionOptions,
  type AlertEditorSessionSnapshot
} from "./alert-editor-session.js";

export type AlertEditorSessionHandlers = Omit<AlertEditorSessionOptions, "api" | "alertId">;

export interface UseAlertEditorSessionOptions {
  readonly api: AlertEditorSessionApi;
  readonly alertId: string;
  readonly targetProfileId: string | undefined;
  /** Read when the session calls back, so the page can assign its latest handlers on every render. */
  readonly handlers: RefObject<AlertEditorSessionHandlers | null>;
}

/** One session per open alert. A late answer for a closed alert is dropped by the session. */
export function useAlertEditorSession(options: UseAlertEditorSessionOptions): {
  readonly session: AlertEditorSession;
  readonly snapshot: AlertEditorSessionSnapshot;
} {
  const { api, alertId, targetProfileId, handlers } = options;
  // A route to the same alert with another profile reopens it, as the page always has.
  const session = useMemo(() => new AlertEditorSession({
    api,
    alertId,
    getDraftError: (document) => handlers.current?.getDraftError(document) ?? null,
    recordError: (error) => handlers.current?.recordError(error) ?? error,
    onError: (error) => handlers.current?.onError(error),
    onNotice: (notice) => handlers.current?.onNotice(notice),
    onSaved: () => handlers.current?.onSaved()
  }), [api, alertId, targetProfileId, handlers]);
  useEffect(() => session.start(), [session]);
  const snapshot = useSyncExternalStore(session.subscribe, session.getSnapshot, session.getSnapshot);
  return { session, snapshot };
}
