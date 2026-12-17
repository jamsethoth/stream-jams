import { actionableError } from "../foundation/actionable-error.js";
import { ManagementErrorBanner } from "../foundation/ManagementErrorBanner.js";
import { ManagementErrorToast, ManagementToast, type ManagementToastNotice } from "../foundation/ManagementToast.js";
import type { ActionableManagementError } from "@stream-jams/core";
import { Button, Checkbox, NativeSelect, Tabs, TextInput, Textarea, Tooltip } from "@mantine/core";
import { ScreenEffectPreview } from "./ScreenEffectPreview.js";
import { ManagementHttpError } from "../management-http-client.js";
import {
  applyScreenEffectEdit,
  chooseWeightedVariant,
  collectEffectDurationAssetIds,
  copyScreenEffectVariant,
  createScreenEffectAuthoringState,
  createScreenEffectDocument,
  createVideoAudioSettings,
  eventTriggerSelectorIdentity,
  formatAlertConditionSummary,
  isStreamerBotSubscriptionAvailable,
  isScreenEffectAuthoringDirty,
  reconcileScreenEffectSaved,
  resolveMediaDuration,
  redoScreenEffectEdit,
  revertScreenEffectEdits,
  screenEffectDocumentSchema,
  streamEventTypes,
  undoScreenEffectEdit,
  validateAuthoredAlertConditions,
  type AssetLibraryItem,
  type EffectBinding,
  type EffectVariant,
  type ScreenEffectAuthoringState,
  type ScreenEffectDocument,
  type ScreenEffectSet,
  type StreamEventType,
  type StreamerBotSubscriptionCatalog,
  type TwitchCustomReward
} from "@stream-jams/core";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { AssetApi } from "../assets/asset-api.js";
import { AssetPicker } from "../assets/AssetPicker.js";
import type { AudioApi } from "../audio/audio-api.js";
import { MediaAudioControls } from "../audio/MediaAudioControls.js";
import { MediaVolumeControl } from "../audio/MediaVolumeControl.js";
import { AudioFadeControls } from "../audio/AudioFadeControls.js";
import { MediaDurationControls } from "../audio/MediaDurationControls.js";
import { ManagementModalSurface as ModalSurface, ManagementModalTitle } from "../foundation/ManagementModalSurface.js";
import type { ManagementApi, TwitchConnectionStatusView } from "../management-api.js";
import { useDirtyNavigationSource, type DirtyNavigationSaveResult } from "../navigation/dirty-navigation.js";
import { removeEffectVariant, updateEffectVariant } from "./effect-editor-state.js";
import type { ScreenEffectsApi } from "./screen-effects-api.js";
import "./screen-effects.css";
import { ScreenEffectTree } from "./ScreenEffectTree.js";
import { EventConditionList, type EditableEventCondition } from "../conditions/EventConditionList.js";

export interface ScreenEffectEditorProps {
  readonly api: ScreenEffectsApi;
  readonly assetApi: AssetApi;
  readonly audioApi: AudioApi;
  readonly managementApi: ManagementApi;
  readonly effectId: string;
  readonly create: boolean;
  readonly onBack: () => void;
  readonly setId?: string | undefined;
  readonly initialVariantId?: string | undefined;
  readonly onOpenEffect?: ((effectId: string, setId: string, variantId: string) => void) | undefined;
  readonly generateId?: (prefix: string) => string;
}

type PickerTarget = "visual" | "sound" | null;
const inspectorTabs = ["Variant", "Effect", "Triggers"] as const;
type InspectorTab = typeof inspectorTabs[number];

interface EditorContext {
  readonly assets: readonly AssetLibraryItem[];
  readonly routeNames: ReadonlyMap<string, string>;
  readonly twitch: TwitchConnectionStatusView | null;
  readonly rewards: readonly TwitchCustomReward[];
  readonly streamerBot: StreamerBotSubscriptionCatalog | null;
  readonly failures: readonly EditorContextFailure[];
}

interface EditorContextFailure {
  readonly source: string;
  readonly detail: string;
}

interface WeightSimulationRow {
  readonly id: string;
  readonly name: string;
  readonly weight: number;
  readonly expectedPercent: number;
  readonly count: number;
  readonly observedPercent: number;
}

const emptyContext: EditorContext = {
  assets: [],
  routeNames: new Map(),
  twitch: null,
  rewards: [],
  streamerBot: null,
  failures: []
};
const visualMediaTypes = ["image", "gif", "video"] as const;
const soundMediaTypes = ["audio"] as const;

const geometryLabels = { x: "X", y: "Y", width: "Width", height: "Height" } as const;

const saveInProgress = "Another save is in progress. Finish or cancel it, then choose Save and leave again.";
const reviewCancelled = "The live review was cancelled, so nothing was saved. Choose Save and leave to review again, or Cancel to keep editing.";

// Keyed by effect, so an answer for one effect can never reach the next one opened.
export function ScreenEffectEditor(props: ScreenEffectEditorProps) {
  return <ScreenEffectEditorSession key={props.effectId} {...props} />;
}

