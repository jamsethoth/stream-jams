import { sceneOutputCanvas, type OverlayComposition, type OverlayInstruction } from "@stream-jams/core";
import { describe, expect, it, vi } from "vitest";
import type { OverlayPlaybackEvent } from "./components/OverlaySurface.js";
import { parseOverlayRoute, type OverlayClientMessage } from "./overlay-client.js";
import { OverlayController } from "./overlay-controller.js";

const route = parseOverlayRoute("/overlay/modules/alerts/live/ovl_live?profile=landscape")!;

/** Opens the overlay for one browser-source URL with a client whose messages the test sends. */
function openOverlay() {
  let onMessage: (message: OverlayClientMessage) => void = () => undefined;
  const close = vi.fn();
  const videoMirror = { send: vi.fn(), subscribe: vi.fn(() => () => undefined) };
  const reporter = { reportReady: vi.fn(), reportStarted: vi.fn(), reportCompleted: vi.fn(), reportFailed: vi.fn(), reportDuration: vi.fn() };
  const connectClient = vi.fn((options: { readonly onMessage: typeof onMessage }) => { onMessage = options.onMessage; return { close, videoMirror, reporter }; });
  const controller = new OverlayController(route, connectClient);
  const dispose = controller.connect();
  return {
    controller, connectClient, close, videoMirror, reporter,
    send: (...messages: OverlayClientMessage[]) => { for (const message of messages) onMessage(message); },
    play: (event: OverlayPlaybackEvent) => controller.reportPlayback(event),
    /** What the overlay shows, or null while it is transparent. */
    view: () => controller.getSnapshot(),
    dispose
  };
}

describe("overlay composition rules", () => {
  it("shows nothing until both a composition and a mute state have arrived", () => {
    const first = openOverlay();
    expect(first.view()).toBeNull();
    first.send(composition([alerts()]));
    expect(first.view()).toBeNull();
    first.send(unmuted);
    expect(first.view()).not.toBeNull();
    first.dispose();

    const second = openOverlay();
    second.send(unmuted);
    expect(second.view()).toBeNull();
    second.send(composition([alerts()]));
    expect(second.view()).not.toBeNull();
  });

  it("applies changes received before the first composition in order", () => {
    const overlay = openOverlay();
    overlay.send(unmuted, { type: "stop", instructionIds: ["stale"] }, playback("next"), composition([alerts("stale")]));
    expect(ids(overlay)).toEqual(["next"]);
  });

  it("does not duplicate an instruction present in both bootstrap channels", () => {
    const overlay = openOverlay();
    overlay.send(unmuted, playback("shared"), composition([alerts("shared")]));
    expect(ids(overlay)).toEqual(["shared"]);
  });

  it("applies exactly 100 early changes", () => {
    const overlay = openOverlay();
    overlay.send(unmuted, ...Array.from({ length: 100 }, (_, index) => playback(`early-${index}`)), composition([alerts()]));
    expect(ids(overlay)).toHaveLength(100);
    expect(overlay.close).not.toHaveBeenCalled();
  });

  it("closes the connection and stays transparent when early changes exceed the limit", () => {
    const overlay = openOverlay();
    overlay.send(unmuted, ...Array.from({ length: 101 }, (_, index) => playback(`early-${index}`)));
    expect(overlay.close).toHaveBeenCalledOnce();
    overlay.send(unmuted, composition([alerts("late")]), playback("later"));
    expect(overlay.view()).toBeNull();
  });

  it("counts every kind of early change toward the limit", () => {
    const overlay = openOverlay();
    overlay.send(...Array.from({ length: 99 }, (_, index) => playback(`early-${index}`)), prepare("early-prepare"));
    expect(overlay.close).not.toHaveBeenCalled();
    overlay.send({ type: "stop", instructionIds: ["early-0"] });
    expect(overlay.close).toHaveBeenCalledOnce();
  });

  it("removes only the stopped instructions and reports nothing for them", () => {
    const overlay = openOverlay();
    overlay.send(unmuted, composition([alerts("stop-me", "keep-me")]), { type: "stop", instructionIds: ["stop-me", "unknown"] });
    expect(ids(overlay)).toEqual(["keep-me"]);
    expect(overlay.reporter.reportCompleted).not.toHaveBeenCalled();
    expect(overlay.reporter.reportFailed).not.toHaveBeenCalled();
  });

  it.each([
    ["overlay", { overlayId: "other" }],
    ["module", { moduleId: "timers" }],
    ["purpose", { purpose: "test" as const }],
    ["scope", { scope: "unified" as const }],
    ["profile", { targetProfileId: "vertical" as const }],
    ["missing profile", { targetProfileId: undefined }]
  ])("ignores an instruction for another %s", (_name, change) => {
    const overlay = openOverlay();
    overlay.send(unmuted, composition([alerts()]),
      { type: "playback", instruction: { ...instruction("foreign"), ...change } as OverlayInstruction },
      { type: "prepare", instruction: { ...instruction("foreign-prepare"), ...change } as OverlayInstruction });
    expect(ids(overlay)).toEqual([]);
    expect(overlay.view()!.preparingInstructionIds!.size).toBe(0);
  });
});

