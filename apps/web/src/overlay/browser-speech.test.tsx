import { sceneOutputCanvas, type OverlayInstruction } from "@stream-jams/core";
import { act, cleanup, render, screen } from "@testing-library/react";
import { useSyncExternalStore } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OverlaySurface } from "./components/OverlaySurface.js";
import { parseOverlayRoute, type OverlayClientMessage } from "./overlay-client.js";
import { OverlayController } from "./overlay-controller.js";

const route = parseOverlayRoute("/overlay/modules/alerts/live/ovl_live?profile=landscape")!;
const unmuted: OverlayClientMessage = { type: "audio-state", muted: false, moduleMutes: { alerts: false, "screen-effects": false } };
const alertsMuted: OverlayClientMessage = { type: "audio-state", muted: false, moduleMutes: { alerts: true, "screen-effects": false } };

class Utterance extends EventTarget {
  constructor(readonly text: string) { super(); }
}

/** Like the browser's: one queue for the page, and cancel() empties all of it. */
class SpeechEngine {
  #queue: Utterance[] = [];
  readonly started: string[] = [];
  get speaking(): string | null { return this.#queue[0]?.text ?? null; }
  readonly speak = (utterance: Utterance) => { if (this.#queue.push(utterance) === 1) this.started.push(utterance.text); };
  readonly cancel = () => { for (const utterance of this.#queue.splice(0)) utterance.dispatchEvent(new Event("error")); };
  /** Ends what is being spoken, as the browser does at the end of the text or on an engine error. */
  finish(event: "end" | "error" = "end") {
    const ended = this.#queue.shift();
    if (this.#queue[0] !== undefined) this.started.push(this.#queue[0].text);
    ended?.dispatchEvent(new Event(event));
  }
}

let speech: SpeechEngine;
let overlay: ReturnType<typeof openOverlay>;

beforeEach(() => {
  vi.useFakeTimers();
  speech = new SpeechEngine();
  vi.stubGlobal("SpeechSynthesisUtterance", Utterance);
  vi.stubGlobal("speechSynthesis", speech);
});

afterEach(() => {
  act(() => overlay.dispose());
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("browser speech", () => {
  it("stops at once when its alert is stopped", () => {
    overlay = openOverlay();
    overlay.send(playback("first"));
    expect(speech.speaking).toBe("first");
    overlay.send(stop("first"));
    expect(speech.speaking).toBeNull();
  });

  it("finishes after its alert ends normally", () => {
    overlay = openOverlay();
    overlay.send(playback("first"));
    endAlert("first");
    expect(speech.speaking).toBe("first");
    overlay.send(stop("another"));
    expect(speech.speaking).toBe("first");
  });

  it("stops when the rest of its alert is skipped after the picture ended here", () => {
    overlay = openOverlay();
    overlay.send(playback("first"));
    endAlert("first");
    overlay.send(stop("first"));
    expect(speech.speaking).toBeNull();
  });

  it("goes on to the next alert's speech when the one speaking is stopped", () => {
    overlay = openOverlay();
    overlay.send(playback("first"), playback("second"), playback("third"));
    overlay.send(stop("first"));
    expect(speech.speaking).toBe("second");
    act(() => speech.finish());
    expect(speech.started).toEqual(["first", "second", "third"]);
  });

  it("keeps speaking when an alert whose speech is still waiting is stopped", () => {
    overlay = openOverlay();
    overlay.send(playback("first"));
    endAlert("first");
    overlay.send(playback("second"), playback("third"));
    overlay.send(stop("second"));
    expect(speech.speaking).toBe("first");
    act(() => speech.finish());
    expect(speech.started).toEqual(["first", "third"]);
  });

  it("goes on to the next speech when one fails", () => {
    overlay = openOverlay();
    overlay.send(playback("first"), playback("second"));
    act(() => speech.finish("error"));
    expect(speech.started).toEqual(["first", "second"]);
  });

  it("is cancelled by mute, with everything waiting, and doesn't start again on unmute", () => {
    overlay = openOverlay();
    overlay.send(playback("first"), playback("second"));
    overlay.send(alertsMuted);
    expect(speech.speaking).toBeNull();
    overlay.send(unmuted);
    expect(speech.started).toEqual(["first"]);
    overlay.send(playback("third"));
    expect(speech.speaking).toBe("third");
  });

  it("is cancelled by mute after its alert ended normally", () => {
    overlay = openOverlay();
    overlay.send(playback("first"));
    endAlert("first");
    overlay.send(alertsMuted);
    expect(speech.speaking).toBeNull();
  });

  it("stops when the overlay loses its connection", () => {
    overlay = openOverlay();
    overlay.send(playback("first"), playback("second"));
    overlay.send({ type: "error", message: "Overlay disconnected" });
    expect(speech.speaking).toBeNull();
    expect(speech.started).toEqual(["first"]);
  });

  it("leaves the alert working when the browser has no speech support", () => {
    vi.stubGlobal("speechSynthesis", undefined);
    overlay = openOverlay();
    overlay.send(playback("first"));
    expect(screen.getByTestId("overlay-shape-first")).toBeVisible();
    overlay.send(stop("first"));
    expect(screen.queryByTestId("overlay-shape-first")).toBeNull();
    overlay.send(alertsMuted, { type: "error", message: "Overlay disconnected" });
    expect(speech.started).toEqual([]);
  });
});

/** Shows one Alerts browser source, with a client whose messages the test sends. */
function openOverlay() {
  let onMessage: (message: OverlayClientMessage) => void = () => undefined;
  const reporter = { reportReady: vi.fn(), reportStarted: vi.fn(), reportCompleted: vi.fn(), reportFailed: vi.fn(), reportDuration: vi.fn() };
  const controller = new OverlayController(route, options => {
    onMessage = options.onMessage;
    return { close: vi.fn(), videoMirror: { send: vi.fn(), subscribe: () => () => undefined }, reporter };
  });
  const dispose = controller.connect();
  function View() {
    const snapshot = useSyncExternalStore(controller.subscribe, controller.getSnapshot);
    return snapshot === null ? null : <OverlaySurface {...snapshot} onPlaybackEvent={controller.reportPlayback} resolveAssetUrl={id => `/assets/${id}`} />;
  }
  render(<View />);
  const send = (...messages: OverlayClientMessage[]) => { for (const message of messages) act(() => onMessage(message)); };
  send(unmuted, { type: "composition", composition: { runtimeId: "fixture", canvas: sceneOutputCanvas(), overlayId: "default", purpose: "live", scope: "module",
    targetProfileId: "landscape", modules: [{ moduleId: "alerts", enabled: true, instructions: [] }] } });
  return { send, dispose, reporter };
}

/** The alert's own duration runs out in the overlay. */
function endAlert(id: string) {
  act(() => { vi.advanceTimersByTime(1000); });
  expect(overlay.reporter.reportCompleted).toHaveBeenCalledWith(id, expect.anything());
}

function stop(id: string): OverlayClientMessage { return { type: "stop", instructionIds: [id] }; }

function playback(id: string): OverlayClientMessage {
  const instruction: OverlayInstruction = { id, overlayId: "default", moduleId: "alerts", purpose: "live", scope: "module", targetProfileId: "landscape",
    visual: null, audio: null, text: null, shape: { fill: "#FF0000FF", layout: { x: 0, y: 0, width: 10, height: 10, zIndex: 0 } },
    tts: { mode: "browser-speech", text: id, audioAssetId: null, providerPayload: null }, durationMs: 1000 };
  return { type: "playback", instruction };
}
