import type {
  ActionableManagementError,
  ProviderValidationResult,
  RegisteredProviderDetail,
  RegisteredProviderView
} from "@stream-jams/core";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, within } from "storybook/test";
import { allowActionErrorLogs } from "../../stories/expected-action-errors.js";
import { createStoryManagementApi } from "../../stories/mock-apis.js";
import type { ManagementApi, TwitchConnectionStatusView } from "../management-api.js";
import { EventSourcesPage } from "./EventSourcesPage.js";
import { TtsProvidersPage } from "./TtsProvidersPage.js";

const activeTwitch = provider("provider-twitch", "Main Twitch", "twitch", true, "connected", "active", "healthy");
const inactiveStreamerBot = provider("provider-streamerbot", "Studio Streamer.bot", "streamerbot", false, "connected", "inactive", "not-running");
const connectedTwitchStatus: TwitchConnectionStatusView = {
  connected: true,
  authorizationState: "ready",
  missingScopes: [],
  account: {
    accountId: "provider-story",
    login: "storyaccount",
    displayName: "Story account",
    scopes: ["user:read:chat"],
    connectedAt: "2026-07-15T05:00:00.000Z",
    updatedAt: "2026-07-15T05:00:00.000Z"
  }
};
const activationWarning: ActionableManagementError = {
  summary: "Active alerts use a different provider kind",
  cause: "Six active alerts currently use Main Twitch.",
  nextStep: "Confirm the switch, then review affected alerts before going live.",
  severity: "warning",
  occurredAt: "2026-07-15T05:00:00.000Z",
  referenceId: null,
  correction: { label: "Review active alerts", route: "/manage/modules/alerts" }
};
const runtimeError: ActionableManagementError = {
  summary: "Streamer.bot event intake failed",
  cause: "The WebSocket connection closed.",
  nextStep: "Start Streamer.bot's WebSocket server, then reactivate this event source.",
  severity: "error",
  occurredAt: "2026-07-15T05:00:00.000Z",
  referenceId: "ref-runtime-story",
  correction: { label: "Open Diagnostics", route: "/manage/diagnostics?reference=ref-runtime-story" }
};
const twitchRuntimeError: ActionableManagementError = {
  ...runtimeError,
  summary: "Twitch EventSub status degraded",
  cause: "Twitch API returned HTTP 401.",
  nextStep: "Reconnect Twitch, then confirm live status returns to Healthy."
};
const updateRequiredTwitchStatus: TwitchConnectionStatusView = {
  ...connectedTwitchStatus,
  authorizationState: "update-required",
  missingScopes: ["channel:read:hype_train", "channel:read:polls", "channel:read:predictions"]
};
const inactiveTwitchAuthorizationUpdate: RegisteredProviderView = {
  ...activeTwitch,
  active: false,
  intakeState: "inactive",
  liveStatus: "not-running",
  twitchAuthorization: {
    authorizationState: "update-required",
    missingScopes: ["channel:read:hype_train", "channel:read:polls", "channel:read:predictions"],
    account: {
      accountId: "provider-story",
      login: "storyaccount",
      displayName: "Story account",
      scopes: ["user:read:chat"],
      connectedAt: "2026-07-15T05:00:00.000Z",
      updatedAt: "2026-07-15T05:00:00.000Z"
    }
  }
};
const invalidValidation: ProviderValidationResult = {
  valid: false,
  connectionState: "error",
  intakeState: null,
  validatedAt: "2026-07-15T05:00:00.000Z",
  availableVoices: [],
  error: {
    summary: "Twitch validation failed",
    cause: "Twitch is not connected.",
    nextStep: "Connect Twitch, then retry validation.",
    severity: "error",
    occurredAt: "2026-07-15T05:00:00.000Z",
    referenceId: "ref-provider-story",
    correction: { label: "Open Diagnostics", route: "/manage/diagnostics?reference=ref-provider-story" }
  }
};

