import type { AudioOutputStatus } from "@stream-jams/core";
import { useCallback } from "react";
import { useStatusPoll } from "../foundation/use-status-poll.js";
import type { AudioApi } from "./audio-api.js";

const refreshIntervalMs = 4_000;

export interface AudioStatusState {
  readonly status: AudioOutputStatus | null;
  readonly loading: boolean;
  readonly error: string | null;
  readonly refresh: () => Promise<void>;
}

export function useAudioStatus(audioApi: AudioApi): AudioStatusState {
  const load = useCallback(() => audioApi.getStatus(), [audioApi]);
  const { value, loading, error, refresh } = useStatusPoll(load, { intervalMs: refreshIntervalMs, toError: errorMessage });
  return { status: value, loading, error, refresh };
}

function errorMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : "Audio output status could not be refreshed.";
}