function ScreenEffectEditorSession(props: ScreenEffectEditorProps) {
  const generateIdRef = useRef(props.generateId ?? defaultId);
  const generateId = generateIdRef.current;
  const [state, setState] = useState<ScreenEffectAuthoringState | null>(null);
  const [selectedVariantId, setSelectedVariantId] = useState<string | null>(null);
  const [context, setContext] = useState<EditorContext>(emptyContext);
  const [loading, setLoading] = useState(true);
  const [contextRetrying, setContextRetrying] = useState(false);
  const [busy, setBusy] = useState(false);
  const saveInFlight = useRef(false);
  // Set while Save and leave waits for the live review.
  const leave = useRef<((result: DirtyNavigationSaveResult) => void) | null>(null);
  const settleLeave = useCallback((result: DirtyNavigationSaveResult) => {
    leave.current?.(result);
    leave.current = null;
  }, []);
  useEffect(() => () => settleLeave({ saved: false, error: saveInProgress }), [settleLeave]);
  const editorHeadingRef = useRef<HTMLHeadingElement>(null);
  const [error, setError] = useState<ActionableManagementError | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [notice, setNotice] = useState<ManagementToastNotice | null>(null);
  const [picker, setPicker] = useState<PickerTarget>(null);
  const preview = useRef<{ play(): void }>(null);
  const [testOpen, setTestOpen] = useState(false);
  const [saveConfirmationOpen, setSaveConfirmationOpen] = useState(false);
  const [variantRemoval, setVariantRemoval] = useState<EffectVariant | null>(null);
  const [persisted, setPersisted] = useState(!props.create);
  const [sets, setSets] = useState<readonly ScreenEffectSet[]>([]);
  const [inventory, setInventory] = useState<readonly ScreenEffectDocument[]>([]);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>("Variant");
  const [simulationRows, setSimulationRows] = useState<readonly WeightSimulationRow[] | null>(null);
  const [simulationError, setSimulationError] = useState<string | null>(null);
  const variantRemovalFocusFallbackRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    const documentRequest = props.create
      ? Promise.resolve(createScreenEffectDocument({
        id: props.effectId,
        name: "New Screen Effect",
        defaultVariantId: generateId("variant")
      }))
      : props.api.get(props.effectId);
    void Promise.all([
      documentRequest,
      loadEditorContext(props.managementApi, props.audioApi),
      props.api.listSets(),
      props.api.list()
    ]).then(([document, loadedContext, loadedSets, loadedInventory]) => {
      if (!active) return;
      setState(createScreenEffectAuthoringState(document));
      setPersisted(!props.create);
      setSelectedVariantId(props.initialVariantId ?? document.variants[0]?.id ?? null);
      setSets(loadedSets);
      setInventory(loadedInventory);
      setContext(loadedContext);
      setError(null);
    }).catch((loadError: unknown) => {
      if (active) setError(actionableError(loadError, "The Screen Effect editor could not be opened.", "Return to Screen Effects and reopen the saved effect."));
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [generateId, props.api, props.audioApi, props.create, props.effectId, props.managementApi, props.initialVariantId]);

  const document = state?.document ?? null;
  const selectedVariant = document?.variants.find((variant) => variant.id === selectedVariantId)
    ?? document?.variants[0]
    ?? null;
  const previewVariant = selectedVariant === null ? null : effectiveEffectVariant(selectedVariant, context.assets);
  const assetDurations = useMemo(
    () => new Map(context.assets.map((asset) => [asset.id, asset.durationMs] as const)),
    [context.assets]
  );
  const validation = document === null ? null : screenEffectDocumentSchema.safeParse(document);
  const dirty = state !== null && isScreenEffectAuthoringDirty(state);
  const currentSet = sets.find((set) => set.effectIds.includes(props.effectId))
    ?? sets.find((set) => set.id === props.setId)
    ?? (props.create ? sets.find((set) => set.active) : undefined);

  const edit = useCallback((update: (document: ScreenEffectDocument) => ScreenEffectDocument) => {
    setState((current) => current === null ? null : applyScreenEffectEdit(current, update));
    setNotice(null);
    setValidationError(null);
    setSimulationRows(null);
    setSimulationError(null);
  }, []);

  const retryEditorContext = useCallback(async () => {
    setContextRetrying(true);
    try {
      setContext(await loadEditorContext(props.managementApi, props.audioApi, context));
    } finally {
      setContextRetrying(false);
    }
  }, [context, props.audioApi, props.managementApi]);

  const reviewForNavigation = useCallback((forNavigation: boolean): DirtyNavigationSaveResult | Promise<DirtyNavigationSaveResult> => {
    setSaveConfirmationOpen(true);
    // Save and leave goes through the same review as Save, and leaves once it is confirmed.
    return forNavigation ? new Promise<DirtyNavigationSaveResult>((resolve) => { leave.current = resolve; }) : false;
  }, []);

  const save = useCallback(async (confirmLiveImpact = false, forNavigation = false): Promise<DirtyNavigationSaveResult> => {
    if (state === null) return false;
    if (saveInFlight.current || (forNavigation && saveConfirmationOpen)) return forNavigation ? { saved: false, error: saveInProgress } : false;
    const leaving = forNavigation || leave.current !== null;
    setError(null);
    setNotice(null);
    const parsed = screenEffectDocumentSchema.safeParse(state.document);
    if (!parsed.success) {
      const error = firstValidationMessage(parsed.error);
      setValidationError(error);
      if (leave.current !== null) {
        setSaveConfirmationOpen(false);
        settleLeave({ saved: false, error });
      }
      return forNavigation ? { saved: false, error } : false;
    }
    if (!confirmLiveImpact && currentSet?.active !== false && (state.savedDocument.enabled || parsed.data.enabled)) {
      return reviewForNavigation(forNavigation);
    }
    saveInFlight.current = true;
    setBusy(true);
    setError(null);
    setNotice(null);
    setValidationError(null);
    try {
      const saved = persisted
        ? await props.api.update(props.effectId, parsed.data, confirmLiveImpact)
        : await props.api.create(parsed.data, currentSet?.id);
      setState((current) => current === null
        ? null
        : reconcileScreenEffectSaved(current, parsed.data, saved));
      setPersisted(true);
      setNotice({ tone: "success", message: "Screen Effect saved." });
      setError(null);
      setSaveConfirmationOpen(false);
      settleLeave(true);
      return true;
    } catch (saveError) {
      setNotice(null);
      // The set went live after the editor opened: the server asks for the review, and nothing has failed.
      if (!confirmLiveImpact && saveError instanceof ManagementHttpError && saveError.code === "SCREEN_EFFECT_LIVE_IMPACT_CONFIRMATION_REQUIRED") {
        return reviewForNavigation(forNavigation);
      }
      const error = actionableError(saveError, "The Screen Effect was not saved. The draft is still here.", "Review the draft and local service, then save again.");
      if (leaving) {
        setSaveConfirmationOpen(false);
        settleLeave({ saved: false, error });
        return { saved: false, error };
      }
      setError(error);
      return false;
    } finally {
      saveInFlight.current = false;
      setBusy(false);
    }
  }, [currentSet, persisted, props.api, props.effectId, reviewForNavigation, saveConfirmationOpen, settleLeave, state]);

  const cancelSaveReview = useCallback(() => {
    if (saveInFlight.current) return;
    setError(null);
    setNotice(null);
    setSaveConfirmationOpen(false);
    settleLeave({ saved: false, error: reviewCancelled });
  }, [settleLeave]);

  const discard = useCallback(() => {
    setState((current) => current === null ? null : revertScreenEffectEdits(current));
    setError(null);
    setValidationError(null);
  }, []);

  const saveForNavigation = useCallback(() => save(false, true), [save]);

  const simulateWeights = useCallback(() => {
    try {
      const enabled = document?.variants.filter((variant) => variant.enabled) ?? [];
      const counts = new Map(document?.variants.map((variant) => [variant.id, 0]) ?? []);
      for (let index = 0; index < 1_000; index += 1) {
        const id = chooseWeightedVariant(enabled, Math.random());
        counts.set(id, (counts.get(id) ?? 0) + 1);
      }
      const totalWeight = enabled.reduce((total, variant) => total + variant.weight, 0);
      setSimulationRows((document?.variants ?? []).map((variant) => {
        const count = counts.get(variant.id) ?? 0;
        return {
          id: variant.id,
          name: variant.name,
          weight: variant.weight,
          expectedPercent: variant.enabled ? variant.weight / totalWeight * 100 : 0,
          count,
          observedPercent: count / 10
        };
      }));
      setSimulationError(null);
    } catch (simulationFailure) {
      setSimulationRows(null);
      setSimulationError(message(simulationFailure, "The local weight simulation could not run. Check that at least one variant is enabled with a valid weight."));
    }
  }, [document]);

  const confirmVariantRemoval = useCallback(() => {
    if (variantRemoval === null || document === null) return;
    const removedIndex = document.variants.findIndex((variant) => variant.id === variantRemoval.id);
    const remainingVariants = document.variants.filter((variant) => variant.id !== variantRemoval.id);
    const nextVariant = remainingVariants[Math.min(Math.max(removedIndex, 0), remainingVariants.length - 1)];
    if (nextVariant === undefined) return;
    edit((current) => removeEffectVariant(current, variantRemoval.id));
    setSelectedVariantId(nextVariant.id);
    setVariantRemoval(null);
  }, [document, edit, variantRemoval]);

  useDirtyNavigationSource({
    id: `screen-effect-editor:${props.effectId}`,
    dirty,
    summary: "Screen Effect draft changes are unsaved.",
    save: saveForNavigation,
    discard
  });

  const feedback = <>
    {notice === null ? null : <ManagementToast notice={notice} onDismiss={() => setNotice(null)} />}
    {error === null ? null : <ManagementErrorToast error={error} onDismiss={() => setError(null)} />}
  </>;
  const feedbackOwner = testOpen ? "test" : saveConfirmationOpen ? "save" : "page";

  if (loading) return <p role="status">Loading Screen Effect editor…</p>;
  if (document === null || state === null || selectedVariant === null) {
    return <div className="management-card"><h2>The Screen Effect editor could not be opened</h2>{error === null ? <p role="alert">The saved definition is unavailable.</p> : <ManagementErrorBanner error={error} />}<Button variant="default" onClick={props.onBack} type="button">Back to Screen Effects</Button></div>;
  }


  return <div className="screen-effect-editor">
    <EditorHeader
      headingRef={editorHeadingRef}
      name={document.name}
      dirty={dirty || !persisted}
      busy={busy}
      canRedo={state.future.length > 0}
      canSave={validation?.success === true && dirty}
      canUndo={state.past.length > 0}
      onBack={props.onBack}
      onPreview={() => preview.current?.play()}
      onRedo={() => setState((current) => current === null ? null : redoScreenEffectEdit(current))}
      onSave={() => void save(false)}
      onTest={() => { setError(null); setNotice(null); setTestOpen(true); }}
      onUndo={() => setState((current) => current === null ? null : undoScreenEffectEdit(current))}
      testDisabled={!persisted || dirty || !document.enabled}
    />
    <p className="screen-effect-editor__set-status">{currentSet?.active ? `Editing active set: ${currentSet.name}` : `Inactive set: ${currentSet?.name ?? "Unavailable"}. Changes will not affect live triggers until activated.`}</p>
    {feedbackOwner === "page" ? feedback : null}
    {validationError === null ? null : <p role="alert">{validationError}</p>}
    {context.failures.length === 0 ? null : (
      <section className="screen-effect-editor__context-error" role="alert">
        <strong>Some editor context could not be loaded.</strong>
        <ul>{context.failures.map((failure) => (
          <li key={failure.source}><strong>{failure.source}:</strong> {failure.detail}</li>
        ))}</ul>
        <p>Data that loaded successfully remains available. Retry before relying on missing assets, routes, or trigger choices.</p>
        <Button variant="default" disabled={contextRetrying} onClick={() => void retryEditorContext()} type="button">{contextRetrying ? "Retrying editor context…" : "Retry editor context"}</Button>
      </section>
    )}
    {validation?.success === false ? <p className="screen-effect-editor__validation" role="status">Draft needs attention: {firstValidationMessage(validation.error)}</p> : null}
    <div className="screen-effect-editor__workspace">
      <aside aria-label="Screen Effect hierarchy" className="screen-effect-editor__variants">
        <h2>Screen Effect sets</h2>
        {sets.map((set) => <details key={set.id} open={set.id === currentSet?.id ? true : undefined}>
          <summary><strong>{set.name}</strong><small>{set.active ? "Live set" : "Inactive set"}</small></summary>
          <ScreenEffectTree documents={[
            ...inventory.filter((effect) => set.effectIds.includes(effect.id) && effect.id !== document.id),
            ...(set.id === currentSet?.id ? [document] : [])
          ]} selectedEffectId={document.id} selectedVariantId={selectedVariant.id} onSelect={(effectId, variantId) => {
            if (effectId === document.id) { setSelectedVariantId(variantId); setInspectorTab("Variant"); }
            else props.onOpenEffect?.(effectId, set.id, variantId);
          }} />
        </details>)}
        <div className="screen-effect-editor__variant-actions">
          <Button variant="light" disabled={document.variants.length >= 50} onClick={() => {
            const id = generateId("variant");
            edit((current) => ({
              ...current,
              variants: [...current.variants, {
                ...createScreenEffectDocument({ id: current.id, name: current.name, defaultVariantId: id }).variants[0]!,
                name: `Variant ${current.variants.length + 1}`,
                enabled: false
              }]
            }));
            setSelectedVariantId(id);
            setInspectorTab("Variant");
          }} ref={variantRemovalFocusFallbackRef} type="button">New variant</Button>
          <Button variant="default" disabled={validation?.success !== true || document.variants.length >= 50} onClick={() => {
            const id = generateId("variant");
            edit((current) => copyScreenEffectVariant(current, selectedVariant.id, { id, name: `${selectedVariant.name} copy` }));
            setSelectedVariantId(id);
            setInspectorTab("Variant");
          }} type="button">Copy variant</Button>
          <Button color="red" variant="subtle" disabled={cannotRemoveEffectVariant(document, selectedVariant)} onClick={() => setVariantRemoval(selectedVariant)} type="button">Remove variant</Button>
          <Button variant="default" onClick={simulateWeights} type="button">Simulate 1,000 selections</Button>
        </div>
        {document.variants.length === 1 ? <p className="screen-effects-field-help">Every effect needs at least one variant.</p> : selectedVariant.enabled && document.variants.filter((variant) => variant.enabled).length === 1 ? <p className="screen-effects-field-help">Enable another variant before removing the only enabled variant.</p> : null}
        {simulationError === null ? null : <p className="screen-effect-editor__simulation-error" role="alert">{simulationError}</p>}
        {simulationRows === null ? null : <div aria-live="polite" className="screen-effect-editor__simulation" role="status" tabIndex={0}>
          <table aria-label="Weight simulation">
            <caption>Weight simulation</caption>
            <thead><tr><th scope="col">Variant</th><th scope="col">Weight</th><th scope="col">Expected</th><th scope="col">Selections</th><th scope="col">Observed</th></tr></thead>
            <tbody>{simulationRows.map((row) => <tr key={row.id}><th scope="row">{row.name}</th><td>{row.weight}</td><td>{formatPercent(row.expectedPercent)}</td><td>{row.count}</td><td>{formatPercent(row.observedPercent)}</td></tr>)}</tbody>
          </table>
        </div>}
      </aside>
      <section aria-label="Effect canvas" className="screen-effect-editor__stage">
        <div className="screen-effect-editor__stage-heading"><strong>{selectedVariant.name}</strong><span>1920 × 1080 · Local preview</span></div>
        <ScreenEffectPreview assetApi={props.assetApi} assetDurations={assetDurations} ref={preview} key={selectedVariant.id} variant={previewVariant!} />
      </section>
      <aside aria-label="Effect inspector" className="screen-effect-editor__inspector">
        <Tabs className="screen-effect-editor__inspector-tabs" value={inspectorTab} onChange={(value) => { if (value === "Variant" || value === "Effect" || value === "Triggers") setInspectorTab(value); }} keepMounted={false}>
          <Tabs.List grow aria-label="Inspector sections">
            {inspectorTabs.map((tab) => <Tabs.Tab key={tab} value={tab} onFocus={() => setInspectorTab(tab)}>{tab}</Tabs.Tab>)}
          </Tabs.List>
          {inspectorTabs.map((tab) => <Tabs.Panel className="screen-effect-editor__panel" key={tab} value={tab} tabIndex={0}>
          {tab !== inspectorTab ? null : <>
        {inspectorTab === "Effect" ? <DocumentPanel document={document} edit={edit} isNew={!persisted} /> : inspectorTab === "Triggers" ? <TriggerPanel context={context} document={document} edit={edit} generateId={generateId} /> : <VariantPanel
        context={context}
        edit={edit}
        onOpenPicker={setPicker}
        onRepairDuration={async (assetId) => {
          const repaired = await props.managementApi.repairAssetDuration?.(assetId);
          if (repaired !== undefined) setContext((current) => ({ ...current, assets: current.assets.map((asset) => asset.id === assetId ? repaired : asset) }));
        }}
        selected={selectedVariant}
        variants={document.variants}
      />}
          </>}
          </Tabs.Panel>)}
        </Tabs>
      </aside>
    </div>
    <AssetPicker
      assetApi={props.assetApi}
      compatibleMediaTypes={picker === "sound" ? soundMediaTypes : visualMediaTypes}
      managementApi={props.managementApi}
      onCancel={() => setPicker(null)}
      onSelect={(assetId, mediaType, item) => {
        const target = picker;
        setPicker(null);
        setContext((current) => ({
          ...current,
          assets: current.assets.some((asset) => asset.id === item.id)
            ? current.assets.map((asset) => asset.id === item.id ? item : asset)
            : [...current.assets, item]
        }));
        if (target === "visual" && mediaType !== "audio" && mediaType !== "font") {
          edit((current) => updateEffectVariant(current, selectedVariant.id, (variant) => ({
            ...variant,
            visual: mediaType === "video"
              ? { mediaType, assetId, layout: defaultLayout(), ...createVideoAudioSettings() }
              : { mediaType, assetId, layout: defaultLayout() },
            visualOutputs: { ...variant.visualOutputs, browserSource: true }
          })));
        }
        if (target === "sound" && mediaType === "audio") {
          edit((current) => updateEffectVariant(current, selectedVariant.id, (variant) => ({
            ...variant,
            sound: { assetId, volume: 1 }
          })));
        }
      }}
      open={picker !== null}
      selectedAssetId={(picker === "visual" ? selectedVariant.visual?.assetId : selectedVariant.sound?.assetId) ?? null}
    />
    <LiveTestDialog
      api={props.api}
      document={document}
      feedback={feedbackOwner === "test" ? feedback : null}
      onClose={() => setTestOpen(false)}
      onCancel={() => { setError(null); setNotice(null); setTestOpen(false); }}
      onError={setError}
      onNotice={setNotice}
      open={testOpen}
      routeNames={context.routeNames}
      variant={selectedVariant}
    />
    <ModalSurface labelledBy="screen-effect-save-impact-title" onCancel={cancelSaveReview} open={saveConfirmationOpen} pending={busy} restoreFocusFallbackRef={editorHeadingRef}>
      <div>{feedbackOwner === "save" ? feedback : null}<ManagementModalTitle>Save live Screen Effect changes?</ManagementModalTitle><p>Saving changes live admission. Current and queued occurrences keep their exact saved snapshot.</p><div className="management-modal__actions"><Button variant="default" disabled={busy} onClick={cancelSaveReview} type="button">Cancel</Button><Button disabled={busy} onClick={() => void save(true)} type="button">Save live changes</Button></div></div>
    </ModalSurface>
    <ModalSurface labelledBy="screen-effect-remove-variant-title" onCancel={() => setVariantRemoval(null)} open={variantRemoval !== null} restoreFocusFallbackRef={variantRemovalFocusFallbackRef}>
      <div>
        <ManagementModalTitle>Remove {variantRemoval?.name} variant?</ManagementModalTitle>
        <p>The variant will be removed from this draft. Save the Screen Effect to persist the change, or use Undo to restore it.</p>
        <div className="management-modal__actions">
          <Button variant="default" onClick={() => setVariantRemoval(null)} type="button">Cancel</Button>
          <Button color="red" onClick={confirmVariantRemoval} type="button">Remove variant</Button>
        </div>
      </div>
    </ModalSurface>
  </div>;
}

function EditorHeader(props: {
  readonly headingRef: React.RefObject<HTMLHeadingElement | null>;
  readonly name: string;
  readonly dirty: boolean;
  readonly busy: boolean;
  readonly canRedo: boolean;
  readonly canSave: boolean;
  readonly canUndo: boolean;
  readonly onBack: () => void;
  readonly onPreview: () => void;
  readonly onRedo: () => void;
  readonly onSave: () => void;
  readonly onTest: () => void;
  readonly onUndo: () => void;
  readonly testDisabled: boolean;
}) {
  return <header className="screen-effect-editor__header">
    <div><Button variant="default" onClick={props.onBack} type="button">Back to Screen Effects</Button><h1 ref={props.headingRef} tabIndex={-1}>{props.name}</h1><p>{props.dirty ? "Unsaved changes" : "All changes saved"}</p></div>
    <div className="screen-effect-editor__actions">
      <Button variant="default" disabled={!props.canUndo} onClick={props.onUndo} type="button">Undo</Button>
      <Button variant="default" disabled={!props.canRedo} onClick={props.onRedo} type="button">Redo</Button>
      <Button variant="default" onClick={props.onPreview} type="button">Preview</Button>
      <Tooltip label="Plays on your live sources and OBS" events={{ hover: true, focus: true, touch: false }} openDelay={300} withinPortal><Button aria-describedby="screen-effect-live-test-hint" variant="default" disabled={props.testDisabled} onClick={props.onTest} type="button">Test saved…</Button></Tooltip>
      <Button disabled={props.busy || !props.canSave} onClick={props.onSave} type="button">Save</Button>
      <small className="screen-effect-editor__live-test-hint" id="screen-effect-live-test-hint">Test saved plays on your live sources and OBS.</small>
    </div>
  </header>;
}

function DocumentPanel({ document, edit, isNew }: {
  readonly document: ScreenEffectDocument;
  readonly edit: (update: (document: ScreenEffectDocument) => ScreenEffectDocument) => void;
  readonly isNew: boolean;
}) {
  return <section aria-labelledby="effect-details-title" className="management-card">
    <h2 id="effect-details-title">Effect details</h2>
    <TextInput label="Name" aria-label="Effect name" maxLength={120} onChange={(event) => { const value = event.currentTarget.value; edit((current) => ({ ...current, name: value })); }} value={document.name} />
    <Textarea label="Description" aria-label="Effect description" maxLength={2000} onChange={(event) => { const value = emptyToNull(event.currentTarget.value); edit((current) => ({ ...current, description: value })); }} value={document.description ?? ""} />
    <TextInput label="Category" aria-label="Effect category" maxLength={80} onChange={(event) => { const value = emptyToNull(event.currentTarget.value); edit((current) => ({ ...current, category: value })); }} value={document.category ?? ""} />
    <div className="screen-effects-fields-inline">
      <TextInput label="Queue priority" aria-label="Queue priority" onChange={(event) => updateNumber(event.currentTarget.valueAsNumber, (value) => edit((current) => ({ ...current, priority: value })))} step={1} type="number" value={document.priority} />
    </div>
    <p className="screen-effects-field-help">Higher numbers are queued first when one event matches multiple effects. Priority does not interrupt an effect that is already playing.</p>
    <Checkbox label="Enabled" checked={document.enabled} disabled={isNew} onChange={(event) => { const enabled = event.currentTarget.checked; edit((current) => ({ ...current, enabled })); }} />
    {isNew ? <p>New effects are saved disabled. Save valid media first, then enable from the inventory.</p> : null}
  </section>;
}

function VariantPanel(props: {
  readonly context: EditorContext;
  readonly edit: (update: (document: ScreenEffectDocument) => ScreenEffectDocument) => void;
  readonly onOpenPicker: (target: PickerTarget) => void;
  readonly onRepairDuration: (assetId: string) => Promise<void>;
  readonly selected: EffectVariant;
  readonly variants: readonly EffectVariant[];
}) {
  const { context, edit, selected } = props;
  const visualAsset = selected.visual === null ? null : context.assets.find((item) => item.id === selected.visual?.assetId) ?? null;
  const soundAsset = selected.sound === null ? null : context.assets.find((item) => item.id === selected.sound?.assetId) ?? null;
  const update = (change: (variant: EffectVariant) => EffectVariant) => edit((current) =>
    updateEffectVariant(current, selected.id, change)
  );
  const expectedPercent = expectedVariantPercent(selected, props.variants);
  return <section aria-labelledby="effect-variant-title" className="management-card screen-effect-variant">
    <h2 id="effect-variant-title">Variant settings</h2><p>Every enabled variant is chosen according to its weight. This variant has a {formatPercent(expectedPercent)} expected chance.</p>
    <div className="screen-effects-fields-inline">
      <TextInput label="Variant name" aria-label="Variant name" maxLength={120} onChange={(event) => { const name = event.currentTarget.value; update((variant) => ({ ...variant, name })); }} value={selected.name} />
      <TextInput label="Weight" aria-label="Variant weight" max={10000} min={1} onChange={(event) => updateNumber(event.currentTarget.valueAsNumber, (value) => update((variant) => ({ ...variant, weight: value })))} type="number" value={selected.weight} />
    </div>
    <MediaDurationControls assetIds={[
      ...(selected.visual?.mediaType === "video" ? [selected.visual.assetId] : []),
      ...(selected.sound === null ? [] : [selected.sound.assetId])
    ]} assets={context.assets} durationMs={selected.durationMs} fallbackDurationMs={10_000}
      mode={selected.durationMode ?? "custom"}
      onChange={({ mode, durationMs }) => update((variant) => ({ ...variant, durationMode: mode, durationMs }))}
      onRepair={props.onRepairDuration} />
    <Checkbox label="Variant enabled" checked={selected.enabled} onChange={(event) => { const enabled = event.currentTarget.checked; update((variant) => ({ ...variant, enabled })); }} />
    <MediaPanel asset={visualAsset} onChoose={() => props.onOpenPicker("visual")} onRemove={() => update((variant) => ({ ...variant, visual: null }))} selected={selected} update={update} />
    <SoundPanel asset={soundAsset} onChoose={() => props.onOpenPicker("sound")} onRemove={() => update((variant) => ({ ...variant, sound: null }))} selected={selected} update={update} />
    <DestinationPanel routeNames={context.routeNames} selected={selected} update={update} />
  </section>;
}

function expectedVariantPercent(variant: EffectVariant, variants: readonly EffectVariant[]): number {
  if (!variant.enabled) return 0;
  const totalWeight = variants.reduce((total, candidate) => candidate.enabled ? total + candidate.weight : total, 0);
  return totalWeight > 0 ? variant.weight / totalWeight * 100 : 0;
}

function cannotRemoveEffectVariant(document: ScreenEffectDocument, variant: EffectVariant): boolean {
  return document.variants.length === 1
    || (variant.enabled && document.variants.filter((candidate) => candidate.enabled).length === 1);
}

function formatPercent(percent: number): string {
  const rounded = Math.round(percent * 10) / 10;
  return `${Number.isInteger(rounded) ? rounded.toFixed(0) : rounded.toFixed(1)}%`;
}

function effectiveEffectVariant(variant: EffectVariant, assets: readonly AssetLibraryItem[]): EffectVariant {
  if ((variant.durationMode ?? "custom") !== "media") return variant;
  const byId = new Map(assets.map((asset) => [asset.id, asset]));
  const resolution = resolveMediaDuration({
    mode: "media",
    customDurationMs: variant.durationMs,
    fallbackDurationMs: 10_000,
    maximumDurationMs: 120_000,
    candidates: collectEffectDurationAssetIds(variant).flatMap((assetId) => {
      const asset = byId.get(assetId);
      return asset === undefined ? [] : [{
        assetId, label: asset.displayName, mediaType: asset.mediaType, durationMs: asset.durationMs, eligible: true
      }];
    })
  });
  return { ...variant, durationMs: resolution.durationMs };
}

function MediaPanel({ asset, onChoose, onRemove, selected, update }: {
  readonly asset: AssetLibraryItem | null;
  readonly onChoose: () => void;
  readonly onRemove: () => void;
  readonly selected: EffectVariant;
  readonly update: (change: (variant: EffectVariant) => EffectVariant) => void;
}) {
  const visual = selected.visual;
  return <fieldset className="screen-effect-media">
    <legend>Visual</legend>
    <p>{visual === null ? "No visual selected." : asset === null ? `Unavailable ${visual.mediaType} asset (${visual.assetId})` : `${asset.displayName} · ${visual.mediaType}`}</p>
    <div className="screen-effects-button-row">
      <Button variant="default" onClick={onChoose} type="button">Choose visual asset</Button>
      {visual === null ? null : <Button variant="default" onClick={onRemove} type="button">Remove visual</Button>}
    </div>
    {visual === null ? null : <>
      <LayoutFields selected={selected} update={update} />
      <div className="screen-effects-fields-inline">
        <Checkbox label="OBS Browser Source" checked={selected.visualOutputs.browserSource} onChange={(event) => { const browserSource = event.currentTarget.checked; update((variant) => ({ ...variant, visualOutputs: { ...variant.visualOutputs, browserSource } })); }} />
        <Checkbox label="Desktop overlay" checked={selected.visualOutputs.desktop} onChange={(event) => { const desktop = event.currentTarget.checked; update((variant) => ({ ...variant, visualOutputs: { ...variant.visualOutputs, desktop } })); }} />
      </div>
      {visual.mediaType === "video" ? <MediaAudioControls
        hasSeparateAudio={selected.sound !== null}
        onChange={(value) => update((variant) => ({
          ...variant,
          visual: variant.visual?.mediaType === "video" ? { ...variant.visual, ...value } : variant.visual
        }))}
        value={{ playEmbeddedAudio: visual.playEmbeddedAudio, audioVolume: visual.audioVolume }}
      /> : null}
      {visual.mediaType === "video" && visual.playEmbeddedAudio ? <AudioFadeControls
        fadeInMs={visual.audioFadeInMs}
        fadeOutMs={visual.audioFadeOutMs}
        onChange={(fades) => update((variant) => ({ ...variant, visual: variant.visual?.mediaType === "video" ? { ...variant.visual, audioFadeInMs: fades.fadeInMs, audioFadeOutMs: fades.fadeOutMs } : variant.visual }))}
      /> : null}
    </>}
  </fieldset>;
}

function LayoutFields({ selected, update }: {
  readonly selected: EffectVariant;
  readonly update: (change: (variant: EffectVariant) => EffectVariant) => void;
}) {
  if (selected.visual === null) return null;
  return <div className="screen-effects-fields-inline">
    {(["x", "y", "width", "height"] as const).map((field) => <TextInput key={field} label={geometryLabels[field]} aria-label={`Visual ${field}`} onChange={(event) => updateNumber(event.currentTarget.valueAsNumber, (value) => update((variant) => ({ ...variant, visual: variant.visual === null ? null : { ...variant.visual, layout: { ...variant.visual.layout, [field]: value } } })))} type="number" value={selected.visual!.layout[field]} />)}
  </div>;
}

function SoundPanel({ asset, onChoose, onRemove, selected, update }: {
  readonly asset: AssetLibraryItem | null;
  readonly onChoose: () => void;
  readonly onRemove: () => void;
  readonly selected: EffectVariant;
  readonly update: (change: (variant: EffectVariant) => EffectVariant) => void;
}) {
  return <fieldset>
    <legend>Separate sound</legend>
    <p>{selected.sound === null ? "No separate sound selected." : asset === null ? `Unavailable audio asset (${selected.sound.assetId})` : asset.displayName}</p>
    <div className="screen-effects-button-row">
      <Button variant="default" onClick={onChoose} type="button">Choose sound asset</Button>
      {selected.sound === null ? null : <Button variant="default" onClick={onRemove} type="button">Remove sound</Button>}
    </div>
    {selected.sound === null ? null : <>
      <MediaVolumeControl label="Sound volume" value={selected.sound.volume} onChange={(value) => update((variant) => ({ ...variant, sound: variant.sound === null ? null : { ...variant.sound, volume: value } }))} />
      <AudioFadeControls fadeInMs={selected.sound.fadeInMs} fadeOutMs={selected.sound.fadeOutMs} onChange={(fades) => update((variant) => ({ ...variant, sound: variant.sound === null ? null : { ...variant.sound, ...fades } }))} />
    </>}
  </fieldset>;
}

function DestinationPanel({ routeNames, selected, update }: {
  readonly routeNames: ReadonlyMap<string, string>;
  readonly selected: EffectVariant;
  readonly update: (change: (variant: EffectVariant) => EffectVariant) => void;
}) {
  const hasAudio = selected.sound !== null || (selected.visual?.mediaType === "video" && selected.visual.playEmbeddedAudio);
  return <fieldset>
    <legend>Audio destinations</legend>
    <p>Soundtrack and separate sound share these explicit destinations.</p>
    <Checkbox label="OBS Browser Source audio" checked={selected.outputs.browserSource} disabled={!hasAudio} onChange={(event) => { const browserSource = event.currentTarget.checked; update((variant) => ({ ...variant, outputs: { ...variant.outputs, browserSource } })); }} />
    {[...routeNames].map(([routeId, name]) => <Checkbox key={routeId} label={name} checked={selected.outputs.deviceRouteIds.includes(routeId)} disabled={!hasAudio} onChange={(event) => { const checked = event.currentTarget.checked; update((variant) => ({
      ...variant,
      outputs: { ...variant.outputs, deviceRouteIds: checked ? [...variant.outputs.deviceRouteIds, routeId] : variant.outputs.deviceRouteIds.filter((id) => id !== routeId) }
    })); }} />)}
    {selected.outputs.deviceRouteIds.filter((id) => !routeNames.has(id)).map((id) => <p key={id}>Unavailable audio route: {id}</p>)}
    {routeNames.size === 0 ? <p>No named device routes are available. Configure them in Settings.</p> : null}
  </fieldset>;
}

function TriggerPanel({ context, document, edit, generateId }: {
  readonly context: EditorContext;
  readonly document: ScreenEffectDocument;
  readonly edit: (update: (document: ScreenEffectDocument) => ScreenEffectDocument) => void;
  readonly generateId: (prefix: string) => string;
}) {
  /** Adds a binding unless the effect already has one with the same trigger; returns whether it was added. */
  function add(binding: EffectBinding): boolean {
    const identity = eventTriggerSelectorIdentity(binding.selector);
    if (document.bindings.some((existing) => eventTriggerSelectorIdentity(existing.selector) === identity)) return false;
    edit((current) => ({ ...current, bindings: [...current.bindings, binding] }));
    return true;
  }
  return <section aria-labelledby="effect-triggers-title" className="management-card screen-effect-triggers">
    <header><h2 id="effect-triggers-title">Trusted triggers</h2><p>Stream events from any active event source, saved Twitch rewards, and explicitly configured Streamer.bot subscriptions can trigger effects.</p></header>
    <ul>{document.bindings.map((binding) => <li key={binding.id}>
      <span>{bindingLabel(binding)}</span>
      <strong>{bindingAvailable(binding, context) ? "Configured" : "Unavailable — review event source setup"}</strong>
      <Button variant="default" onClick={() => edit((current) => ({ ...current, bindings: current.bindings.filter((item) => item.id !== binding.id) }))} type="button">Remove trigger</Button>
    </li>)}</ul>
    {document.bindings.length === 0 ? <p>No trigger configured. The effect can only be previewed or explicitly tested.</p> : null}
    <AddTriggerControls add={add} context={context} generateId={generateId} />
    <a href="/manage/event-sources">Review event source and subscription setup</a>
  </section>;
}

type EventTriggerSource = "any" | "twitch" | "streamerbot";

function AddTriggerControls({ add, context, generateId }: {
  readonly add: (binding: EffectBinding) => boolean;
  readonly context: EditorContext;
  readonly generateId: (prefix: string) => string;
}) {
  const [duplicate, setDuplicate] = useState(false);
  function addUnique(binding: EffectBinding): boolean {
    const added = add(binding);
    setDuplicate(!added);
    return added;
  }
  return <>
    <EventTriggerAdder add={addUnique} generateId={generateId} />
    <IntegrationTriggerAdders add={addUnique} context={context} generateId={generateId} />
    {duplicate ? <p role="status">This effect already has that trigger.</p> : null}
  </>;
}

function EventTriggerAdder({ add, generateId }: {
  readonly add: (binding: EffectBinding) => boolean;
  readonly generateId: (prefix: string) => string;
}) {
  const [eventType, setEventType] = useState<StreamEventType>("follow");
  const [source, setSource] = useState<EventTriggerSource>("any");
  const [conditions, setConditions] = useState<readonly EditableEventCondition[]>([]);
  const [draftError, setDraftError] = useState<string | null>(null);
  const invalid = draftError !== null || validateAuthoredAlertConditions(eventType, conditions).length > 0;
  return <fieldset className="screen-effect-event-trigger">
    <legend>Stream event</legend>
    <div className="screen-effect-trigger-adders">
      <NativeSelect label="Event type" onChange={(event) => { setEventType(event.currentTarget.value as StreamEventType); setConditions([]); }} value={eventType}>{streamEventTypes.map((type) => <option key={type} value={type}>{formatStreamEventType(type)}</option>)}</NativeSelect>
      <NativeSelect label="Event source" onChange={(event) => setSource(event.currentTarget.value as EventTriggerSource)} value={source}><option value="any">Any active source</option><option value="twitch">Twitch</option><option value="streamerbot">Streamer.bot</option></NativeSelect>
    </div>
    <EventConditionList conditions={conditions} eventType={eventType} heading="Event conditions" onChange={setConditions} onDraftError={setDraftError} />
    <Button variant="default" disabled={invalid} onClick={() => {
      if (invalid) return;
      if (add({ id: generateId("binding"), selector: { match: { kind: "canonical", type: eventType }, sources: source === "any" ? "any" : [source], conditions } })) setConditions([]);
    }} type="button">Add event trigger</Button>
  </fieldset>;
}

function IntegrationTriggerAdders({ add, context, generateId }: {
  readonly add: (binding: EffectBinding) => boolean;
  readonly context: EditorContext;
  readonly generateId: (prefix: string) => string;
}) {
  const [rewardId, setRewardId] = useState("");
  const [streamerSelection, setStreamerSelection] = useState("");
  const streamerBot = context.streamerBot;
  const streamerOptions = streamerBot === null ? [] : streamerBot.selected.flatMap((selection) =>
    selection.eventTypes.flatMap((eventType) =>
      isStreamerBotSubscriptionAvailable(streamerBot, selection.sourceKey, eventType)
        ? [{
            value: JSON.stringify([selection.sourceKey, eventType]),
            label: `${selection.sourceKey} / ${eventType}`,
            sourceKey: selection.sourceKey,
            eventType
          }]
        : []
    )
  );
  return <div className="screen-effect-trigger-adders">
    <NativeSelect label="Twitch reward" aria-label="Twitch reward" onChange={(event) => setRewardId(event.currentTarget.value)} value={rewardId}><option value="">Choose a configured reward</option>{context.rewards.map((reward) => <option key={reward.id} value={reward.id}>{reward.title}</option>)}</NativeSelect>
    <Button variant="default" disabled={rewardId === "" || context.twitch?.connected !== true} onClick={() => {
      if (context.twitch?.connected !== true || rewardId === "") return;
      add({ id: generateId("binding"), selector: { match: { kind: "twitch-reward", broadcasterId: context.twitch.account.accountId, rewardId }, sources: "any", conditions: [] } });
      setRewardId("");
    }} type="button">Add reward trigger</Button>
    <NativeSelect label="Streamer.bot event" aria-label="Streamer.bot event" onChange={(event) => setStreamerSelection(event.currentTarget.value)} value={streamerSelection}><option value="">Choose a configured subscription</option>{streamerOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</NativeSelect>
    <Button variant="default" disabled={streamerSelection === "" || context.streamerBot === null} onClick={() => {
      const option = streamerOptions.find((candidate) => candidate.value === streamerSelection);
      if (option === undefined || context.streamerBot === null) return;
      add({ id: generateId("binding"), selector: { match: { kind: "external", providerKind: "streamerbot", sourceKey: option.sourceKey, eventType: option.eventType }, sources: "any", conditions: [] } });
      setStreamerSelection("");
    }} type="button">Add Streamer.bot trigger</Button>
  </div>;
}

function LiveTestDialog({ api, document, feedback, onCancel, onClose, onError, onNotice, open, routeNames, variant }: {
  readonly api: ScreenEffectsApi;
  readonly document: ScreenEffectDocument;
  readonly feedback: React.ReactNode;
  readonly onCancel: () => void;
  readonly onClose: () => void;
  readonly onError: (error: ActionableManagementError | null) => void;
  readonly onNotice: (notice: ManagementToastNotice | null) => void;
  readonly open: boolean;
  readonly routeNames: ReadonlyMap<string, string>;
  readonly variant: EffectVariant;
}) {
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const destinations = useMemo(() => effectDestinationNames(variant, routeNames), [routeNames, variant]);
  async function send() {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    onError(null);
    onNotice(null);
    try {
      const result = await api.test(document.id, variant.id, true);
      if (result.status === "queued") {
        onNotice({ tone: "warning", message: `Saved test queued as ${result.occurrenceId ?? "a new occurrence"}. Pause or DND may hold it; review Operator for authoritative state.` });
        onError(null);
        onClose();
      } else if (result.status === "pending") {
        onNotice({ tone: "warning", message: `Manual event accepted; delivery is pending. Reference ${result.busId}.`, detail: "Review Event intake in Diagnostics. Do not resend while this accepted event's outcome is unknown." });
        onError(null);
        onClose();
      } else {
        onError(actionableError(new Error(`Saved test was not queued: ${result.status.replace("-", " ")}.`), "Saved test was not queued", "Review module enablement, outputs and Operator state before testing again."));
      }
    } catch (testError) {
      onError(actionableError(testError, "The live Screen Effect test did not start.", "Review outputs and the local service before testing again."));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  return <ModalSurface labelledBy="screen-effect-live-test-title" onCancel={() => { if (!inFlight.current) onCancel(); }} open={open} pending={busy}>
    <div>
      {feedback}
      <p className="management-eyebrow">Explicit live output</p>
      <ManagementModalTitle>Test saved Screen Effect?</ManagementModalTitle>
      <p className="screen-effect-editor__live-test-warning" role="note"><strong>Plays on your live sources and OBS.</strong> Viewers will see and hear this test, including its audio.</p>
      <p>Saved input · The saved {variant.name} variant is used exactly; weighted selection is not rerun.</p>
      <p>Selected destinations (current connection and device readiness are checked when you confirm):</p>
      {destinations.length === 0 ? <p role="alert">No destination is selected.</p> : <ul>{destinations.map((destination) => <li key={destination}>{destination}</li>)}</ul>}
      <div className="management-modal__actions"><Button variant="default" disabled={busy} onClick={() => { if (!inFlight.current) onCancel(); }} type="button">Cancel</Button><Button disabled={busy || destinations.length === 0} onClick={() => void send()} type="button">Confirm live test</Button></div>
    </div>
  </ModalSurface>;
}

async function loadEditorContext(
  managementApi: ManagementApi,
  audioApi: AudioApi,
  previous: EditorContext = emptyContext
): Promise<EditorContext> {
  const [assetsResult, audioResult, twitchStatusResult, streamerResult] = await Promise.allSettled([
    managementApi.listAssetLibraryItems(),
    audioApi.getStatus(),
    managementApi.getTwitchStatus(),
    loadStreamerBotContext(managementApi)
  ]);
  let rewardsResult: PromiseSettledResult<readonly TwitchCustomReward[]> | null = null;
  if (twitchStatusResult.status === "fulfilled") {
    if (twitchStatusResult.value.connected) {
      const [rewardEnvelopeResult] = await Promise.allSettled([managementApi.getTwitchCustomRewards()]);
      rewardsResult = rewardEnvelopeResult.status === "fulfilled"
        ? { status: "fulfilled", value: rewardEnvelopeResult.value.rewards }
        : rewardEnvelopeResult;
    } else {
      rewardsResult = { status: "fulfilled", value: [] };
    }
  }
  const failures = [
    toContextFailure("Asset library", assetsResult, "The asset library could not be loaded."),
    toContextFailure("Audio outputs", audioResult, "Audio output routes could not be loaded."),
    toContextFailure("Twitch connection", twitchStatusResult, "Twitch connection status could not be loaded."),
    ...(rewardsResult === null
      ? []
      : [toContextFailure("Twitch rewards", rewardsResult, "Twitch rewards could not be loaded.")]),
    toContextFailure("Streamer.bot events", streamerResult, "Streamer.bot subscriptions could not be loaded.")
  ].filter((failure): failure is EditorContextFailure => failure !== null);
  return {
    assets: assetsResult.status === "fulfilled" ? assetsResult.value : previous.assets,
    routeNames: new Map(audioResult.status === "fulfilled"
      ? audioResult.value.routes.map((status) => [status.route.id, status.route.name] as const)
      : previous.routeNames),
    twitch: twitchStatusResult.status === "fulfilled" ? twitchStatusResult.value : previous.twitch,
    rewards: rewardsResult?.status === "fulfilled" ? rewardsResult.value : previous.rewards,
    streamerBot: streamerResult.status === "fulfilled" ? streamerResult.value : previous.streamerBot,
    failures
  };
}

function toContextFailure(
  source: string,
  result: PromiseSettledResult<unknown>,
  fallback: string
): EditorContextFailure | null {
  return result.status === "fulfilled"
    ? null
    : { source, detail: message(result.reason, fallback) };
}

async function loadStreamerBotContext(managementApi: ManagementApi): Promise<StreamerBotSubscriptionCatalog | null> {
  const providers = await managementApi.listRegisteredProviders("event-source");
  const provider = providers.find((candidate) => candidate.kind === "streamerbot" && candidate.active);
  return provider === undefined ? null : managementApi.getStreamerBotSubscriptions(provider.id);
}

function bindingLabel(binding: EffectBinding): string {
  const { match, sources, conditions } = binding.selector;
  switch (match.kind) {
    case "canonical": return [
      formatStreamEventType(match.type),
      ...conditions.map((condition) => formatAlertConditionSummary(match.type, condition)),
      ...(sources === "any" ? [] : [`${sources.map((source) => source === "twitch" ? "Twitch" : "Streamer.bot").join(" or ")} only`])
    ].join(" · ");
    case "twitch-reward": return `Twitch reward ${match.rewardId}`;
    case "external": return `Streamer.bot ${match.sourceKey} / ${match.eventType}`;
  }
}

function formatStreamEventType(type: StreamEventType): string {
  const label = type.replaceAll("_", " ");
  return label.charAt(0).toUpperCase() + label.slice(1);
}

function bindingAvailable(binding: EffectBinding, context: EditorContext): boolean {
  const { match } = binding.selector;
  switch (match.kind) {
    case "canonical": return true;
    case "twitch-reward":
      return context.twitch?.connected === true
        && context.twitch.account.accountId === match.broadcasterId
        && context.rewards.some((reward) => reward.id === match.rewardId);
    case "external":
      return context.streamerBot !== null
        && isStreamerBotSubscriptionAvailable(context.streamerBot, match.sourceKey, match.eventType);
  }
}

function effectDestinationNames(variant: EffectVariant, routeNames: ReadonlyMap<string, string>): string[] {
  const names: string[] = [];
  if (variant.visual !== null && variant.visualOutputs.browserSource) names.push("OBS Browser Source visual");
  if (variant.visual !== null && variant.visualOutputs.desktop) names.push("Desktop overlay visual");
  const hasAudio = variant.sound !== null || (variant.visual?.mediaType === "video" && variant.visual.playEmbeddedAudio);
  if (hasAudio && variant.outputs.browserSource) names.push("OBS Browser Source audio");
  if (hasAudio) {
    for (const routeId of variant.outputs.deviceRouteIds) {
      names.push(routeNames.get(routeId) ?? `Unavailable audio route ${routeId}`);
    }
  }
  return names;
}

function defaultLayout() {
  return { x: 0, y: 0, width: 1920, height: 1080, zIndex: 0 };
}

function defaultId(prefix: string): string {
  return `${prefix}-${globalThis.crypto.randomUUID()}`;
}

function emptyToNull(value: string): string | null {
  return value.trim() === "" ? null : value;
}

function updateNumber(value: number, update: (value: number) => void): void {
  if (Number.isFinite(value)) update(value);
}

function firstValidationMessage(error: { readonly issues: readonly { readonly message: string }[] }): string {
  return error.issues[0]?.message ?? "Resolve the highlighted draft values before saving.";
}

function message(error: unknown, fallback: string): string {
  return error instanceof Error && error.message.trim() !== "" ? error.message : fallback;
}