const meta = {
  tags: ["mantine-stage6a"],
  title: "Management/Providers",
  component: EventSourcesPage,
  beforeEach: () => {
    const originalOpen = window.open;
    window.open = () => null; // Story API approval is fictional; keep the external browser boundary disposable.
    return () => { window.open = originalOpen; };
  }
} satisfies Meta<typeof EventSourcesPage>;

export default meta;
type Story = StoryObj<typeof meta>;

export const ConfiguredEventSources: Story = {
  args: { managementApi: providerApi([activeTwitch, inactiveStreamerBot]) }
};

export const StreamerBotEffectSubscriptions: Story = {
  args: {
    managementApi: providerApi(
      [{ ...inactiveStreamerBot, active: true, intakeState: "active", liveStatus: "healthy" }],
      {
        getTwitchStatus: async () => connectedTwitchStatus,
        getStreamerBotSubscriptions: async () => ({
          providerId: inactiveStreamerBot.id,
          forwardTwitchEvents: true,
          available: true,
          sources: [
            { sourceKey: "Custom", eventTypes: ["Jump", "Spin"] },
            { sourceKey: "OBS", eventTypes: ["RecordingStarted", "SceneChanged"] }
          ],
          selected: [{ sourceKey: "OBS", eventTypes: ["SceneChanged"] }],
          unavailableSelections: [],
          twitchBroadcasterId: connectedTwitchStatus.account.accountId
        })
      }
    )
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement.ownerDocument.body); // Includes the real setup/activation portals.
    await expect(await canvas.findByRole("checkbox", { name: "SceneChanged" })).toBeChecked();
    await expect(canvas.getByLabelText("Twitch reward broadcaster")).toHaveValue("provider-story");
  }
};

export const StreamerBotUnavailableSubscription: Story = {
  args: {
    managementApi: providerApi(
      [{ ...inactiveStreamerBot, active: true, intakeState: "active", liveStatus: "healthy" }],
      {
        getStreamerBotSubscriptions: async () => ({
          providerId: inactiveStreamerBot.id,
          forwardTwitchEvents: true,
          available: true,
          sources: [{ sourceKey: "OBS", eventTypes: ["SceneChanged"] }],
          selected: [{ sourceKey: "OBS", eventTypes: ["MissingEvent"] }],
          unavailableSelections: [{ sourceKey: "OBS", eventTypes: ["MissingEvent"] }],
          twitchBroadcasterId: null
        })
      }
    )
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement.ownerDocument.body); // Includes the real setup/activation portals.
    await expect(await canvas.findByRole("alert")).toHaveTextContent("no longer advertised");
    await expect(canvas.getByRole("checkbox", { name: "MissingEvent (no longer advertised)" })).toBeChecked();
  }
};

export const TwitchReady: Story = {
  args: { managementApi: providerApi([], { getTwitchStatus: async () => connectedTwitchStatus }) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement.ownerDocument.body); // Includes the real setup/activation portals.
    await userEvent.click(await canvas.findByRole("button", { name: "Add event source" }));
    await userEvent.click(await canvas.findByRole("button", { name: "Continue" }));
    await canvas.findByText("Story account (@storyaccount)");
  }
};

export const TwitchAuthorizationUpdateRequired: Story = {
  args: {
    managementApi: providerApi(
      [inactiveTwitchAuthorizationUpdate],
      { getTwitchStatus: async () => updateRequiredTwitchStatus }
    )
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement.ownerDocument.body); // Includes the real setup/activation portals.
    await canvas.findByRole("heading", { name: "Authorization update required" });
    await userEvent.click(await canvas.findByRole("button", { name: "Reconnect Twitch" }));
    await canvas.findByRole("dialog", { name: "Reconnect Main Twitch" });
  }
};

export const TwitchCreatorGoalsPermissionMissing: Story = {
  args: {
    managementApi: providerApi(
      [{ ...activeTwitch, twitchAuthorization: { authorizationState: "ready", missingScopes: [], account: { ...connectedTwitchStatus.account, scopes: [...connectedTwitchStatus.account.scopes] } } }],
      { getTwitchStatus: async () => connectedTwitchStatus }
    )
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement.ownerDocument.body); // Includes the real setup/activation portals.
    await canvas.findByRole("heading", { name: "Creator Goals permission missing" });
    await userEvent.click(await canvas.findByRole("button", { name: "Reconnect Twitch" }));
    await canvas.findByRole("dialog", { name: "Reconnect Main Twitch" });
  }
};

