import { lazy, type ComponentType, type ReactNode } from "react";
import type { AssetApi } from "../assets/AssetManager.js";
import type { AudioApi } from "../audio/audio-api.js";
import type { DataOverlaysApi } from "../data-overlays/data-overlays-api.js";
import type { DataTemplateApi } from "../data-overlays/data-template-api.js";
import type { TwitchDataSourcesApi } from "../data-overlays/twitch-data-sources-api.js";
import type { ManagementApi } from "../management-api.js";
import type { ScreenEffectsApi } from "../screen-effects/screen-effects-api.js";
import type { TimersApi } from "../timers/timers-api.js";

/*
 * One entry per management route. To add a page, add its params to RouteParams and its entry to
 * managementRoutes, then list it in a group's `children` or in primaryRouteIds.
 * Import pages only inside lazyPage(): pages import this module through dirty-navigation.
 */

type NoParams = Readonly<Record<never, never>>;

interface ProviderPageParams {
  readonly providerId?: string;
  readonly setup?: "add";
}

/** Required params come from the path; optional ones come from the query. */
interface RouteParams {
  readonly home: NoParams;
  readonly "event-sources": ProviderPageParams;
  readonly "tts-providers": ProviderPageParams;
  readonly "music-sources": ProviderPageParams;
  readonly "modules-alerts": { readonly setId?: string };
  readonly "modules-screen-effects": { readonly setId?: string };
  readonly "modules-timers": { readonly ownerId?: string };
  readonly "modules-music": NoParams;
  readonly "modules-data-overlays": NoParams;
  readonly "modules-videos": NoParams;
  readonly "alert-safety": NoParams;
  readonly "alert-editor": {
    readonly alertId: string;
    readonly setId?: string;
    readonly eventType?: string;
    readonly targetProfileId?: string;
  };
  readonly "screen-effect-editor": {
    readonly effectId: string;
    readonly variantId?: string;
    readonly setId?: string;
    readonly create?: true;
  };
  readonly data: NoParams;
  readonly assets: NoParams;
  readonly diagnostics: { readonly referenceId?: string };
  readonly settings: NoParams;
}

/** Context every route can carry. */
interface SharedRouteParams {
  readonly diagnosticReferenceId?: string;
  readonly fragment?: string;
}

export type ManagementRouteId = keyof RouteParams;
export type ManagementRouteOf<Id extends ManagementRouteId> = { readonly id: Id } & RouteParams[Id] & SharedRouteParams;
export type ManagementRoute = { [Id in ManagementRouteId]: ManagementRouteOf<Id> }[ManagementRouteId];

type RequiredKey<Params> = { [Key in keyof Params]-?: Partial<Pick<Params, Key>> extends Pick<Params, Key> ? never : Key }[keyof Params];
type PathParam<Id extends ManagementRouteId> = RequiredKey<RouteParams[Id]> & string;
type QueryParamName<Id extends ManagementRouteId> = Exclude<keyof RouteParams[Id], PathParam<Id>>;

/** Routes that open without a path param, so navigation can link to them. */
export type NavigableRouteId = { [Id in ManagementRouteId]: [PathParam<Id>] extends [never] ? Id : never }[ManagementRouteId];

export interface ManagementPageContext {
  readonly assetApi: AssetApi;
  readonly audioApi: AudioApi;
  readonly dataOverlaysApi: DataOverlaysApi | undefined;
  readonly dataTemplateApi: DataTemplateApi | undefined;
  readonly managementApi: ManagementApi;
  readonly onNavigate: (route: ManagementRoute) => void;
  readonly screenEffectsApi: ScreenEffectsApi;
  readonly timersApi: TimersApi;
  readonly twitchSourcesApi: TwitchDataSourcesApi | undefined;
}

/** Reads and writes one query param. `parse` returns undefined to ignore the value. */
export interface QueryParam<Value> {
  readonly name: string;
  readonly parse: (raw: string) => Value | undefined;
  readonly format: (value: Value) => string;
}

