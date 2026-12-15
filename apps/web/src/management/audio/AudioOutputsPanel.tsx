import { actionableError } from "../foundation/actionable-error.js";
import { Button, Checkbox, Group, NativeSelect, TextInput } from "@mantine/core";
import type {
  ActionableManagementError,
  AudioOutputDevice,
  AudioOutputRoute,
  AudioRouteStatus
} from "@stream-jams/core";
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type Dispatch,
  type FormEvent,
  type SetStateAction
} from "react";
import { DestructiveConfirmationDialog } from "../foundation/DestructiveConfirmationDialog.js";
import { ManagementErrorBanner } from "../foundation/ManagementErrorBanner.js";
import { ManagementErrorToast, ManagementToast, type ManagementToastNotice } from "../foundation/ManagementToast.js";
import { StatusBadge, type StatusBadgeTone } from "../foundation/StatusBadge.js";
import { formatModuleLabel } from "../foundation/presentation-labels.js";
import { ManagementHttpError } from "../management-http-client.js";
import type { HttpErrorOwner } from "../http-errors.js";
import type { AudioApi } from "./audio-api.js";
import { useAudioStatus } from "./use-audio-status.js";
import "./audio-outputs-panel.css";

interface RouteDraft {
  readonly id: string;
  readonly savedName: string;
  readonly savedDeviceId: string | null;
  readonly savedAutoFollowDeviceName: boolean;
  readonly name: string;
  readonly deviceId: string | null;
  readonly autoFollowDeviceName: boolean;
}

interface ConflictState {
  readonly kind: "delete" | "rebind";
  readonly announceFailure: boolean;
  readonly routeId: string;
  readonly summary: string;
  readonly nextStep: string;
  readonly owners: readonly HttpErrorOwner[];
  readonly references: readonly { readonly alertId: string; readonly name: string }[];
}

export interface AudioOutputsPanelHandle {
  save(): Promise<boolean | { readonly saved: false; readonly error: ActionableManagementError }>;
  discard(): void;
}

export interface AudioOutputsPanelProps {
  readonly audioApi: AudioApi;
  readonly onDirtyChange?: ((dirty: boolean) => void) | undefined;
  readonly onSummaryChange?: ((summary: { readonly count: number; readonly state: "loading" | "ready" | "attention" }) => void) | undefined;
  /** Hosted inside a disclosure whose summary already shows the title. */
  readonly embedded?: boolean | undefined;
}