describe("repeated instructions", () => {
  it("plays an instruction ID once, including after it completed and after a reconnect", () => {
    const overlay = openOverlay();
    overlay.send(unmuted, composition([alerts()]), playback("once"), playback("once"));
    expect(ids(overlay)).toEqual(["once"]);
    overlay.play({ instructionId: "once", status: "completed" });
    overlay.send(playback("once"), prepare("once"));
    expect(ids(overlay)).toEqual([]);
    overlay.send(disconnected, unmuted, composition([alerts()]), playback("once"));
    expect(ids(overlay)).toEqual([]);
  });

  it("remembers the last 1,000 instruction IDs", () => {
    const overlay = openOverlay();
    const finish = (id: string) => overlay.play({ instructionId: id, status: "completed" });
    overlay.send(unmuted, composition([alerts()]), playback("first"), playback("second"));
    finish("first");
    finish("second");
    const later = Array.from({ length: 999 }, (_, index) => `later-${index}`);
    overlay.send(...later.map(playback), { type: "stop", instructionIds: later });
    overlay.send(playback("second"), playback("first"));
    expect(ids(overlay)).toEqual(["first"]);
  });
});

describe("composition snapshots during playback", () => {
  it("keeps streamed playback, after the snapshot's own instructions", () => {
    const overlay = openOverlay();
    overlay.send(unmuted, composition([alerts("declared")]), playback("streamed"));
    const playing = find(overlay, "streamed");
    overlay.send(composition([{ ...alerts("replacement"), presentation: { kind: "timer-stack", stack: {} } } as unknown as Module]));
    expect(ids(overlay)).toEqual(["replacement", "streamed"]);
    expect(find(overlay, "streamed")).toBe(playing);
    expect(overlay.view()!.composition.modules[0]!.presentation).toMatchObject({ kind: "timer-stack" });
  });

  it("uses the snapshot's copy of an instruction that was also streamed", () => {
    const overlay = openOverlay();
    const replacement = { ...instruction("streamed"), durationMs: 9000 };
    overlay.send(unmuted, composition([alerts()]), playback("streamed"), composition([{ ...alerts(), instructions: [replacement] }]));
    expect(overlay.view()!.composition.modules[0]!.instructions).toEqual([replacement]);
  });

  it("keeps a started instruction's timing", () => {
    const overlay = openOverlay();
    overlay.send(unmuted, composition([alerts()]), prepare("prepared"), start("prepared", 5000), composition([alerts()]));
    expect(find(overlay, "prepared")!.timing).toEqual({ startsAtEpochMs: 5000, endsAtEpochMs: 6000 });
  });

  it("drops streamed playback when the snapshot disables or omits its module", () => {
    const overlay = openOverlay();
    overlay.send(unmuted, composition([alerts()]), playback("first"), composition([{ ...alerts(), enabled: false }]));
    expect(ids(overlay)).toEqual([]);
    overlay.send(composition([alerts()]), playback("second"), composition([]));
    expect(overlay.view()!.composition.modules).toEqual([]);
    expect(overlay.reporter.reportCompleted).not.toHaveBeenCalled();
    expect(overlay.reporter.reportFailed).not.toHaveBeenCalled();
  });

  it("adds an enabled module for streamed playback that the snapshot has no module for", () => {
    const overlay = openOverlay();
    overlay.send(unmuted, composition([]), playback("streamed"));
    expect(overlay.view()!.composition.modules).toEqual([{ moduleId: "alerts", enabled: true, instructions: [instruction("streamed")] }]);
  });
});

