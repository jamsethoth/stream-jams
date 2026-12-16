import type { ModuleMuteState, OverlayComposition, OverlayInstruction, OverlayModuleSnapshot } from "@stream-jams/core";
import { cancelSpeech, stopSpeech } from "./browser-speech.js";
import type { OverlayPlaybackEvent } from "./components/OverlaySurface.js";
import { connectOverlayClient, type OverlayClientConnection, type OverlayClientMessage, type ParsedOverlayRoute } from "./overlay-client.js";

export interface OverlaySnapshot {
  readonly composition: OverlayComposition;
  readonly preparingInstructionIds: ReadonlySet<string>;
  readonly muted: boolean;
  readonly moduleMutes: ModuleMuteState | undefined;
  readonly videoMirror: OverlayClientConnection["videoMirror"] | undefined;
}

type OverlayMutation = Extract<OverlayClientMessage, { readonly type: "playback" | "prepare" | "stop" }>;

const maximumPendingMutations = 100;
const maximumSeenInstructions = 1000;

/** Owns one browser source's connection and what it shows. React only renders the snapshot. */
export class OverlayController {
  #snapshot: OverlaySnapshot | null = null;
  #connection: OverlayClientConnection | null = null;
  #composition: OverlayComposition | null = null;
  #muted: boolean | null = null;
  #moduleMutes: ModuleMuteState | undefined;
  #pendingMutations: OverlayMutation[] = [];
  #bootstrapFailed = false;
  readonly #seenIds = new Set<string>();
  readonly #preparedIds = new Set<string>();
  readonly #listeners = new Set<() => void>();

  constructor(private readonly route: ParsedOverlayRoute, private readonly connectClient = connectOverlayClient) {}