export const AudioOutputsPanel = forwardRef<AudioOutputsPanelHandle, AudioOutputsPanelProps>(function AudioOutputsPanel(
  { audioApi, embedded = false, onDirtyChange, onSummaryChange },
  ref
) {
  const { status, loading, error: refreshError, refresh } = useAudioStatus(audioApi);
  const statusLoaded = status !== null;
  const [statusError, setStatusError] = useState<ActionableManagementError | null>(null);
  // One reference and one log line per status failure, not per render; the hook reports the failure as a message.
  useEffect(() => {
    setStatusError(refreshError === null ? null : statusLoaded
      ? actionableError(new Error(refreshError), "Audio output status is stale", "The last known routes are retained. Check the device connection, then retry status refresh.")
      : actionableError(new Error(refreshError), "Audio outputs could not be loaded", "Check the local service, then retry."));
  }, [refreshError, statusLoaded]);
  const [drafts, setDrafts] = useState<readonly RouteDraft[]>([]);
  const [newName, setNewName] = useState("");
  const [newDeviceId, setNewDeviceId] = useState<string | null>(null);
  const [newAutoFollowDeviceName, setNewAutoFollowDeviceName] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [deleteRoute, setDeleteRoute] = useState<AudioOutputRoute | null>(null);
  const [conflict, setConflict] = useState<ConflictState | null>(null);
  const [notice, setNotice] = useState<ManagementToastNotice | null>(null);
  const [actionError, setActionError] = useState<ActionableManagementError | null>(null);
  const [deleteError, setDeleteError] = useState<ActionableManagementError | null>(null);
  const fallbackRef = useRef<HTMLElement>(null);
  const sectionLabel = embedded ? { "aria-label": "Audio outputs" } : { "aria-labelledby": "audio-outputs-heading" };
  const heading = embedded ? null : <h3 id="audio-outputs-heading">Audio outputs</h3>;
  const mutationInProgressRef = useRef(false);
  const navigationSavingRef = useRef(false);
  const navigationErrorRef = useRef<ActionableManagementError | null>(null);
  const recordSaveError = useCallback((error: ActionableManagementError) => {
    navigationErrorRef.current = error;
    if (!navigationSavingRef.current) setActionError(error);
  }, []);

  useEffect(() => {
    if (status === null) return;
    setDrafts((current) => {
      if (mutationInProgressRef.current) return current;
      return status.routes.map(({ route }) => {
        const existing = current.find((draft) => draft.id === route.id);
        return existing !== undefined && isDirty(existing) ? existing : toDraft(route);
      });
    });
  }, [status]);

  const newOutputDirty = newName !== "" || newDeviceId !== null || newAutoFollowDeviceName;
  const dirty = drafts.some(isDirty) || newOutputDirty;
  useEffect(() => onDirtyChange?.(dirty), [dirty, onDirtyChange]);
  useEffect(() => {
    onSummaryChange?.({
      count: status?.routes.length ?? 0,
      state: loading && status === null ? "loading" : refreshError !== null || actionError !== null || deleteError !== null || conflict !== null || status?.capability.available === false || status?.routes.some(route => route.state !== "ready") === true ? "attention" : "ready"
    });
  }, [actionError, conflict, deleteError, loading, onSummaryChange, refreshError, status]);

  const saveOne = useCallback(async (draft: RouteDraft, confirmLiveImpact = false): Promise<boolean> => {
    if (!isDirty(draft)) return true;
    mutationInProgressRef.current = true;
    setBusyId(draft.id);
    setActionError(null);
    setConflict(null);
    try {
      const route = await audioApi.updateRoute(draft.id, {
        ...(draft.name !== draft.savedName ? { name: draft.name.trim() } : {}),
        ...(draft.deviceId !== draft.savedDeviceId ? { deviceId: draft.deviceId } : {}),
        ...(draft.autoFollowDeviceName !== draft.savedAutoFollowDeviceName ? { autoFollowDeviceName: draft.autoFollowDeviceName } : {}),
        confirmLiveImpact
      });
      setDrafts((current) => current.map((candidate) => candidate.id === route.id ? toDraft(route) : candidate));
      setNotice({
        tone: route.deviceId === null ? "warning" : "success",
        message: `${route.name} saved.`,
        ...(route.deviceId === null ? { detail: "Bind an output device before using or testing this route." } : {})
      });
      await refresh();
      return true;
    } catch (cause) {
      const failure = actionableError(cause, "Audio output was not saved", "Review the output name and device, then retry.");
      if (cause instanceof ManagementHttpError && cause.code === "AUDIO_ROUTE_CONFIRMATION_REQUIRED") navigationErrorRef.current = failure;
      else recordSaveError(failure);
      if (cause instanceof ManagementHttpError && cause.code === "AUDIO_ROUTE_CONFIRMATION_REQUIRED") {
        setConflict({
          kind: "rebind",
          // The navigation dialog announces this failure; retain the explicit owner review for Cancel.
          announceFailure: !navigationSavingRef.current,
          routeId: draft.id,
          summary: cause.message,
          nextStep: cause.nextStep ?? "Review the affected Alerts and Screen Effects, then confirm the binding change.",
          owners: cause.owners,
          references: cause.references
        });
      }
      return false;
    } finally {
      mutationInProgressRef.current = false;
      setBusyId(null);
    }
  }, [audioApi, refresh, recordSaveError]);

  const saveNewOutput = useCallback(async (): Promise<boolean> => {
    if (!newOutputDirty) return true;
    const name = newName.trim();
    if (name === "") {
      recordSaveError(actionableError(new Error("The name is empty."), "Audio output needs a name", "Enter a unique name, then create the output."));
      return false;
    }
    mutationInProgressRef.current = true;
    setBusyId("new");
    setActionError(null);
    setConflict(null);
    try {
      const created = await audioApi.createRoute({ name, deviceId: newDeviceId, autoFollowDeviceName: newAutoFollowDeviceName });
      setNewName("");
      setNewDeviceId(null);
      setNewAutoFollowDeviceName(false);
      setDrafts((current) => [...current, toDraft(created)]);
      setNotice({
        tone: created.deviceId === null ? "warning" : "success",
        message: `${created.name} created.`,
        ...(created.deviceId === null ? { detail: "Bind an output device before using or testing this route." } : {})
      });
      await refresh();
      return true;
    } catch (cause) {
      recordSaveError(actionableError(cause, "Audio output was not created", "Use a unique name and an available explicit output device, then retry."));
      return false;
    } finally {
      mutationInProgressRef.current = false;
      setBusyId(null);
    }
  }, [audioApi, newAutoFollowDeviceName, newDeviceId, newName, newOutputDirty, refresh, recordSaveError]);

  const saveAll = useCallback(async (): Promise<boolean> => {
    if (mutationInProgressRef.current) return false;
    if (newOutputDirty && newName.trim() === "") {
      recordSaveError(actionableError(new Error("The name is empty."), "Audio output needs a name", "Enter a unique name, then create the output."));
      return false;
    }
    if (drafts.some((draft) => isDirty(draft) && draft.name.trim() === "")) {
      recordSaveError(actionableError(new Error("A saved route name is empty."), "Audio output needs a name", "Enter a unique name, then save the output."));
      return false;
    }
    for (const draft of drafts) {
      if (isDirty(draft) && !(await saveOne(draft))) return false;
    }
    return saveNewOutput();
  }, [drafts, newName, newOutputDirty, saveNewOutput, saveOne, recordSaveError]);

  const saveForNavigation = useCallback(async () => {
    navigationSavingRef.current = true; navigationErrorRef.current = null; setActionError(null);
    try {
      if (await saveAll()) return true;
      return { saved: false as const, error: { ...(navigationErrorRef.current ?? actionableError(null, "Audio changes were not saved", "Finish the current audio action, then try again.")), correction: { label: "Review audio outputs", route: "/manage/settings#audio-outputs" } } };
    } finally { navigationSavingRef.current = false; }
  }, [saveAll]);

  const discard = useCallback(() => {
    if (status !== null) setDrafts(status.routes.map(({ route }) => toDraft(route)));
    setNewName("");
    setNewDeviceId(null);
    setNewAutoFollowDeviceName(false);
    setConflict(null);
    setActionError(null);
  }, [status]);

  useImperativeHandle(ref, () => ({ save: saveForNavigation, discard }), [discard, saveForNavigation]);

  function createOutput(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void saveNewOutput();
  }

  async function confirmDelete() {
    if (deleteRoute === null || mutationInProgressRef.current) return;
    const route = deleteRoute;
    mutationInProgressRef.current = true;
    setBusyId(route.id);
    setActionError(null);
    setDeleteError(null);
    setConflict(null);
    try {
      await audioApi.deleteRoute(route.id);
      setDrafts((current) => current.filter((draft) => draft.id !== route.id));
      await refresh();
      setDeleteRoute(null);
      setNotice({ tone: "success", message: `${route.name} deleted.` });
    } catch (cause) {
      if (cause instanceof ManagementHttpError && cause.code === "AUDIO_ROUTE_REFERENCED") {
        setDeleteError(actionableError(cause, "Audio output was not deleted", "Remove this route from the listed Alerts and Screen Effects before deleting it."));
        setConflict({
          kind: "delete",
          announceFailure: true,
          routeId: route.id,
          summary: cause.message,
          nextStep: cause.nextStep ?? "Remove this route from the listed Alerts and Screen Effects before deleting it.",
          owners: cause.owners,
          references: cause.references
        });
      } else {
        setDeleteError(actionableError(cause, "Audio output was not deleted", "Resolve the reported problem and retry."));
      }
    } finally {
      mutationInProgressRef.current = false;
      setBusyId(null);
    }
  }

  async function testOutput(route: AudioOutputRoute) {
    mutationInProgressRef.current = true;
    setBusyId(route.id);
    setActionError(null);
    setConflict(null);
    try {
      const result = await audioApi.testRoute(route.id);
      setNotice(result.muted
        ? { tone: "warning", message: `${route.name} test completed while Alerts audio was muted.`, detail: "Unmute alert audio before testing again if you need to hear the tone." }
        : { tone: "success", message: `${route.name} played a one-second test tone.` });
    } catch (cause) {
      setActionError(actionableError(cause, "Audio test did not complete", "Check the selected device and Alerts mute, then retry."));
    } finally {
      mutationInProgressRef.current = false;
      setBusyId(null);
    }
  }

  async function retryAudioPlayer() {
    mutationInProgressRef.current = true;
    setBusyId("retry");
    setActionError(null);
    try {
      await audioApi.retry();
      setNotice({ tone: "success", message: "Audio player retry requested." });
      await refresh();
    } catch (cause) {
      setActionError(actionableError(cause, "Audio player could not be retried", "Restart the desktop app if retry continues to fail."));
    } finally {
      mutationInProgressRef.current = false;
      setBusyId(null);
    }
  }

  if (status === null && loading) {
    return <section {...sectionLabel} className="audio-outputs" id="audio-outputs">{heading}<p className="management-empty" role="status">Loading audio outputs...</p></section>;
  }

  if (status === null) {
    return (
      <section {...sectionLabel} className="audio-outputs" id="audio-outputs">
        {heading}
        {statusError === null ? null : <ManagementErrorBanner error={statusError} />}
        <Button onClick={() => void refresh()} type="button">Retry loading audio outputs</Button>
      </section>
    );
  }

  const routeStatuses = new Map(status.routes.map((entry) => [entry.route.id, entry]));
  const devices = status.capability.devices;

  return (
    <section {...sectionLabel} className="audio-outputs" id="audio-outputs">
      <Group align="flex-start" justify="space-between" wrap="wrap">
        <div>
          {embedded ? null : <h3 id="audio-outputs-heading" ref={(element) => { fallbackRef.current = element; }} tabIndex={-1}>Audio outputs</h3>}
          <p ref={embedded ? (element) => { fallbackRef.current = element; } : undefined} tabIndex={embedded ? -1 : undefined}>Name local playback destinations once, then select them from alert settings.</p>
        </div>
        <StatusBadge label={!status.capability.available ? "Device playback unavailable" : status.muted ? "Alerts muted" : "Device playback available"} tone={status.muted || !status.capability.available ? "warning" : "positive"} />
      </Group>

      <div className="audio-outputs__guidance">
        <p><strong>Private-output reminder:</strong> OBS Desktop Audio or monitoring can independently capture a selected endpoint.</p>
        <p>Browser Source and local-device paths may have different latency. These controls do not change TTS routing.</p>
      </div>

      {statusError === null ? null : <ManagementErrorBanner error={statusError} role="status" />}
      {actionError === null ? null : <ManagementErrorToast error={actionError} onDismiss={() => setActionError(null)} />}
      {notice === null ? null : <ManagementToast notice={notice} onDismiss={() => setNotice(null)} />}

      {status.capability.available ? null : (
        <div className="audio-outputs__unavailable" role="status">
          <div><strong>Local device playback is unavailable.</strong><p>{status.capability.nextStep ?? "Open the desktop app to enumerate and test local output devices."}</p></div>
          <Button variant="default" disabled={busyId !== null} onClick={() => void retryAudioPlayer()} type="button">{busyId === "retry" ? "Retrying audio player..." : "Retry audio player"}</Button>
        </div>
      )}

      {conflict === null || conflict.kind === "delete" ? null : <ConflictNotice busy={busyId !== null} conflict={conflict} onConfirm={conflict.kind === "rebind" ? () => {
        const draft = drafts.find((candidate) => candidate.id === conflict.routeId);
        if (draft !== undefined) void saveOne(draft, true);
      } : null} />}

      <form className="audio-outputs__create" onSubmit={createOutput}>
        <TextInput label="New output name" disabled={busyId !== null} maxLength={120} onChange={(event) => setNewName(event.currentTarget.value)} value={newName} />
        <div className="audio-outputs__device-field">
          <DeviceSelect available={status.capability.available} devices={devices} disabled={busyId !== null} label="New output device" onChange={(deviceId) => { setNewDeviceId(deviceId); if (deviceId === null) setNewAutoFollowDeviceName(false); }} route={null} value={newDeviceId} />
          <Checkbox checked={newAutoFollowDeviceName} disabled={busyId !== null || newDeviceId === null} onChange={(event) => setNewAutoFollowDeviceName(event.currentTarget.checked)} label="Automatically follow this device name" />
        </div>
        <Button disabled={busyId !== null || newName.trim() === ""} type="submit">{busyId === "new" ? "Creating output..." : "Create output"}</Button>
      </form>

      {drafts.length === 0 ? <p className="management-empty">No named audio outputs yet. Create one to route explicit alert audio to a local device.</p> : (
        <div className="audio-outputs__list">
          {drafts.map((draft) => {
            const routeStatus = routeStatuses.get(draft.id) ?? fallbackStatus(draft);
            const route = routeStatus.route;
            const routeBusy = busyId === route.id;
            return (
              <fieldset aria-label={`${route.name} audio output`} className="audio-output-route" disabled={busyId !== null} key={route.id}>
                <legend><span>{route.name}</span><StatusBadge label={stateLabel(routeStatus.state)} tone={stateTone(routeStatus.state)} /></legend>
                <TextInput label="Output name" maxLength={120} onChange={(event) => updateDraft(setDrafts, draft.id, { name: event.currentTarget.value })} value={draft.name} />
                <div className="audio-outputs__device-field">
                  <DeviceSelect available={status.capability.available} devices={devices} disabled={busyId !== null} label="Output device" onChange={(deviceId) => updateDraft(setDrafts, draft.id, { deviceId, ...(deviceId === null ? { autoFollowDeviceName: false } : {}) })} route={route} value={draft.deviceId} />
                  <Checkbox checked={draft.autoFollowDeviceName} disabled={busyId !== null || draft.deviceId === null || !hasTrustedDeviceLabel(draft, route, devices)} onChange={(event) => updateDraft(setDrafts, draft.id, { autoFollowDeviceName: event.currentTarget.checked })} label="Automatically follow this device name" />
                </div>
                <p className="audio-output-route__state">{stateDescription(routeStatus)}</p>
                {automaticBindingDescription(routeStatus) === null ? null : <p className="audio-output-route__state">{automaticBindingDescription(routeStatus)}</p>}
                <div className="audio-output-route__actions">
                  <Button disabled={!isDirty(draft) || draft.name.trim() === ""} onClick={() => void saveOne(draft)} type="button">{routeBusy ? "Saving output..." : "Save output"}</Button>
                  <Button variant="default" disabled={routeStatus.state !== "ready" || isDirty(draft) || busyId !== null} onClick={() => void testOutput(route)} type="button">Test {route.name}</Button>
                  <Button variant="subtle" color="red" disabled={busyId !== null} onClick={() => { setActionError(null); setNotice(null); setDeleteError(null); setConflict(null); setDeleteRoute(route); }} type="button">Delete {route.name}</Button>
                </div>
              </fieldset>
            );
          })}
        </div>
      )}

      <DestructiveConfirmationDialog
        actionLabel="Delete output"
        consequences="The named route will be removed and cannot be undone. Referenced routes are blocked and the affected alerts will be listed."
        onCancel={() => { if (mutationInProgressRef.current) return; setDeleteRoute(null); setDeleteError(null); setConflict(null); }}
        onConfirm={confirmDelete}
        pending={busyId !== null}
        error={deleteError}
        targetId={deleteRoute?.id ?? "none"}
        restoreFocusFallbackRef={fallbackRef}
        details={conflict?.kind === "delete" ? <ul>{(conflict.owners.length > 0 ? conflict.owners : conflict.references.map(reference => ({ moduleId: "alerts", ownerId: reference.alertId, ownerName: reference.name, variantId: null }))).map(owner => <li key={`${owner.moduleId}:${owner.ownerId}:${owner.variantId ?? ""}`}>{formatModuleLabel(owner.moduleId)}: {owner.ownerName}</li>)}</ul> : null}
        open={deleteRoute !== null}
        recovery="Create a new named output and reassign it to alerts if needed."
        scope={deleteRoute?.name ?? "Selected audio output"}
        title={`Delete ${deleteRoute?.name ?? "audio output"}?`}
      />
    </section>
  );
});