export const TwitchReconnecting: Story = {
  args: {
    managementApi: providerApi([{ ...activeTwitch, liveStatus: "reconnecting" }], { getTwitchStatus: async () => connectedTwitchStatus })
  }
};

export const TwitchReconnectFailed: Story = {
  args: {
    managementApi: providerApi([{ ...activeTwitch, liveStatus: "error", error: twitchRuntimeError }], { getTwitchStatus: async () => connectedTwitchStatus })
  }
};

export const EventSourceRuntimeFailure: Story = {
  args: {
    managementApi: providerApi([
      { ...activeTwitch, kind: "streamerbot", name: "Studio Streamer.bot", liveStatus: "error", error: runtimeError },
      inactiveStreamerBot
    ])
  }
};

let liveStatusLoads = 0;
/** A failed background refresh keeps the last event-source state visible and labels it stale. */
export const LiveStatusRefreshFailure: Story = {
  beforeEach: () => { liveStatusLoads = 0; return allowActionErrorLogs("Unable to refresh live status"); },
  args: {
    managementApi: providerApi([activeTwitch, inactiveStreamerBot], {
      listRegisteredProviders: async (capability) => {
        if (capability !== "event-source") return [];
        if (++liveStatusLoads > 1) throw new Error("The local service is unavailable.");
        return [activeTwitch, inactiveStreamerBot];
      }
    })
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByText(/last known provider status; it may be stale/u, {}, { timeout: 7_000 });
    await expect(canvas.getAllByRole("alert").some((alert) => alert.textContent?.includes("Unable to refresh live status"))).toBe(true);
    await expect(canvas.getAllByText("Main Twitch")[0]).toBeVisible();
  }
};

/** A malformed event was rejected; the connection stays Healthy and the source shows a warning, not an error. */
export const EventSourceRejectedEvents: Story = {
  args: {
    managementApi: providerApi([
      {
        ...activeTwitch,
        kind: "streamerbot",
        name: "Studio Streamer.bot",
        liveStatus: "healthy",
        eventSourceWarnings: {
          rejectedEventCount: 3,
          lastRejectedAt: "2026-12-09T14:02:00.000Z",
          lastRejectionReferenceId: "ref-rejected-story",
          missingEventTypes: []
        }
      },
      inactiveStreamerBot
    ])
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByText("3 events rejected since this source connected");
    await expect(canvas.getByRole("link", { name: "Open diagnostics" })).toHaveAttribute("href", "/manage/diagnostics?reference=ref-rejected-story");
  }
};

/** An older Streamer.bot does not offer some events; the source still runs and lists what is missing. */
export const EventSourceMissingEvents: Story = {
  args: {
    managementApi: providerApi([
      {
        ...activeTwitch,
        kind: "streamerbot",
        name: "Studio Streamer.bot",
        liveStatus: "healthy",
        eventSourceWarnings: {
          rejectedEventCount: 0,
          lastRejectedAt: null,
          lastRejectionReferenceId: null,
          missingEventTypes: ["GiftBomb", "HypeTrainStart"]
        }
      }
    ])
  },
  play: async ({ canvasElement }) => {
    await within(canvasElement).findByText("Studio Streamer.bot does not offer 2 events Stream Jams uses");
  }
};

export const TwitchRuntimeFailureRecovery: Story = {
  args: {
    managementApi: providerApi(
      [{ ...activeTwitch, liveStatus: "error", error: twitchRuntimeError }],
      { getTwitchStatus: async () => connectedTwitchStatus }
    )
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement.ownerDocument.body); // Includes the real setup/activation portals.
    await userEvent.click(await canvas.findByRole("button", { name: "Reconnect Twitch" }));
    await canvas.findByRole("dialog", { name: "Reconnect Main Twitch" });
  }
};

