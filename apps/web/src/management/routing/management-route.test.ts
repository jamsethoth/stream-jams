import { describe, expect, it } from "vitest";
import {
  formatManagementRoute,
  getManagementRouteDefinition,
  managementPrimaryRoutes,
  parseManagementRoute,
  type ManagementRoute,
  type ManagementRouteId
} from "./management-route.js";

describe("management route model", () => {
  it.each([
    ["/manage", "home"],
    ["/manage/event-sources", "event-sources"],
    ["/manage/tts-providers", "tts-providers"],
    ["/manage/music-sources", "music-sources"],
    ["/manage/modules/alerts", "modules-alerts"],
    ["/manage/modules/screen-effects", "modules-screen-effects"],
    ["/manage/modules/timers", "modules-timers"],
    ["/manage/data", "data"],
    ["/manage/modules/data-overlays", "modules-data-overlays"],
    ["/manage/modules/videos", "modules-videos"],
    ["/manage/modules/alerts/safety", "alert-safety"],
    ["/manage/assets", "assets"],
    ["/manage/diagnostics", "diagnostics"],
    ["/manage/settings", "settings"]
  ] as const)("parses %s as %s", (path, expectedId) => {
    expect(parseManagementRoute(path).id).toBe(expectedId);
  });

  it("falls back to Home for unknown paths", () => {
    expect(parseManagementRoute("/not-a-real-page")).toEqual(parseManagementRoute("/manage"));
    expect(parseManagementRoute("/legacy/modules")).toEqual({ id: "home" });
    expect(parseManagementRoute("/legacy/overlays")).toEqual({ id: "home" });
    expect(parseManagementRoute("/legacy/playback")).toEqual({ id: "home" });
  });

  it("formats stable route IDs without using editable labels", () => {
    expect(formatManagementRoute({ id: "modules-alerts" })).toBe("/manage/modules/alerts");
    expect(managementPrimaryRoutes.map((route) => route.label)).toEqual([
      "Home",
      "Event sources",
      "TTS providers",
      "Music sources",
      "Modules",
      "Data",
      "Assets",
      "Diagnostics",
      "Settings"
    ]);
    expect(managementPrimaryRoutes.map((route) => route.id)).toEqual([
      "home",
      "event-sources",
      "tts-providers",
      "music-sources",
      "modules-alerts",
      "data",
      "assets",
      "diagnostics",
      "settings"
    ]);
  });

  it("formats the nested alert safety route and exposes its breadcrumbs", () => {
    expect(formatManagementRoute({ id: "alert-safety" })).toBe("/manage/modules/alerts/safety");
    expect(getManagementRouteDefinition({ id: "alert-safety" })).toMatchObject({
      id: "alert-safety",
      breadcrumbs: ["Modules", "Alerts", "Safety"]
    });
    expect(managementPrimaryRoutes.find((route) => route.id === "modules-alerts")?.childRoutes.map((route) => route.id)).toEqual([
      "modules-alerts",
      "modules-screen-effects",
      "modules-timers",
      "modules-music",
      "modules-data-overlays",
      "modules-videos",
      "alert-safety"
    ]);
  });

  it("round-trips the Videos route", () => {
    expect(formatManagementRoute({ id: "modules-videos" })).toBe("/manage/modules/videos");
    expect(parseManagementRoute("/manage/modules/videos")).toEqual({ id: "modules-videos" });
    expect(getManagementRouteDefinition({ id: "modules-videos" }).breadcrumbs).toEqual(["Modules", "Videos"]);
  });

  it("round-trips the Music appearance route", () => {
    expect(formatManagementRoute({ id: "modules-music" })).toBe("/manage/modules/music");
    expect(parseManagementRoute("/manage/modules/music")).toEqual({ id: "modules-music" });
    expect(getManagementRouteDefinition({ id: "modules-music" }).breadcrumbs).toEqual(["Modules", "Music"]);
  });

  it("round-trips focused Screen Effect editor routes", () => {
    const existing = { id: "screen-effect-editor", effectId: "effect/confetti", setId: "set gaming", variantId: "variant/confetti" } as const;
    const creating = { id: "screen-effect-editor", effectId: "effect new", create: true } as const;

    expect(formatManagementRoute(existing)).toBe("/manage/modules/screen-effects/editor/effect%2Fconfetti?variant=variant%2Fconfetti&set=set+gaming");
    expect(parseManagementRoute(formatManagementRoute(existing))).toEqual(existing);
    expect(formatManagementRoute(creating)).toBe("/manage/modules/screen-effects/editor/effect%20new?new=1");
    expect(parseManagementRoute(formatManagementRoute(creating))).toEqual(creating);
  });

  it("parses a focused alert editor route with decoded query context", () => {
    expect(
      parseManagementRoute(
        "/manage/modules/alerts/editor/alert%2Ffollow?profile=vertical&event=channel_point_redemption&set=set%20main"
      )
    ).toEqual({
      id: "alert-editor",
      alertId: "alert/follow",
      setId: "set main",
      eventType: "channel_point_redemption",
      targetProfileId: "vertical"
    });
    expect(parseManagementRoute("/manage/modules/alerts/editor/alert-follow")).toEqual({
      id: "alert-editor",
      alertId: "alert-follow"
    });
    expect(parseManagementRoute("/manage/modules/alerts/editor/alert-follow?diagnostic=ref-event-1")).toMatchObject({
      id: "alert-editor",
      alertId: "alert-follow",
      diagnosticReferenceId: "ref-event-1"
    });
    expect(parseManagementRoute("/manage/modules/alerts?diagnostic=ref-output-1#browser-sources")).toEqual({
      id: "modules-alerts",
      diagnosticReferenceId: "ref-output-1",
      fragment: "browser-sources"
    });
    expect(formatManagementRoute({
      id: "modules-alerts",
      diagnosticReferenceId: "ref-output-1",
      fragment: "browser-sources"
    })).toBe("/manage/modules/alerts?diagnostic=ref-output-1#browser-sources");
  });

  it("preserves non-editor deep-link context", () => {
    expect(parseManagementRoute("/manage/event-sources?setup=add&provider=provider%20main")).toEqual({
      id: "event-sources",
      providerId: "provider main",
      setup: "add"
    });
    expect(parseManagementRoute("/manage/modules/alerts?set=set%20seasonal")).toEqual({
      id: "modules-alerts",
      setId: "set seasonal"
    });
    expect(parseManagementRoute("/manage/diagnostics?reference=ref%2041")).toEqual({
      id: "diagnostics",
      referenceId: "ref 41"
    });
  });

  it("formats focused alert editor context in deterministic query order", () => {
    const route = {
      id: "alert-editor",
      alertId: "alert/follow",
      setId: "set main",
      eventType: "channel_point_redemption",
      targetProfileId: "vertical"
    } as const;

    expect(formatManagementRoute(route)).toBe(
      "/manage/modules/alerts/editor/alert%2Ffollow?set=set+main&event=channel_point_redemption&profile=vertical"
    );
    expect(parseManagementRoute(formatManagementRoute(route))).toEqual(route);
  });

  it("returns focused editor breadcrumbs without adding an editor navigation item", () => {
    expect(getManagementRouteDefinition({ id: "alert-editor", alertId: "alert-follow" })).toMatchObject({
      id: "alert-editor",
      path: "/manage/modules/alerts/editor/:alertId",
      breadcrumbs: ["Modules", "Alerts", "Alert editor"]
    });
    expect(managementPrimaryRoutes.map((route) => route.id)).not.toContain("alert-editor");
    expect(managementPrimaryRoutes.map((route) => route.id)).not.toContain("screen-effect-editor");
  });
});
it("round-trips the timer owner from asset usage links", () => {
  const route = parseManagementRoute("/manage/modules/timers?ownerId=timer%20mitts");
  expect(route).toEqual({ id: "modules-timers", ownerId: "timer mitts" });
  expect(parseManagementRoute(formatManagementRoute(route))).toEqual(route);
});