function DeviceSelect({ available, devices, disabled, label, onChange, route, value }: {
  readonly available: boolean;
  readonly devices: readonly AudioOutputDevice[];
  readonly disabled: boolean;
  readonly label: string;
  readonly onChange: (deviceId: string | null) => void;
  readonly route: AudioOutputRoute | null;
  readonly value: string | null;
}) {
  const missingSelection = value !== null && !devices.some((device) => device.deviceId === value);
  return (
    <NativeSelect label={label} disabled={disabled || !available} onChange={(event) => onChange(event.currentTarget.value === "" ? null : event.currentTarget.value)} value={value ?? ""}>
        <option value="">Not bound</option>
        {missingSelection ? <option value={value!}>{route?.deviceLabel ?? value} (missing)</option> : null}
        {devices.map((device) => <option key={device.deviceId} value={device.deviceId}>{device.label}</option>)}
    </NativeSelect>
  );
}

function ConflictNotice({ busy, conflict, onConfirm }: { readonly busy: boolean; readonly conflict: ConflictState; readonly onConfirm: (() => void) | null }) {
  const owners = conflict.owners.length > 0
    ? conflict.owners
    : conflict.references.map((reference) => ({
        moduleId: "alerts",
        ownerId: reference.alertId,
        ownerName: reference.name,
        variantId: null
      }));
  return (
    <section className="audio-outputs__conflict" role={conflict.announceFailure ? "alert" : undefined}>
      <strong>{conflict.kind === "rebind" ? "Confirm affected items before rebinding" : "Output is still in use"}</strong>
      <p>{conflict.summary}</p>
      {owners.length === 0 ? null : <ul>{owners.map((owner) => (
        <li key={`${owner.moduleId}:${owner.ownerId}:${owner.variantId ?? ""}`}>
          {formatModuleLabel(owner.moduleId)}: {owner.ownerName}
        </li>
      ))}</ul>}
      <p><span className="management-error-banner__label">Next step:</span> {conflict.nextStep}</p>
      {onConfirm === null ? null : <Button disabled={busy} onClick={onConfirm} type="button">Confirm binding change</Button>}
    </section>
  );
}