interface RouteEntryBase<Id extends ManagementRouteId> {
  readonly label: string;
  readonly title: string;
  readonly description: string;
  readonly path: [PathParam<Id>] extends [never] ? string : `${string}/:${PathParam<Id>}`;
  readonly breadcrumbs?: readonly string[];
  /** Makes this route a navigation group with these links, in order. */
  readonly children?: readonly NavigableRouteId[];
  /** Hides the navigation and page header. */
  readonly focused?: true;
  readonly loading: string;
  readonly render: (route: ManagementRouteOf<Id>, context: ManagementPageContext) => ReactNode;
}

/** Query params are written to the URL in the order listed, then the diagnostic reference unless listed. */
type RouteQuery<Id extends ManagementRouteId> =
  { readonly [Key in QueryParamName<Id>]-?: QueryParam<NonNullable<RouteParams[Id][Key]>> }
  & { readonly diagnosticReferenceId?: QueryParam<string> };

type RouteEntry<Id extends ManagementRouteId> = RouteEntryBase<Id>
  & ([QueryParamName<Id>] extends [never] ? { readonly query?: never } : { readonly query: RouteQuery<Id> });

export const diagnosticParam = text("diagnostic");
const providerQuery = { providerId: text("provider"), setup: constant("setup", "add", "add") } as const;