export const ConfiguredTtsProvider: Story = {
  args: {
    managementApi: createStoryManagementApi({
      listRegisteredProviders: async (capability) => capability === "tts" ? [activeSpeakerBot] : [],
      getProvider: async () => speakerBotDetail,
      getTtsProviderSafetySettings: async () => speakerBotDetail.ttsSafety!,
      updateTtsSafety: async (_providerId, settings) => settings,
      testProviderVoice: async () => ({ delivered: true, error: null })
    })
  },
  render: (args) => <TtsProvidersPage {...args} />
};

export const SpeakerBotNeedsVoiceAlias: Story = {
  args: {
    managementApi: createStoryManagementApi({
      listRegisteredProviders: async (capability) => capability === "tts" ? [activeSpeakerBot] : [],
      getProvider: async () => ({
        ...speakerBotDetail,
        availableVoices: [],
        ttsSafety: { ...speakerBotDetail.ttsSafety!, defaultVoiceId: null }
      }),
      getTtsProviderSafetySettings: async () => ({ ...speakerBotDetail.ttsSafety!, defaultVoiceId: null })
    })
  },
  render: (args) => <TtsProvidersPage {...args} />
};

export const ValidationFailure: Story = {
  args: {
    managementApi: providerApi([], {
      getTwitchStatus: async () => connectedTwitchStatus,
      validateProvider: async () => invalidValidation
    })
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement.ownerDocument.body); // Includes the real setup/activation portals.
    await userEvent.click(await canvas.findByRole("button", { name: "Add event source" }));
    await userEvent.click(await canvas.findByRole("button", { name: "Continue" }));
    await userEvent.click(await canvas.findByRole("button", { name: "Test connection" }));
    await canvas.findByText("Twitch validation failed");
  }
};

export const StreamerBotAuthenticationRequired: Story = {
  args: { managementApi: providerApi([]) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement.ownerDocument.body); // Includes the real setup/activation portals.
    await userEvent.click(await canvas.findByRole("button", { name: "Add event source" }));
    await userEvent.selectOptions(canvas.getByLabelText("Provider type"), "streamerbot");
    await userEvent.click(canvas.getByRole("button", { name: "Continue" }));
    await expect(canvas.getByRole("button", { name: "Test connection" })).toBeDisabled();
    await expect(canvas.getByRole("checkbox", { name: "Allow an unauthenticated local connection" })).not.toBeChecked();
    await userEvent.click(canvas.getByRole("checkbox", { name: "Allow an unauthenticated local connection" }));
    await expect(canvas.getByRole("button", { name: "Test connection" })).toBeEnabled();
  }
};

export const TwitchConnectionRequired: Story = {
  args: { managementApi: providerApi([]) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement.ownerDocument.body); // Includes the real setup/activation portals.
    await userEvent.click(await canvas.findByRole("button", { name: "Add event source" }));
    await userEvent.click(await canvas.findByRole("button", { name: "Continue" }));
    await canvas.findByText("No Twitch account connected");
  }
};

export const TwitchConnectionLoading: Story = {
  args: {
    managementApi: providerApi([], {
      getTwitchStatus: () => new Promise<TwitchConnectionStatusView>(() => undefined)
    })
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement.ownerDocument.body); // Includes the real setup/activation portals.
    await userEvent.click(await canvas.findByRole("button", { name: "Add event source" }));
    await userEvent.click(await canvas.findByRole("button", { name: "Continue" }));
    await canvas.findByText("Checking Twitch connection...");
  }
};

export const TwitchAuthorizationWaiting: Story = {
  args: { managementApi: providerApi([]) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement.ownerDocument.body); // Includes the real setup/activation portals.
    await userEvent.click(await canvas.findByRole("button", { name: "Add event source" }));
    await userEvent.click(await canvas.findByRole("button", { name: "Continue" }));
    await userEvent.click(await canvas.findByRole("button", { name: "Connect Twitch" }));
    await canvas.findByRole("link", { name: "Open Twitch" });
    await canvas.findByText("STORY-CODE");
  }
};