function updateDraft(
  setDrafts: Dispatch<SetStateAction<readonly RouteDraft[]>>,
  id: string,
  patch: Partial<Pick<RouteDraft, "name" | "deviceId" | "autoFollowDeviceName">>
) {
  setDrafts((current) => current.map((draft) => draft.id === id ? { ...draft, ...patch } : draft));
}

function toDraft(route: AudioOutputRoute): RouteDraft {
  return { id: route.id, name: route.name, deviceId: route.deviceId, autoFollowDeviceName: route.autoFollowDeviceName, savedName: route.name, savedDeviceId: route.deviceId, savedAutoFollowDeviceName: route.autoFollowDeviceName };
}

function isDirty(draft: RouteDraft): boolean {
  return draft.name !== draft.savedName || draft.deviceId !== draft.savedDeviceId || draft.autoFollowDeviceName !== draft.savedAutoFollowDeviceName;
}

function fallbackStatus(draft: RouteDraft): AudioRouteStatus {
  return { route: { id: draft.id, name: draft.savedName, deviceId: draft.savedDeviceId, deviceLabel: draft.savedDeviceId, autoFollowDeviceName: draft.savedAutoFollowDeviceName }, state: draft.savedDeviceId === null ? "unbound" : "unavailable", automaticBindingState: "not-needed" };
}