// Canonical URLs per route; the Record makes a new route fail typecheck until it is listed here.
const canonicalUrls: Readonly<Record<ManagementRouteId, readonly (readonly [url: string, route: ManagementRoute])[]>> = {
  home: [
    ["/manage", { id: "home" }],
    ["/manage?diagnostic=ref-1#readiness", { id: "home", diagnosticReferenceId: "ref-1", fragment: "readiness" }]
  ],
  "event-sources": [
    ["/manage/event-sources", { id: "event-sources" }],
    ["/manage/event-sources?provider=twitch-main", { id: "event-sources", providerId: "twitch-main" }],
    ["/manage/event-sources?provider=twitch-main&setup=add&diagnostic=ref-1", { id: "event-sources", providerId: "twitch-main", setup: "add", diagnosticReferenceId: "ref-1" }]
  ],
  "tts-providers": [
    ["/manage/tts-providers", { id: "tts-providers" }],
    ["/manage/tts-providers?provider=speaker&setup=add", { id: "tts-providers", providerId: "speaker", setup: "add" }]
  ],
  "music-sources": [
    ["/manage/music-sources", { id: "music-sources" }],
    ["/manage/music-sources?provider=pear", { id: "music-sources", providerId: "pear" }]
  ],
  "modules-alerts": [
    ["/manage/modules/alerts", { id: "modules-alerts" }],
    ["/manage/modules/alerts?set=seasonal&diagnostic=ref-1#browser-sources", { id: "modules-alerts", setId: "seasonal", diagnosticReferenceId: "ref-1", fragment: "browser-sources" }]
  ],
  "modules-screen-effects": [
    ["/manage/modules/screen-effects", { id: "modules-screen-effects" }],
    ["/manage/modules/screen-effects?set=gaming#browser-sources", { id: "modules-screen-effects", setId: "gaming", fragment: "browser-sources" }]
  ],
  "modules-timers": [
    ["/manage/modules/timers", { id: "modules-timers" }],
    ["/manage/modules/timers?ownerId=timer-1&diagnostic=ref-1#timer-presentation", { id: "modules-timers", ownerId: "timer-1", diagnosticReferenceId: "ref-1", fragment: "timer-presentation" }]
  ],
  "modules-music": [["/manage/modules/music#music-appearance", { id: "modules-music", fragment: "music-appearance" }]],
  "modules-data-overlays": [["/manage/modules/data-overlays", { id: "modules-data-overlays" }]],
  "modules-videos": [["/manage/modules/videos#browser-sources", { id: "modules-videos", fragment: "browser-sources" }]],
  "alert-safety": [["/manage/modules/alerts/safety?diagnostic=ref-1", { id: "alert-safety", diagnosticReferenceId: "ref-1" }]],
  "alert-editor": [
    ["/manage/modules/alerts/editor/alert-follow", { id: "alert-editor", alertId: "alert-follow" }],
    [
      "/manage/modules/alerts/editor/alert%2Ffollow?set=set-default&event=follow&profile=vertical&diagnostic=ref-1#layout",
      { id: "alert-editor", alertId: "alert/follow", setId: "set-default", eventType: "follow", targetProfileId: "vertical", diagnosticReferenceId: "ref-1", fragment: "layout" }
    ]
  ],
  "screen-effect-editor": [
    ["/manage/modules/screen-effects/editor/raid-effect", { id: "screen-effect-editor", effectId: "raid-effect" }],
    [
      "/manage/modules/screen-effects/editor/raid%20effect?variant=v1&set=gaming&diagnostic=ref-1&new=1",
      { id: "screen-effect-editor", effectId: "raid effect", variantId: "v1", setId: "gaming", diagnosticReferenceId: "ref-1", create: true }
    ]
  ],
  data: [["/manage/data", { id: "data" }]],
  assets: [["/manage/assets?diagnostic=ref-1", { id: "assets", diagnosticReferenceId: "ref-1" }]],
  diagnostics: [
    ["/manage/diagnostics?reference=ref-41", { id: "diagnostics", referenceId: "ref-41" }],
    ["/manage/diagnostics?diagnostic=ref-1&reference=ref-41", { id: "diagnostics", diagnosticReferenceId: "ref-1", referenceId: "ref-41" }]
  ],
  settings: [["/manage/settings#backup-restore", { id: "settings", fragment: "backup-restore" }]]
};