describe("prepare and start", () => {
  it("marks a prepared instruction as preparing until its first start sets the timing", () => {
    const overlay = openOverlay();
    overlay.send(unmuted, composition([alerts()]), prepare("prepared"));
    expect([...overlay.view()!.preparingInstructionIds!]).toEqual(["prepared"]);
    expect(find(overlay, "prepared")!.timing).toBeUndefined();
    overlay.send(start("prepared", 5000));
    expect(overlay.view()!.preparingInstructionIds!.size).toBe(0);
    expect(find(overlay, "prepared")!.timing).toEqual({ startsAtEpochMs: 5000, endsAtEpochMs: 6000 });
    overlay.send(start("prepared", 9000));
    expect(find(overlay, "prepared")!.timing!.startsAtEpochMs).toBe(5000);
  });

  it("ignores a start for an instruction that was never prepared", () => {
    const overlay = openOverlay();
    overlay.send(unmuted, composition([alerts()]), playback("streamed"), start("streamed", 5000), start("unknown", 5000));
    expect(find(overlay, "streamed")!.timing).toBeUndefined();
  });

  it("keeps an instruction prepared before the first composition in the preparing state", () => {
    const overlay = openOverlay();
    overlay.send(unmuted, prepare("early"), composition([alerts()]));
    expect(ids(overlay)).toEqual(["early"]);
    expect([...overlay.view()!.preparingInstructionIds!]).toEqual(["early"]);
  });

  it.each([
    ["stop", (overlay: Overlay) => overlay.send({ type: "stop", instructionIds: ["prepared"] })],
    ["failure", (overlay: Overlay) => overlay.play({ instructionId: "prepared", status: "failed", failure })]
  ])("forgets a prepared instruction after a %s", (_name, end) => {
    const overlay = openOverlay();
    overlay.send(unmuted, composition([alerts()]), prepare("prepared"), prepare("other"));
    end(overlay);
    expect(ids(overlay)).toEqual(["other"]);
    expect([...overlay.view()!.preparingInstructionIds!]).toEqual(["other"]);
  });
});

describe("disconnects", () => {
  it("goes transparent at once and needs a new composition and mute state to recover", () => {
    const overlay = openOverlay();
    overlay.send(unmuted, composition([alerts("before")]), playback("streamed"));
    overlay.send(disconnected);
    expect(overlay.view()).toBeNull();
    overlay.send(composition([alerts("after")]));
    expect(overlay.view()).toBeNull();
    overlay.send(unmuted);
    expect(ids(overlay)).toEqual(["after"]);
    expect(overlay.close).not.toHaveBeenCalled();
  });

  it("discards early changes and prepared instructions from the lost connection", () => {
    const overlay = openOverlay();
    overlay.send(prepare("lost"), playback("also-lost"), disconnected, unmuted, composition([alerts("lost")]), start("lost", 5000));
    expect(ids(overlay)).toEqual(["lost"]);
    expect(overlay.view()!.preparingInstructionIds!.size).toBe(0);
    expect(find(overlay, "lost")!.timing).toBeUndefined();
  });

  it("queues changes again until the reconnected composition arrives", () => {
    const overlay = openOverlay();
    overlay.send(unmuted, composition([alerts()]), disconnected, unmuted, playback("during"));
    expect(overlay.view()).toBeNull();
    overlay.send(composition([alerts("declared")]));
    expect(ids(overlay)).toEqual(["declared", "during"]);
  });

  it("closes the connection once when disposed", () => {
    const overlay = openOverlay();
    overlay.send(unmuted, composition([alerts()]));
    overlay.dispose();
    expect(overlay.close).toHaveBeenCalledOnce();
  });

  it("clears on close, connects again and still remembers what it played", () => {
    const overlay = openOverlay();
    overlay.send(unmuted, composition([alerts()]), playback("once"));
    overlay.dispose();
    expect(overlay.view()).toBeNull();
    overlay.controller.connect();
    expect(overlay.connectClient).toHaveBeenCalledTimes(2);
    overlay.send(unmuted, playback("once"), playback("next"), composition([alerts()]));
    expect(ids(overlay)).toEqual(["next"]);
    expect(overlay.close).toHaveBeenCalledOnce();
  });

  it("recovers from an early-change overflow when it connects again", () => {
    const overlay = openOverlay();
    overlay.send(...Array.from({ length: 101 }, (_, index) => playback(`early-${index}`)));
    overlay.dispose();
    overlay.controller.connect();
    overlay.send(unmuted, composition([alerts("after")]));
    expect(ids(overlay)).toEqual(["after"]);
  });
});

describe("subscriptions", () => {
  it("tells subscribers about each visible change and keeps the snapshot stable between changes", () => {
    const overlay = openOverlay();
    const listener = vi.fn();
    const unsubscribe = overlay.controller.subscribe(listener);
    overlay.send(unmuted);
    expect(listener).not.toHaveBeenCalled();
    overlay.send(composition([alerts()]));
    expect(listener).toHaveBeenCalledTimes(1);
    expect(overlay.view()).toBe(overlay.view());
    overlay.send({ type: "surface-layers", layers: [] }, start("unknown", 1));
    expect(listener).toHaveBeenCalledTimes(1);
    overlay.send(disconnected, disconnected);
    expect(listener).toHaveBeenCalledTimes(2);
    unsubscribe();
    overlay.send(unmuted, composition([alerts()]));
    expect(listener).toHaveBeenCalledTimes(2);
  });
});