export const TwitchPopupFallback: Story = {
  args: { managementApi: providerApi([]) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement.ownerDocument.body); // Includes the real setup/activation portals.
    const originalOpen = window.open;
    window.open = () => null;
    try {
      await userEvent.click(await canvas.findByRole("button", { name: "Add event source" }));
      await userEvent.click(await canvas.findByRole("button", { name: "Continue" }));
      await userEvent.click(await canvas.findByRole("button", { name: "Connect Twitch" }));
      await canvas.findByRole("link", { name: "Open Twitch" });
      await canvas.findByText("STORY-CODE");
    } finally {
      window.open = originalOpen;
    }
  }
};

export const TwitchReview: Story = {
  args: {
    managementApi: providerApi([], {
      startTwitchAuth: async () => ({
        authorizationId: "story-connected",
        verificationUri: "https://www.twitch.tv/activate",
        userCode: "CONNECTED-CODE",
        expiresAt: "2026-07-16T18:00:00.000Z",
        intervalSeconds: 1,
        scopes: []
      }),
      pollTwitchAuth: async () => ({ status: "connected", connection: connectedTwitchStatus })
    })
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement.ownerDocument.body); // Includes the real setup/activation portals.
    await userEvent.click(await canvas.findByRole("button", { name: "Add event source" }));
    await userEvent.click(await canvas.findByRole("button", { name: "Continue" }));
    await userEvent.click(await canvas.findByRole("button", { name: "Connect Twitch" }));
    await new Promise((resolve) => window.setTimeout(resolve, 1_050));
    await canvas.findByText("Story account (@storyaccount)");
    await canvas.findByRole("button", { name: "Test connection" });
  }
};

export const TwitchAuthorizationDenied: Story = {
  args: {
    managementApi: providerApi([], {
      startTwitchAuth: async () => ({
        authorizationId: "story-denied",
        verificationUri: "https://www.twitch.tv/activate",
        userCode: "DENIED-CODE",
        expiresAt: "2026-07-16T18:00:00.000Z",
        intervalSeconds: 1,
        scopes: []
      }),
      pollTwitchAuth: async () => ({ status: "failed", code: "TWITCH_OAUTH_DENIED", message: "Twitch authorization was denied" })
    })
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement.ownerDocument.body); // Includes the real setup/activation portals.
    await userEvent.click(await canvas.findByRole("button", { name: "Add event source" }));
    await userEvent.click(await canvas.findByRole("button", { name: "Continue" }));
    await userEvent.click(await canvas.findByRole("button", { name: "Connect Twitch" }));
    await new Promise((resolve) => window.setTimeout(resolve, 1_050));
    await expect(await canvas.findByRole("alert")).toHaveTextContent("Twitch authorization was denied");
    await canvas.findByRole("button", { name: "Try again" });
  }
};

export const TwitchAuthorizationExpired: Story = {
  args: {
    managementApi: providerApi([], {
      startTwitchAuth: async () => ({
        authorizationId: "story-expired",
        verificationUri: "https://www.twitch.tv/activate",
        userCode: "EXPIRED-CODE",
        expiresAt: "2026-07-16T18:00:00.000Z",
        intervalSeconds: 1,
        scopes: []
      }),
      pollTwitchAuth: async () => ({ status: "failed", code: "TWITCH_OAUTH_EXPIRED", message: "Twitch authorization expired" })
    })
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement.ownerDocument.body); // Includes the real setup/activation portals.
    await userEvent.click(await canvas.findByRole("button", { name: "Add event source" }));
    await userEvent.click(await canvas.findByRole("button", { name: "Continue" }));
    await userEvent.click(await canvas.findByRole("button", { name: "Connect Twitch" }));
    await new Promise((resolve) => window.setTimeout(resolve, 1_050));
    await expect(await canvas.findByRole("alert")).toHaveTextContent("Twitch authorization expired");
    await canvas.findByRole("button", { name: "Try again" });
  }
};

