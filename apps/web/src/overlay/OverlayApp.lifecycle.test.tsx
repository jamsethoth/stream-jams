import { sceneOutputCanvas } from "@stream-jams/core";
import { StrictMode } from "react";
import { connectOverlayClient, type OverlayClientMessage } from "./overlay-client.js";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OverlayApp } from "./OverlayApp.js";

const clientHarness = vi.hoisted(() => ({
  close: vi.fn(),
  onMessage: null as ((message: unknown) => void) | null,
  reportReady: vi.fn(),
  reportCompleted: vi.fn(),
  reportFailed: vi.fn(),
  reportStarted: vi.fn()
}));

vi.mock("./overlay-client.js", async () => {
  const actual = await vi.importActual<typeof import("./overlay-client.js")>("./overlay-client.js");
  return {
    ...actual,
    connectOverlayClient: vi.fn((options: { readonly onMessage: (message: OverlayClientMessage) => void }) => {
      clientHarness.onMessage = options.onMessage as (message: unknown) => void;
      return {
        close: clientHarness.close,
        reporter: {
          reportReady: clientHarness.reportReady,
          reportCompleted: clientHarness.reportCompleted,
          reportFailed: clientHarness.reportFailed,
          reportStarted: clientHarness.reportStarted
        }
      };
    })
  };
});