describe("mute, mirror and reports", () => {
  it("updates mute without replacing the composition", () => {
    const overlay = openOverlay();
    const moduleMutes = { alerts: true, "screen-effects": false };
    overlay.send(unmuted, composition([alerts("playing")]));
    const before = overlay.view()!;
    expect(before).toMatchObject({ muted: false });
    expect(before.moduleMutes).toBeUndefined();
    overlay.send({ type: "audio-state", muted: true, moduleMutes });
    expect(overlay.view()).toMatchObject({ muted: true, moduleMutes });
    expect(overlay.view()!.composition).toBe(before.composition);
    overlay.send(unmuted);
    expect(overlay.view()!.moduleMutes).toBeUndefined();
  });

  it("ignores surface layers without resetting the composition", () => {
    const overlay = openOverlay();
    overlay.send(unmuted, composition([alerts("playing")]), { type: "surface-layers", layers: [] });
    expect(ids(overlay)).toEqual(["playing"]);
  });

  it("hands out the connection's video mirror", () => {
    const overlay = openOverlay();
    overlay.send(unmuted, composition([alerts()]));
    expect(overlay.view()!.videoMirror).toBe(overlay.videoMirror);
  });

  it("reports each playback event and removes only finished instructions", () => {
    const overlay = openOverlay();
    const milestone = { actualStartEpochMs: 1 };
    const completed = { ...milestone, terminalOutcome: "completed" } as const;
    const failed = { ...milestone, terminalOutcome: "failed" } as const;
    overlay.send(unmuted, composition([alerts("a", "b")]));
    overlay.play({ instructionId: "a", status: "ready" });
    overlay.play({ instructionId: "a", status: "started", diagnostics: milestone });
    overlay.play({ instructionId: "video:1", status: "duration", mediaDurationMs: 1234 });
    expect(ids(overlay)).toEqual(["a", "b"]);
    overlay.play({ instructionId: "a", status: "completed", diagnostics: completed });
    expect(ids(overlay)).toEqual(["b"]);
    overlay.play({ instructionId: "b", status: "failed", failure, diagnostics: failed });
    expect(ids(overlay)).toEqual([]);
    expect(overlay.reporter.reportReady.mock.calls).toEqual([["a"]]);
    expect(overlay.reporter.reportStarted.mock.calls).toEqual([["a", milestone]]);
    expect(overlay.reporter.reportDuration.mock.calls).toEqual([["video:1", 1234]]);
    expect(overlay.reporter.reportCompleted.mock.calls).toEqual([["a", completed]]);
    expect(overlay.reporter.reportFailed.mock.calls).toEqual([["b", failure, failed]]);
  });

  it("reports a finished instruction that is no longer in the composition", () => {
    const overlay = openOverlay();
    overlay.send(unmuted, composition([alerts()]));
    overlay.play({ instructionId: "gone", status: "completed" });
    expect(overlay.reporter.reportCompleted).toHaveBeenCalledExactlyOnceWith("gone", undefined);
  });
});

type Overlay = ReturnType<typeof openOverlay>;
type Module = OverlayComposition["modules"][number];

const unmuted: OverlayClientMessage = { type: "audio-state", muted: false };
const disconnected: OverlayClientMessage = { type: "error", message: "Overlay transport connection closed" };
const failure = { referenceId: "err_fixture", stage: "source-load", message: "Image playback failed",
  exception: { type: "Error", message: "missing", stack: null, code: null, cause: null, thrownValue: null } } as const;

function composition(modules: readonly Module[]): OverlayClientMessage {
  return { type: "composition", composition: { runtimeId: "fixture-runtime", canvas: sceneOutputCanvas(), overlayId: "default",
    purpose: "live", scope: "module", targetProfileId: "landscape", modules } };
}
function alerts(...instructionIds: string[]): Module {
  return { moduleId: "alerts", enabled: true, instructions: instructionIds.map(instruction) };
}
function instruction(id: string): OverlayInstruction {
  return { id, overlayId: "default", moduleId: "alerts", purpose: "live", scope: "module", targetProfileId: "landscape",
    visual: null, audio: null, text: null, tts: null, durationMs: 1000 };
}
function playback(id: string): OverlayClientMessage { return { type: "playback", instruction: instruction(id) }; }
function prepare(id: string): OverlayClientMessage { return { type: "prepare", instruction: instruction(id) }; }
function start(instructionId: string, startsAtEpochMs: number): OverlayClientMessage { return { type: "start", instructionId, startsAtEpochMs }; }
function ids(overlay: Overlay): string[] {
  return overlay.view()!.composition.modules.flatMap(module => module.instructions.map(value => value.id));
}
function find(overlay: Overlay, id: string): OverlayInstruction | undefined {
  return overlay.view()!.composition.modules.flatMap(module => module.instructions).find(value => value.id === id);
}