export const RegistrationSuccess: Story = {
  args: {
    managementApi: providerApi([activeTwitch], {
      getTwitchStatus: async () => connectedTwitchStatus,
      registerProvider: async () => ({
        status: "registered",
        provider: detail(activeTwitch),
        validation: {
          valid: true,
          connectionState: "connected",
          intakeState: "active",
          validatedAt: "2026-07-15T05:00:00.000Z",
          availableVoices: [],
          error: null
        }
      })
    })
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement.ownerDocument.body); // Includes the real setup/activation portals.
    await userEvent.click(await canvas.findByRole("button", { name: "Add event source" }));
    await userEvent.click(await canvas.findByRole("button", { name: "Continue" }));
    await userEvent.click(await canvas.findByRole("button", { name: "Test connection" }));
    await userEvent.click(await canvas.findByRole("button", { name: "Register event source" }));
    await canvas.findByText("Main Twitch registered and active.");
  }
};

export const ActivationWarning: Story = {
  args: { managementApi: providerApi([activeTwitch, inactiveStreamerBot]) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement.ownerDocument.body); // Includes the real setup/activation portals.
    await userEvent.click(await canvas.findByRole("button", { name: "Activate Studio Streamer.bot" }));
    await canvas.findByRole("dialog", { name: "Activate Studio Streamer.bot?" });
  }
};

export const ActivationWithNoAffectedAlerts: Story = {
  args: {
    managementApi: providerApi([activeTwitch, inactiveStreamerBot], {
      getProviderActivationImpact: async () => ({
        matchedAlertCount: 0,
        unmatchedAlertCount: 0,
        blockers: [],
        warnings: []
      })
    })
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement.ownerDocument.body); // Includes the real setup/activation portals.
    const row = await canvas.findByRole("row", { name: /Studio Streamer\.bot/u });
    await userEvent.click(row);
    await expect(await canvas.findByText(/No active alerts are affected/u)).toBeVisible();
    await userEvent.click(within(row).getByRole("button", { name: "Activate Studio Streamer.bot" }));
    await expect(await canvas.findByRole("dialog", { name: "Activate Studio Streamer.bot?" })).toHaveTextContent("No active alerts are affected.");
  }
};

const activeStreamerBot: RegisteredProviderView = { ...inactiveStreamerBot, active: true, intakeState: "active", liveStatus: "healthy" };
const overlappingTwitchWarning: ActionableManagementError = {
  summary: "Twitch events will arrive from two sources",
  cause: "Main Twitch and Studio Streamer.bot both deliver the same Twitch events. Duplicates are merged, so each event plays once.",
  nextStep: "Confirm to use both, or turn off Twitch forwarding in Studio Streamer.bot so direct Twitch is the only Twitch path.",
  severity: "warning",
  occurredAt: "2026-07-15T05:00:00.000Z",
  referenceId: null,
  correction: { label: "Review Twitch forwarding", route: "/manage/event-sources?provider=provider-streamerbot" }
};

export const TwoEventSourcesInUse: Story = {
  args: { initialProviderId: activeStreamerBot.id, managementApi: providerApi([activeTwitch, activeStreamerBot]) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement.ownerDocument.body);
    const forwarding = await canvas.findByRole("region", { name: "Twitch forwarding" });
    await expect(forwarding).toHaveTextContent("Direct Twitch is also in use");
    await expect(within(forwarding).getByRole("checkbox", { name: "Forward Twitch events from Streamer.bot" })).toBeChecked();
    await expect(canvas.getAllByText("In use", { selector: "table *" })).toHaveLength(2);
  }
};

export const OverlappingTwitchActivation: Story = {
  args: {
    managementApi: providerApi([activeTwitch, inactiveStreamerBot], {
      getProviderActivationImpact: async () => ({ matchedAlertCount: 6, unmatchedAlertCount: 0, blockers: [], warnings: [overlappingTwitchWarning] })
    })
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement.ownerDocument.body);
    await userEvent.click(await canvas.findByRole("button", { name: "Activate Studio Streamer.bot" }));
    const dialog = await canvas.findByRole("dialog", { name: "Activate Studio Streamer.bot?" });
    await expect(dialog).toHaveTextContent("Studio Streamer.bot will be used alongside Main Twitch");
    await expect(dialog).toHaveTextContent("Twitch events will arrive from two sources");
  }
};

