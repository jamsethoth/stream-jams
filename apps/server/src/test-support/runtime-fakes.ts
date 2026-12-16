import type { OsCredentialAdapter } from "../modules/security/os-secret-store.js";
import type { TwitchApiClient, TwitchCurrentUser, TwitchTokenGrant, TwitchValidatedToken } from "../modules/twitch/twitch-api-client.js";
import type { TwitchEventSubApiClient, TwitchEventSubCreateSubscriptionResult, TwitchEventSubSocket } from "../modules/twitch/twitch-eventsub-client.js";

/** Doubles shared by server tests. Keep a fake beside its test when the test depends on how it differs. */
export class RecordingCredentialAdapter implements OsCredentialAdapter {
  readonly operations: { readonly kind: "set" | "get" | "delete"; readonly service: string; readonly account: string }[] = [];
  readonly values = new Map<string, string>();

  async setPassword(service: string, account: string, password: string): Promise<void> {
    this.operations.push({ kind: "set", service, account });
    this.values.set(secretKeyFromCredential(service, account), password);
  }

  async getPassword(service: string, account: string): Promise<string | null> {
    this.operations.push({ kind: "get", service, account });
    return this.values.get(secretKeyFromCredential(service, account)) ?? null;
  }

  async deletePassword(service: string, account: string): Promise<boolean> {
    this.operations.push({ kind: "delete", service, account });
    return this.values.delete(secretKeyFromCredential(service, account));
  }
}

export class FailingCredentialAdapter implements OsCredentialAdapter {
  async setPassword(): Promise<void> {
    throw new Error("secret service unavailable");
  }

  async getPassword(): Promise<string | null> {
    throw new Error("secret service unavailable");
  }

  async deletePassword(): Promise<boolean> {
    throw new Error("secret service unavailable");
  }
}

export class ThrowingTwitchApiClient implements TwitchApiClient {
  async startDeviceAuthorization(): Promise<never> {
    throw new Error("Twitch device authorization must not run in this test");
  }

  async pollDeviceAuthorization(): Promise<never> {
    throw new Error("Twitch device authorization polling must not run in this test");
  }

  async refreshUserToken(): Promise<TwitchTokenGrant> {
    throw new Error("Twitch token refresh must not run in this test");
  }

  async validateToken(): Promise<TwitchValidatedToken> {
    throw new Error("Twitch token validation must not run in this test");
  }

  async getCurrentUser(): Promise<TwitchCurrentUser> {
    throw new Error("Twitch user lookup must not run in this test");
  }
}

export class ThrowingTwitchEventSubApiClient implements TwitchEventSubApiClient {
  async createSubscription(): Promise<TwitchEventSubCreateSubscriptionResult> {
    throw new Error("Twitch EventSub API calls must not run in this test");
  }
}

export function forbiddenTwitchSocket(): TwitchEventSubSocket {
  throw new Error("Twitch EventSub sockets must not open in this test");
}

/** Tests never reach YouTube or Twitch: video detail lookups fail fast unless a test answers them. */
export const offlineVideoMetadataFetch: typeof fetch = async () => { throw new TypeError("Video detail lookups are offline in this fixture"); };

function secretKeyFromCredential(service: string, account: string): string {
  return `${service}:${account}`;
}
