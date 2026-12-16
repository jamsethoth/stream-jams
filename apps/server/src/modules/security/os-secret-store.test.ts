import type { SecretRef } from "@stream-jams/core";
import { describe, expect, it } from "vitest";
import { RecordingCredentialAdapter } from "../../test-support/runtime-fakes.js";
import { OsSecretStore } from "./os-secret-store.js";

const twitchTokenRef: SecretRef = {
  namespace: "twitch",
  accountId: "channel-123",
  name: "oauth-token"
};

const streamerBotTokenRef: SecretRef = {
  namespace: "streamerbot",
  accountId: "local-profile",
  name: "websocket-token"
};

describe("OsSecretStore", () => {
  it("stores, reads, and deletes secrets through an injected credential adapter", async () => {
    const credentials = new RecordingCredentialAdapter();
    const store = new OsSecretStore({ credentials, servicePrefix: "stream-jams-test" });

    await store.setSecret(twitchTokenRef, "token-value");

    expect(credentials.values.get("stream-jams-test:twitch:oauth-token:channel-123")).toBe("token-value");
    await expect(store.getSecret(twitchTokenRef)).resolves.toBe("token-value");
    await expect(store.deleteSecret(twitchTokenRef)).resolves.toBeUndefined();
    await expect(store.getSecret(twitchTokenRef)).resolves.toBeNull();
  });

  it("stores Streamer.bot secrets under a distinct service namespace", async () => {
    const credentials = new RecordingCredentialAdapter();
    const store = new OsSecretStore({ credentials, servicePrefix: "stream-jams-test" });

    await store.setSecret(streamerBotTokenRef, "streamerbot-secret");

    expect(credentials.values.get("stream-jams-test:streamerbot:websocket-token:local-profile")).toBe("streamerbot-secret");
    await expect(store.getSecret(twitchTokenRef)).resolves.toBeNull();
  });

  it("validates SecretRef values before reaching the credential adapter", async () => {
    const credentials = new RecordingCredentialAdapter();
    const store = new OsSecretStore({ credentials });
    const invalidRef = { ...twitchTokenRef, accountId: " " } as SecretRef;

    await expect(store.setSecret(invalidRef, "token-value")).rejects.toThrow();
    expect(credentials.values.size).toBe(0);
  });
});