  /** Null means the overlay must be transparent. */
  readonly getSnapshot = (): OverlaySnapshot | null => this.#snapshot;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => { this.#listeners.delete(listener); };
  };

  /** Opens the connection and returns the function that closes it; the controller can then connect again. */
  connect(): () => void {
    this.#bootstrapFailed = false;
    const connection = this.connectClient({ route: this.route, onMessage: message => this.#receive(message) });
    this.#connection = connection;
    return () => {
      connection.close();
      this.#connection = null;
      this.#reset();
    };
  }

  readonly reportPlayback = (event: OverlayPlaybackEvent): void => {
    if (event.status === "completed" || event.status === "failed") {
      this.#preparedIds.delete(event.instructionId);
      if (this.#composition !== null) this.#composition = removeInstructions(this.#composition, [event.instructionId]);
      this.#publish();
    }

    const reporter = this.#connection?.reporter;
    if (reporter === undefined) return;
    switch (event.status) {
      case "ready": reporter.reportReady(event.instructionId); break;
      case "started": reporter.reportStarted(event.instructionId, event.diagnostics); break;
      case "completed": reporter.reportCompleted(event.instructionId, event.diagnostics); break;
      case "duration": reporter.reportDuration(event.instructionId, event.mediaDurationMs); break;
      case "failed": reporter.reportFailed(event.instructionId, event.failure, event.diagnostics); break;
    }
  };

  #receive(message: OverlayClientMessage): void {
    if (this.#bootstrapFailed) return;
    switch (message.type) {
      case "composition": {
        const next = this.#pendingMutations.reduce(applyMutation, message.composition);
        this.#pendingMutations = [];
        this.#composition = this.#keepStreamedPlayback(next);
        break;
      }
      case "playback":
      case "prepare": {
        const { instruction } = message;
        if (!instructionMatchesRoute(this.route, instruction) || this.#seenIds.has(instruction.id)) return;
        this.#seenIds.add(instruction.id);
        if (this.#seenIds.size > maximumSeenInstructions) this.#seenIds.delete(this.#seenIds.values().next().value!);
        if (message.type === "prepare") this.#preparedIds.add(instruction.id);
        this.#mutate(message);
        break;
      }
      case "start":
        if (!this.#preparedIds.delete(message.instructionId)) return;
        if (this.#composition !== null) this.#composition = startInstruction(this.#composition, message.instructionId, message.startsAtEpochMs);
        break;
      case "stop":
        for (const id of message.instructionIds) this.#preparedIds.delete(id);
        // Only here: an alert that ends normally is removed by reportPlayback, and its speech finishes.
        stopSpeech(message.instructionIds);
        this.#mutate(message);
        break;
      case "audio-state":
        this.#muted = message.muted;
        this.#moduleMutes = message.moduleMutes;
        break;
      // Module browser sources have no surface layers; ignore without resetting the composition.
      case "surface-layers": return;
      case "error": this.#reset(); return;
    }
    this.#publish();
  }

  /** Applies a change, or queues it until this connection's first composition arrives. */
  #mutate(mutation: OverlayMutation): void {
    if (this.#composition !== null) {
      this.#composition = applyMutation(this.#composition, mutation);
    } else if (this.#pendingMutations.length < maximumPendingMutations) {
      this.#pendingMutations.push(mutation);
    } else {
      this.#bootstrapFailed = true;
      this.#connection?.close();
      this.#reset();
    }
  }

  /** Timer snapshots replace declarative state, not in-flight streamed playback. */
  #keepStreamedPlayback(next: OverlayComposition): OverlayComposition {
    return { ...next, modules: next.modules.map(module => {
      const current = module.enabled ? this.#composition?.modules.find(previous => previous.moduleId === module.moduleId)?.instructions ?? [] : [];
      const streamed = current.filter(instruction => this.#seenIds.has(instruction.id) && !module.instructions.some(declared => declared.id === instruction.id));
      return { ...module, instructions: [...module.instructions, ...streamed] };
    }) };
  }

  /** Fails closed until a new composition and mute state arrive. Seen IDs stay, so a reconnect never replays playback. */
  #reset(): void {
    this.#composition = null;
    this.#muted = null;
    this.#pendingMutations = [];
    this.#preparedIds.clear();
    cancelSpeech();
    this.#publish();
  }

  #publish(): void {
    const next = this.#composition === null || this.#muted === null ? null : {
      composition: this.#composition,
      preparingInstructionIds: new Set(this.#preparedIds),
      muted: this.#muted,
      moduleMutes: this.#moduleMutes,
      videoMirror: this.#connection?.videoMirror
    };
    if (next === null && this.#snapshot === null) return;
    this.#snapshot = next;
    for (const listener of this.#listeners) listener();
  }
}

function applyMutation(composition: OverlayComposition, mutation: OverlayMutation): OverlayComposition {
  return mutation.type === "stop"
    ? removeInstructions(composition, mutation.instructionIds)
    : appendInstruction(composition, mutation.instruction);
}

function appendInstruction(composition: OverlayComposition, instruction: OverlayInstruction): OverlayComposition {
  if (composition.modules.some(module => module.instructions.some(current => current.id === instruction.id))) return composition;
  const modules = composition.modules.map((module): OverlayModuleSnapshot => module.moduleId !== instruction.moduleId ? module
    : { ...module, instructions: [...module.instructions, instruction] });
  if (!modules.some(module => module.moduleId === instruction.moduleId)) {
    modules.push({ moduleId: instruction.moduleId, enabled: true, instructions: [instruction] });
  }
  return { ...composition, modules };
}

function startInstruction(composition: OverlayComposition, instructionId: string, startsAtEpochMs: number): OverlayComposition {
  return { ...composition, modules: composition.modules.map(module => ({ ...module,
    instructions: module.instructions.map(instruction => instruction.id !== instructionId ? instruction : { ...instruction,
      timing: { startsAtEpochMs, endsAtEpochMs: startsAtEpochMs + instruction.durationMs } }) })) };
}

function removeInstructions(composition: OverlayComposition, instructionIds: readonly string[]): OverlayComposition {
  const removed = new Set(instructionIds);
  if (!composition.modules.some(module => module.instructions.some(instruction => removed.has(instruction.id)))) return composition;
  return { ...composition, modules: composition.modules.map(module => ({ ...module,
    instructions: module.instructions.filter(instruction => !removed.has(instruction.id)) })) };
}

function instructionMatchesRoute(route: ParsedOverlayRoute, instruction: OverlayInstruction): boolean {
  return route.overlayId === instruction.overlayId
    && route.purpose === instruction.purpose
    && route.scope === instruction.scope
    && route.targetProfileId === (instruction.targetProfileId ?? null)
    && route.moduleId === (route.scope === "module" ? instruction.moduleId : null);
}