describe("management route table", () => {
  it.each(Object.values(canonicalUrls).flat())("parses and rebuilds %s", (url, route) => {
    expect(parseManagementRoute(url)).toEqual(route);
    expect(formatManagementRoute(route)).toBe(url);
  });

  it("opens Home for malformed, incomplete and unknown paths", () => {
    expect(parseManagementRoute("/manage/modules/alerts/editor/%E0%A4%A?diagnostic=ref-1")).toEqual({ id: "home" });
    expect(parseManagementRoute("/manage/modules/screen-effects/editor/%")).toEqual({ id: "home" });
    expect(parseManagementRoute("/manage/modules/alerts/editor/")).toEqual({ id: "home" });
    expect(parseManagementRoute("/manage/modules/alerts/editor/alert/follow")).toEqual({ id: "home" });
    expect(parseManagementRoute("/manage/unknown?set=a&diagnostic=ref-1#part")).toEqual({ id: "home", diagnosticReferenceId: "ref-1", fragment: "part" });
  });

  it("ignores empty, unsupported and other routes' params", () => {
    expect(parseManagementRoute("/manage/event-sources/?provider=&setup=remove&set=a#")).toEqual({ id: "event-sources" });
    expect(parseManagementRoute("/manage/modules/screen-effects/editor/raid?new=0&profile=vertical")).toEqual({ id: "screen-effect-editor", effectId: "raid" });
    expect(parseManagementRoute("/manage/settings?reference=ref-1&ownerId=timer-1")).toEqual({ id: "settings" });
  });

  it("lists the group's own page under its title", () => {
    const modules = managementPrimaryRoutes.find((route) => route.id === "modules-alerts");
    expect(modules?.label).toBe("Modules");
    expect(modules?.childRoutes.map((route) => route.label)).toEqual(["Alerts", "Screen Effects", "Timers", "Music", "Data Overlays", "Videos", "Safety"]);
  });

  it("rejects invalid route states at compile time", () => {
    const invalid: ManagementRoute[] = [
      // @ts-expect-error -- the alert editor needs an alert
      { id: "alert-editor" },
      // @ts-expect-error -- a param belongs to its own route
      { id: "home", alertId: "alert-follow" },
      // @ts-expect-error -- only provider pages open setup
      { id: "modules-alerts", setup: "add" }
    ];
    expect(invalid).toHaveLength(3);
  });
});