function hasTrustedDeviceLabel(draft: RouteDraft, route: AudioOutputRoute, devices: readonly AudioOutputDevice[]): boolean {
  return draft.deviceId !== null && (devices.some(device => device.deviceId === draft.deviceId) || (route.deviceId === draft.deviceId && route.deviceLabel !== null));
}

function automaticBindingDescription(status: AudioRouteStatus): string | null {
  if (status.automaticBindingState === "rebound") return `Automatically reconnected to ${status.route.deviceLabel}.`;
  if (status.automaticBindingState === "no-match") return `No connected device has the exact saved name ${status.route.deviceLabel ?? "for this route"}.`;
  if (status.automaticBindingState === "ambiguous") return `More than one connected device has the exact saved name ${status.route.deviceLabel ?? "for this route"}; choose one manually.`;
  return null;
}

function stateLabel(state: AudioRouteStatus["state"]): string {
  return state === "ready" ? "Ready" : state === "unbound" ? "Needs binding" : state === "missing-device" ? "Device missing" : "Unavailable";
}

function stateTone(state: AudioRouteStatus["state"]): StatusBadgeTone {
  return state === "ready" ? "positive" : state === "unbound" ? "neutral" : state === "missing-device" ? "warning" : "negative";
}

function stateDescription(status: AudioRouteStatus): string {
  if (status.state === "ready") return `Bound to ${status.route.deviceLabel}. Testing plays one explicit one-second tone.`;
  if (status.state === "unbound") return "Choose an explicit output device and save before testing or assigning this route.";
  if (status.state === "missing-device") return `${status.route.deviceLabel ?? "The saved device"} is not currently available. Reconnect it or choose and save a replacement; audio will not fall back.`;
  return "The saved binding is preserved, but local device playback is unavailable in this runtime.";
}