export const managementRoutes: { readonly [Id in ManagementRouteId]: RouteEntry<Id> } = {
  home: {
    label: "Home",
    title: "Home",
    description: "Complete offline setup and resolve configuration problems.",
    path: "/manage",
    loading: "Loading Home…",
    render: lazyPage(async () => (await import("../home/HomePanel.js")).HomePanel, (_route, { managementApi }) => ({ managementApi }))
  },
  "event-sources": {
    label: "Event sources",
    title: "Event sources",
    description: "Register, validate, and activate services that provide stream events.",
    path: "/manage/event-sources",
    query: providerQuery,
    loading: "Loading Event Sources…",
    render: lazyPage(async () => (await import("../providers/EventSourcesPage.js")).EventSourcesPage, (route, { managementApi }) => ({
      initialProviderId: route.providerId,
      managementApi,
      openSetupOnLoad: route.setup === "add"
    }))
  },
  "tts-providers": {
    label: "TTS providers",
    title: "TTS providers",
    description: "Register, test, and activate text-to-speech services.",
    path: "/manage/tts-providers",
    query: providerQuery,
    loading: "Loading TTS providers…",
    render: lazyPage(async () => (await import("../providers/TtsProvidersPage.js")).TtsProvidersPage, (route, { managementApi }) => ({
      initialProviderId: route.providerId,
      managementApi,
      openSetupOnLoad: route.setup === "add"
    }))
  },
  "music-sources": {
    label: "Music sources",
    title: "Music sources",
    description: "Pair Pear Desktop, validate sources, and monitor Music connection status.",
    path: "/manage/music-sources",
    query: providerQuery,
    loading: "Loading Music sources…",
    render: lazyPage(async () => (await import("../music/MusicSourcesPage.js")).MusicSourcesPage, (route, { managementApi }) => ({
      api: managementApi,
      initialProviderId: route.providerId
    }))
  },
  "modules-alerts": {
    label: "Modules",
    title: "Alerts",
    description: "Configure alert sets, browser-source outputs, and alert behavior.",
    path: "/manage/modules/alerts",
    breadcrumbs: ["Modules", "Alerts"],
    children: [
      "modules-alerts",
      "modules-screen-effects",
      "modules-timers",
      "modules-music",
      "modules-data-overlays",
      "modules-videos",
      "alert-safety"
    ],
    query: { setId: text("set") },
    loading: "Loading Alerts…",
    render: lazyPage(async () => (await import("../alerts/AlertSetsPage.js")).AlertSetsPage, (route, { managementApi, onNavigate }) => ({
      initialSetId: route.setId,
      managementApi,
      onEditAlert: (alert) => onNavigate({
        id: "alert-editor",
        alertId: alert.id,
        setId: alert.setId,
        eventType: alert.eventType,
        targetProfileId: alert.targetProfileIds[0] ?? "landscape"
      })
    }))
  },
  "modules-screen-effects": {
    label: "Screen Effects",
    title: "Screen Effects",
    description: "Author trusted local visual and audio effects without merging them into Alerts.",
    path: "/manage/modules/screen-effects",
    breadcrumbs: ["Modules", "Screen Effects"],
    query: { setId: text("set") },
    loading: "Loading Screen Effects…",
    render: lazyPage(async () => (await import("../screen-effects/ScreenEffectsPage.js")).ScreenEffectsPage, (route, { onNavigate, screenEffectsApi }) => ({
      api: screenEffectsApi,
      initialSetId: route.setId,
      onEdit: (effectId, create, setId, variantId) => onNavigate({
        id: "screen-effect-editor",
        effectId,
        ...(setId === undefined ? {} : { setId }),
        ...(variantId === undefined ? {} : { variantId }),
        ...(create ? { create: true } : {})
      })
    }))
  },
  "modules-timers": {
    label: "Timers",
    title: "Timers",
    description: "Create reusable timers, control active runs, and configure timer overlays.",
    path: "/manage/modules/timers",
    breadcrumbs: ["Modules", "Timers"],
    query: { ownerId: text("ownerId") },
    loading: "Loading Timers…",
    render: lazyPage(async () => (await import("../timers/TimersPage.js")).TimersPage, (route, { assetApi, audioApi, managementApi, timersApi }) => ({
      api: timersApi,
      assetApi,
      audioApi,
      managementApi,
      ownerId: route.ownerId
    }))
  },
  "modules-music": {
    label: "Music",
    title: "Music",
    description: "Configure Music appearance, branding, and Advanced CSS for each output profile.",
    path: "/manage/modules/music",
    breadcrumbs: ["Modules", "Music"],
    loading: "Loading Music appearance…",
    render: lazyPage(async () => (await import("../music/MusicPage.js")).MusicPage, (_route, { assetApi, managementApi }) => ({ api: managementApi, assetApi }))
  },
  "modules-data-overlays": {
    label: "Data Overlays",
    title: "Data Overlays",
    description: "Create reusable canvases with shared values and goals.",
    path: "/manage/modules/data-overlays",
    breadcrumbs: ["Modules", "Data Overlays"],
    loading: "Loading Data Overlays…",
    render: lazyPage(async () => (await import("../data-overlays/DataOverlaysPage.js")).DataOverlaysPage, (_route, context) => ({
      api: context.dataOverlaysApi,
      assetApi: context.assetApi,
      managementApi: context.managementApi,
      templateApi: context.dataTemplateApi,
      twitchSourcesApi: context.twitchSourcesApi
    }))
  },
  "modules-videos": {
    label: "Videos",
    title: "Videos",
    description: "Queue and play viewer video requests.",
    path: "/manage/modules/videos",
    breadcrumbs: ["Modules", "Videos"],
    loading: "Loading Videos…",
    render: lazyPage(async () => (await import("../videos/VideosPage.js")).VideosPage, (_route, { audioApi, managementApi }) => ({ audioApi, managementApi }))
  },
  "alert-safety": {
    label: "Safety",
    title: "Alert safety",
    description: "Configure shared rendered-text and text-to-speech moderation.",
    path: "/manage/modules/alerts/safety",
    breadcrumbs: ["Modules", "Alerts", "Safety"],
    loading: "Loading Alert safety…",
    render: lazyPage(async () => (await import("../alerts/safety/AlertSafetyPage.js")).AlertSafetyPage, (_route, { managementApi }) => ({ managementApi }))
  },
  "alert-editor": {
    label: "Alert editor",
    title: "Alert editor",
    description: "Edit alert content and target-profile layouts.",
    path: "/manage/modules/alerts/editor/:alertId",
    breadcrumbs: ["Modules", "Alerts", "Alert editor"],
    focused: true,
    query: { setId: text("set"), eventType: text("event"), targetProfileId: text("profile") },
    loading: "Loading alert editor…",
    render: lazyPage(async () => (await import("../alerts/editor/AlertEditorPage.js")).AlertEditorPage, (route, { assetApi, audioApi, managementApi, onNavigate }) => ({
      alertId: route.alertId,
      assetApi,
      audioApi,
      managementApi,
      onBack: (loadedSetId) => {
        const setId = loadedSetId ?? route.setId;
        onNavigate({ id: "modules-alerts", ...(setId === undefined ? {} : { setId }) });
      },
      onOpenAlert: (alertId, targetProfileId) => onNavigate({
        id: "alert-editor",
        alertId,
        ...(route.setId === undefined ? {} : { setId: route.setId }),
        targetProfileId
      }),
      targetProfileId: route.targetProfileId
    }))
  },
  "screen-effect-editor": {
    label: "Screen Effect editor",
    title: "Screen Effect editor",
    description: "Edit one Screen Effect definition and its bounded variants.",
    path: "/manage/modules/screen-effects/editor/:effectId",
    breadcrumbs: ["Modules", "Screen Effects", "Effect editor"],
    focused: true,
    query: {
      variantId: text("variant"),
      setId: text("set"),
      diagnosticReferenceId: diagnosticParam,
      create: constant("new", "1", true)
    },
    loading: "Loading Screen Effect editor…",
    render: lazyPage(async () => (await import("../screen-effects/ScreenEffectEditor.js")).ScreenEffectEditor, (route, { assetApi, audioApi, managementApi, onNavigate, screenEffectsApi }) => ({
      api: screenEffectsApi,
      assetApi,
      audioApi,
      create: route.create === true,
      effectId: route.effectId,
      initialVariantId: route.variantId,
      managementApi,
      onBack: () => onNavigate({ id: "modules-screen-effects", ...(route.setId === undefined ? {} : { setId: route.setId }) }),
      onOpenEffect: (effectId, setId, variantId) => onNavigate({ id: "screen-effect-editor", effectId, setId, variantId }),
      setId: route.setId
    }))
  },
  data: {
    label: "Data",
    title: "Data",
    description: "Manage shared values, goals, reset groups and Operator pins.",
    path: "/manage/data",
    loading: "Loading Data…",
    render: lazyPage(async () => (await import("../data-overlays/DataPage.js")).DataPage, (_route, { dataOverlaysApi, twitchSourcesApi }) => ({ api: dataOverlaysApi, twitchSourcesApi }))
  },
  assets: {
    label: "Assets",
    title: "Assets",
    description: "Review reusable media and where each asset is used.",
    path: "/manage/assets",
    loading: "Loading asset library...",
    render: lazyPage(async () => (await import("../assets/AssetManager.js")).AssetManager, (_route, { assetApi, managementApi }) => ({ assetApi, managementApi }))
  },
  diagnostics: {
    label: "Diagnostics",
    title: "Diagnostics",
    description: "Investigate actionable problems, events, and redacted runtime logs.",
    path: "/manage/diagnostics",
    query: { diagnosticReferenceId: diagnosticParam, referenceId: text("reference") },
    loading: "Loading Diagnostics…",
    render: lazyPage(async () => (await import("../diagnostics/DiagnosticsPanel.js")).DiagnosticsPanel, (route, { managementApi }) => ({
      initialReferenceId: route.referenceId,
      managementApi
    }))
  },
  settings: {
    label: "Settings",
    title: "Settings",
    description: "Manage local preferences, data, backup, restore, and maintenance.",
    path: "/manage/settings",
    loading: "Loading Settings…",
    render: lazyPage(async () => (await import("../settings/SettingsPanel.js")).SettingsPanel, (_route, { audioApi, managementApi }) => ({ audioApi, managementApi }))
  }
};

/** Top-level navigation, in order. */
export const primaryRouteIds: readonly NavigableRouteId[] = [
  "home",
  "event-sources",
  "tts-providers",
  "music-sources",
  "modules-alerts",
  "data",
  "assets",
  "diagnostics",
  "settings"
];

function lazyPage<Route, Props extends object>(
  load: () => Promise<ComponentType<Props>>,
  toProps: (route: Route, context: ManagementPageContext) => Props
): (route: Route, context: ManagementPageContext) => ReactNode {
  const Page = lazy(async () => ({ default: await load() }));
  return (route, context) => <Page {...toProps(route, context)} />;
}

function text(name: string): QueryParam<string> {
  return { name, parse: (raw) => raw === "" ? undefined : raw, format: (value) => value };
}

/** Accepts only `raw`, which stands for `value`. */
function constant<const Value>(name: string, raw: string, value: Value): QueryParam<Value> {
  return { name, parse: (candidate) => candidate === raw ? value : undefined, format: () => raw };
}
