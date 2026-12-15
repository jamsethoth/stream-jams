import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import type { MusicAssetResolver } from "@stream-jams/core";
import { createOverlayAssetUrl, createOverlayMusicArtworkUrl, parseOverlayRoute, type ParsedOverlayRoute } from "./overlay-client.js";
import { OverlayController } from "./overlay-controller.js";
import { OverlaySurface, overlayRootStyle } from "./components/OverlaySurface.js";
import { registerOverlayOfflineFallback } from "./offline-fallback.js";

export { OverlaySurface } from "./components/OverlaySurface.js";

export function OverlayApp() {
  const route = useMemo(() => parseOverlayRoute(`${window.location.pathname}${window.location.search}`), []);
  // Only the Stream Jams service serves the worker; the Vite dev server answers its path with index.html.
  useEffect(() => { if (import.meta.env.PROD) registerOverlayOfflineFallback(); }, []);
  return route === null ? <TransparentOverlay /> : <ConnectedOverlay route={route} />;
}

function ConnectedOverlay({ route }: { readonly route: ParsedOverlayRoute }) {
  const [controller] = useState(() => new OverlayController(route));
  const snapshot = useSyncExternalStore(controller.subscribe, controller.getSnapshot);
  useEffect(() => controller.connect(), [controller]);
  const resolveAssetUrl = useCallback((assetId: string, version?: string) => createOverlayAssetUrl(route, assetId, version), [route]);
  const resolveMusicAsset = useMemo<MusicAssetResolver>(() => ({
    resolveAsset: asset => createOverlayAssetUrl(route, asset.assetId, asset.version),
    resolveArtwork: ref => createOverlayMusicArtworkUrl(route, ref) || null
  }), [route]);

  if (snapshot === null) return <TransparentOverlay />;
  return (
    <OverlaySurface
      {...snapshot}
      onPlaybackEvent={controller.reportPlayback}
      resolveAssetUrl={resolveAssetUrl}
      resolveMusicAsset={resolveMusicAsset}
    />
  );
}

function TransparentOverlay() {
  return <div className="overlay-root" data-testid="overlay-root" style={overlayRootStyle} />;
}