export const StreamerBotForwardingOff: Story = {
  args: {
    initialProviderId: activeStreamerBot.id,
    managementApi: providerApi([activeTwitch, activeStreamerBot], {
      getProvider: async (providerId) => {
        const found = detail([activeTwitch, activeStreamerBot].find((candidate) => candidate.id === providerId) ?? activeTwitch);
        return found.provider.kind === "streamerbot" ? { ...found, configuration: { ...found.configuration, forwardTwitchEvents: false } } : found;
      }
    })
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement.ownerDocument.body);
    const forwarding = await canvas.findByRole("region", { name: "Twitch forwarding" });
    await expect(forwarding).toHaveTextContent("Twitch events come from direct Twitch");
    await expect(within(forwarding).getByRole("checkbox", { name: "Forward Twitch events from Streamer.bot" })).not.toBeChecked();
  }
};

export const DeactivationWarning: Story = {
  tags: ["mantine-stage6a-deactivation"],
  args: { managementApi: providerApi([activeTwitch, inactiveStreamerBot]) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement.ownerDocument.body); // Includes the real setup/activation portals.
    await userEvent.click(await canvas.findByRole("button", { name: "Deactivate Main Twitch" }));
    await canvas.findByRole("dialog", { name: "Deactivate Main Twitch?" });
  }
};

function provider(
  id: string,
  name: string,
  kind: "twitch" | "streamerbot",
  active: boolean,
  connectionState: RegisteredProviderView["connectionState"],
  intakeState: RegisteredProviderView["intakeState"],
  liveStatus: RegisteredProviderView["liveStatus"]
): RegisteredProviderView {
  return {
    id,
    name,
    kind,
    capability: "event-source",
    active,
    connectionState,
    intakeState,
    ...(liveStatus === undefined ? {} : { liveStatus }),
    validatedAt: "2026-07-15T05:00:00.000Z",
    error: null,
    usedByAlertCount: 6
  };
}

const activeSpeakerBot: RegisteredProviderView = {
  id: "provider-speakerbot",
  name: "Studio Speaker.bot",
  kind: "speakerbot",
  capability: "tts",
  active: true,
  connectionState: "connected",
  intakeState: null,
  validatedAt: "2026-07-15T05:00:00.000Z",
  error: null,
  usedByAlertCount: 3
};

const speakerBotDetail: RegisteredProviderDetail = {
  provider: activeSpeakerBot,
  configuration: { protocol: "ws", host: "127.0.0.1", port: 7680, endpoint: "/" },
  availableVoices: [{ id: "voice-default", label: "Default voice" }],
  ttsSafety: {
    defaultVoiceId: "voice-default",
    volume: 0.8,
    minimumRate: 0.5,
    maximumRate: 2,
    maximumTextLength: 240
  }
};

function providerApi(providers: readonly RegisteredProviderView[], overrides: Partial<ManagementApi> = {}) {
  return createStoryManagementApi({
    listRegisteredProviders: async (capability) => capability === "event-source" ? providers : [],
    getProvider: async (providerId) => detail(providers.find((candidate) => candidate.id === providerId) ?? activeTwitch),
    getProviderActivationImpact: async () => ({
      matchedAlertCount: 0,
      unmatchedAlertCount: 6,
      blockers: [],
      warnings: [activationWarning]
    }),
    ...overrides
  });
}

function detail(providerView: RegisteredProviderView): RegisteredProviderDetail {
  return {
    provider: providerView,
    configuration: providerView.kind === "streamerbot"
      ? { protocol: "ws", host: "127.0.0.1", port: 8080, endpoint: "/" }
      : {},
    availableVoices: [],
    ttsSafety: null
  };
}