describe("OverlayApp playback lifecycle", () => {
  it("keeps prepared text hidden until start and ignores duplicate or stale starts", async () => {
    vi.setSystemTime(1000);
    render(<OverlayApp />);
    const instruction = { id: "prepared", overlayId: "default", moduleId: "alerts", purpose: "live", scope: "module", targetProfileId: "landscape", visual: null, audio: null, tts: null,
      text: { text: "Prepared content", layout: { x: 0, y: 0, width: 300, height: 80, zIndex: 1 } }, durationMs: 1000 };
    act(() => {
      clientHarness.onMessage?.({ type: "audio-state", muted: false });
      clientHarness.onMessage?.({ type: "composition", composition: { runtimeId: "fixture-runtime", canvas: sceneOutputCanvas(), overlayId: "default", purpose: "live", scope: "module", targetProfileId: "landscape", modules: [] } });
      clientHarness.onMessage?.({ type: "prepare", instruction });
    });
    await act(async () => {});
    expect(screen.getByText("Prepared content")).not.toBeVisible();
    expect(clientHarness.reportReady).toHaveBeenCalledWith("prepared");
    expect(clientHarness.reportStarted).not.toHaveBeenCalled();
    act(() => clientHarness.onMessage?.({ type: "start", instructionId: "prepared", startsAtEpochMs: 1100 }));
    act(() => vi.advanceTimersByTime(99));
    expect(clientHarness.reportStarted).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(screen.getByText("Prepared content")).toBeVisible();
    expect(clientHarness.reportStarted).toHaveBeenCalledTimes(1);
    act(() => clientHarness.onMessage?.({ type: "start", instructionId: "prepared", startsAtEpochMs: 5000 }));
    act(() => vi.advanceTimersByTime(1000));
    expect(screen.queryByText("Prepared content")).not.toBeInTheDocument();
    act(() => {
      clientHarness.onMessage?.({ type: "prepare", instruction });
      clientHarness.onMessage?.({ type: "start", instructionId: "prepared", startsAtEpochMs: 5000 });
    });
    expect(screen.queryByText("Prepared content")).not.toBeInTheDocument();
  });
  it("keeps retired unified navigation transparent before transport opens", () => {
    window.history.replaceState(null, "", "/overlay/unified/live/ovl_fixture");
    render(<OverlayApp />);
    expect(screen.getByTestId("overlay-root")).toBeEmptyDOMElement();
    expect(document.body.textContent).not.toContain("Playing");
  });

  beforeEach(() => {
    vi.useFakeTimers();
    window.history.replaceState(null, "", "/overlay/modules/alerts/live/ovl_live?profile=landscape");
  });

  afterEach(() => {
    cleanup();
    clientHarness.onMessage = null;
    vi.clearAllMocks();
    vi.useRealTimers();
    window.history.replaceState(null, "", "/");
  });

  it("keeps one open connection and receives its messages through a StrictMode remount", () => {
    const { unmount } = render(<StrictMode><OverlayApp /></StrictMode>);
    const connect = vi.mocked(connectOverlayClient);

    expect(connect).toHaveBeenCalledTimes(2);
    expect(clientHarness.close).toHaveBeenCalledOnce();
    expect(clientHarness.close.mock.invocationCallOrder[0]!).toBeLessThan(connect.mock.invocationCallOrder[1]!);
    act(() => {
      clientHarness.onMessage?.({ type: "audio-state", muted: false });
      clientHarness.onMessage?.({ type: "playback", instruction: createTextInstruction("early", "Early alert") });
      clientHarness.onMessage?.({ type: "composition", composition: { runtimeId: "fixture-runtime", canvas: sceneOutputCanvas(),
        overlayId: "default", purpose: "live", scope: "module", targetProfileId: "landscape", modules: [] } });
    });
    expect(screen.getByText("Early alert")).toBeInTheDocument();

    unmount();
    expect(connect).toHaveBeenCalledTimes(2);
    expect(clientHarness.close).toHaveBeenCalledTimes(2);
  });

  it("removes an instruction after reporting its configured playback duration", () => {
    render(<OverlayApp />);

    act(() => {
      clientHarness.onMessage?.({ type: "audio-state", muted: false });
      clientHarness.onMessage?.({
        type: "composition",
        composition: { runtimeId: "fixture-runtime", canvas: sceneOutputCanvas(),
          overlayId: "default",
          purpose: "live",
          scope: "module",
          targetProfileId: "landscape",
          modules: [{ moduleId: "alerts", enabled: true, instructions: [] }]
        }
      });
      clientHarness.onMessage?.({
        type: "playback",
        instruction: {
          id: "instruction-test",
          overlayId: "default",
          moduleId: "alerts",
          purpose: "live",
          scope: "module",
          targetProfileId: "landscape",
          visual: null,
          audio: null,
          text: {
            text: "Temporary test alert",
            layout: { x: 10, y: 20, width: 300, height: 80, zIndex: 1 }
          },
          tts: null,
          durationMs: 250
        }
      });
    });

    expect(screen.getByText("Temporary test alert")).toBeInTheDocument();
    expect(clientHarness.reportStarted).toHaveBeenCalledWith("instruction-test", expect.objectContaining({ actualStartEpochMs: expect.any(Number) }));

    act(() => vi.advanceTimersByTime(250));

    expect(clientHarness.reportCompleted).toHaveBeenCalledWith("instruction-test", expect.objectContaining({ terminalOutcome: "completed" }));
    expect(screen.queryByText("Temporary test alert")).not.toBeInTheDocument();
  });

  it("removes an instruction after reporting a playback failure", () => {
    render(<OverlayApp />);

    act(() => {
      clientHarness.onMessage?.({ type: "audio-state", muted: false });
      clientHarness.onMessage?.({
        type: "composition",
        composition: { runtimeId: "fixture-runtime", canvas: sceneOutputCanvas(),
          overlayId: "default",
          purpose: "live",
          scope: "module",
          targetProfileId: "landscape",
          modules: [{ moduleId: "alerts", enabled: true, instructions: [] }]
        }
      });
      clientHarness.onMessage?.({
        type: "playback",
        instruction: {
          id: "instruction-failed",
          overlayId: "default",
          moduleId: "alerts",
          purpose: "live",
          scope: "module",
          targetProfileId: "landscape",
          visual: {
            assetId: "missing-image",
            mediaType: "image",
            layout: { x: 10, y: 20, width: 300, height: 80, zIndex: 1 }
          },
          audio: null,
          text: null,
          tts: null,
          durationMs: 5_000
        }
      });
    });

    fireEvent.error(screen.getByTestId("overlay-visual-instruction-failed"));

    expect(clientHarness.reportFailed).toHaveBeenCalledWith("instruction-failed", expect.objectContaining({
      referenceId: expect.stringMatching(/^err_/),
      stage: "source-load",
      message: "Image playback failed",
      exception: expect.objectContaining({ type: expect.any(String) })
    }), expect.objectContaining({ terminalOutcome: "failed" }));
    expect(screen.queryByTestId("overlay-visual-instruction-failed")).not.toBeInTheDocument();
  });

  it("clears live output without rendering transport or internal diagnostics", () => {
    render(<OverlayApp />);

    act(() => {
      clientHarness.onMessage?.({ type: "audio-state", muted: false });
      clientHarness.onMessage?.({
        type: "composition",
        composition: { runtimeId: "fixture-runtime", canvas: sceneOutputCanvas(),
          overlayId: "default",
          purpose: "live",
          scope: "module",
          targetProfileId: "landscape",
          modules: [{
            moduleId: "alerts",
            enabled: true,
            instructions: [{
              id: "instruction-before-failure",
              overlayId: "default",
              moduleId: "alerts",
              purpose: "live",
              scope: "module",
              targetProfileId: "landscape",
              visual: null,
              audio: null,
              text: {
                text: "Visible before failure",
                layout: { x: 10, y: 20, width: 300, height: 80, zIndex: 1 }
              },
              tts: null,
              durationMs: 5_000
            }]
          }]
        }
      });
    });
    expect(screen.getByText("Visible before failure")).toBeInTheDocument();

    act(() => {
      clientHarness.onMessage?.({
        type: "error",
        message: "Internal overlay failure ref-overlay-secret"
      });
    });

    expect(screen.getByTestId("overlay-root")).toBeEmptyDOMElement();
    expect(document.body).not.toHaveTextContent("Internal overlay failure");
    expect(document.body).not.toHaveTextContent("ref-overlay-secret");
  });
});

function createTextInstruction(id: string, text: string) {
  return {
    id,
    overlayId: "default",
    moduleId: "alerts",
    purpose: "live" as const,
    scope: "module" as const,
    targetProfileId: "landscape",
    visual: null,
    audio: null,
    text: { text, layout: { x: 0, y: 0, width: 300, height: 80, zIndex: 1 } },
    tts: null,
    durationMs: 5_000
  };
}
