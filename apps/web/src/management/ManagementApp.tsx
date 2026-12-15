import { Button } from "@mantine/core";
import { Suspense, useMemo, type MouseEvent } from "react";
import { defaultAudioApi, type AudioApi } from "./audio/audio-api.js";
import type { AssetApi } from "./assets/AssetManager.js";
import type { DataOverlaysApi } from "./data-overlays/data-overlays-api.js";
import type { DataTemplateApi } from "./data-overlays/data-template-api.js";
import type { TwitchDataSourcesApi } from "./data-overlays/twitch-data-sources-api.js";
import { PageHeader } from "./foundation/PageHeader.js";
import { StatusBadge } from "./foundation/StatusBadge.js";
import { createHttpManagementApi, type ManagementApi } from "./management-api.js";
import { DirtyNavigationProvider, useManagementNavigation } from "./navigation/dirty-navigation.js";
import { ManagementNavigation } from "./navigation/ManagementNavigation.js";
import {
  getManagementPage,
  getManagementRouteDefinition,
  parseManagementRoute,
  type ManagementPageContext
} from "./routing/management-route.js";
import { defaultScreenEffectsApi, type ScreenEffectsApi } from "./screen-effects/screen-effects-api.js";
import { defaultTimersApi, type TimersApi } from "./timers/timers-api.js";

export interface ManagementAppProps {
  readonly dataTemplateApi?: DataTemplateApi | undefined;
  readonly twitchSourcesApi?: TwitchDataSourcesApi | undefined;
  readonly dataOverlaysApi?: DataOverlaysApi | undefined;
  readonly audioApi?: AudioApi;
  readonly assetApi: AssetApi;
  readonly managementApi?: ManagementApi | undefined;
  readonly screenEffectsApi?: ScreenEffectsApi | undefined;
  readonly timersApi?: TimersApi | undefined;
}

export function ManagementApp(props: ManagementAppProps) {
  const resolvedManagementApi = useMemo(() => props.managementApi ?? createHttpManagementApi(), [props.managementApi]);
  return (
    <DirtyNavigationProvider>
      <ManagementAppContent
        assetApi={props.assetApi}
        audioApi={props.audioApi ?? defaultAudioApi}
        managementApi={resolvedManagementApi}
        screenEffectsApi={props.screenEffectsApi ?? defaultScreenEffectsApi}
        timersApi={props.timersApi ?? defaultTimersApi}
        dataTemplateApi={props.dataTemplateApi}
        twitchSourcesApi={props.twitchSourcesApi}
        dataOverlaysApi={props.dataOverlaysApi}
      />
    </DirtyNavigationProvider>
  );
}

function ManagementAppContent(apis: Omit<ManagementPageContext, "onNavigate">) {
  const navigation = useManagementNavigation();
  const definition = getManagementRouteDefinition(navigation.route);
  const { loading, page } = getManagementPage(navigation.route, { ...apis, onNavigate: navigation.requestNavigation });

  function handleInternalLinkClick(event: MouseEvent<HTMLDivElement>) {
    if (
      event.defaultPrevented
      || event.button !== 0
      || event.metaKey
      || event.ctrlKey
      || event.shiftKey
      || event.altKey
      || !(event.target instanceof Element)
    ) {
      return;
    }

    const anchor = event.target.closest("a");
    if (!(anchor instanceof HTMLAnchorElement) || anchor.hasAttribute("download")) {
      return;
    }

    const target = anchor.getAttribute("target");
    if (target !== null && target !== "" && target !== "_self") {
      return;
    }

    const destination = new URL(anchor.href, window.location.href);
    if (
      destination.origin !== window.location.origin
      || (destination.pathname !== "/manage" && !destination.pathname.startsWith("/manage/"))
    ) {
      return;
    }

    event.preventDefault();
    navigation.requestNavigation(parseManagementRoute(`${destination.pathname}${destination.search}${destination.hash}`));
  }

  return (
    <div className="app-shell" onClickCapture={handleInternalLinkClick}>
      {definition.focused ? null : <ManagementNavigation activeRoute={navigation.route} onNavigate={navigation.requestNavigation} />}
      <main className={definition.focused ? "management-main management-main--focused" : "management-main"}>
        {definition.focused ? null : <PageHeader
          action={(
            <Button component="a" variant="default" className="surface-switch-link" href="/operator">
              Open Operator Console
            </Button>
          )}
          breadcrumbs={definition.breadcrumbs}
          description={definition.description}
          status={<StatusBadge label="Local" tone="positive" />}
          title={definition.title}
        />}
        {navigation.route.diagnosticReferenceId === undefined ? null : (
          <p aria-label="Diagnostics context" className="management-diagnostic-context" role="status">
            Opened from Diagnostics. Reference <code>{navigation.route.diagnosticReferenceId}</code>. Review the highlighted configuration and validation state.
          </p>
        )}
        <section
          aria-label={`${definition.title} content`}
          className={definition.focused ? "management-route-content management-route-content--focused" : "management-route-content"}
        >
          {/* Keyed so the previous page unmounts at once instead of staying hidden while the next one loads. */}
          <Suspense key={navigation.route.id} fallback={<p role="status">{loading}</p>}>{page}</Suspense>
        </section>
      </main>
      {navigation.guard}
    </div>
  );
}
