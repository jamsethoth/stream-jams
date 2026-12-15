import { createHash, randomBytes } from "node:crypto";
import { isOrdinaryOverlayOutput } from "@stream-jams/core";
import type {
  CreateOverlayKeyInput,
  CreatedOverlayAccessKey,
  OverlayAccessKey,
  OverlayAccessKeyRepository,
  OverlayAccessService,
  OverlayAccessVerification,
  OverlayRouteAccessRequest,
  SecretRef
} from "@stream-jams/core";

export interface LocalOverlayAccessServiceOptions {
  readonly repository: OverlayAccessKeyRepository;
  readonly clock?: () => Date;
  readonly generateId?: () => string;
  readonly generateRawKey?: () => string;
  readonly createRouteKeySecretRef?: (keyId: string) => SecretRef;
}

/** Creates and verifies scoped overlay route keys without exposing raw keys after creation. */
export class LocalOverlayAccessService implements OverlayAccessService {
  readonly #repository: OverlayAccessKeyRepository;
  readonly #clock: () => Date;
  readonly #generateId: () => string;
  readonly #generateRawKey: () => string;
  readonly #createRouteKeySecretRef: (keyId: string) => SecretRef | null;

  constructor(options: LocalOverlayAccessServiceOptions) {
    this.#repository = options.repository;
    this.#clock = options.clock ?? (() => new Date());
    this.#generateId = options.generateId ?? generateOverlayAccessKeyId;
    this.#generateRawKey = options.generateRawKey ?? generateRawOverlayRouteKey;
    this.#createRouteKeySecretRef = options.createRouteKeySecretRef ?? (() => null);
  }

  async createKey(input: CreateOverlayKeyInput): Promise<CreatedOverlayAccessKey> {
    assertValidScopeInput(input);

    const rawKey = this.#generateRawKey();
    const keyId = this.#generateId();
    const record = await this.#repository.create({
      ...input,
      id: keyId,
      keyHash: hashOverlayRouteKey(rawKey),
      routeKeySecretRef: this.#createRouteKeySecretRef(keyId),
      createdAt: this.#clock().toISOString()
    });

    return { rawKey, record };
  }

  async verifyRouteAccess(request: OverlayRouteAccessRequest): Promise<OverlayAccessVerification> {
    if (!isOrdinaryOverlayOutput(request, true)) return { authorized: false, reason: "scope-mismatch" };
    const requestedKeyHash = hashOverlayRouteKey(request.rawKey);
    const hashMatch = await this.#repository.findByHash(requestedKeyHash);

    if (hashMatch !== null && hashMatch.overlayId === request.overlayId) {
      if (hashMatch.revokedAt !== null) {
        return {
          authorized: false,
          reason: "revoked" as const
        };
      }

      if (hashMatch.scope !== request.scope) {
        return {
          authorized: false,
          reason: "scope-mismatch" as const
        };
      }

      if (hashMatch.purpose !== request.purpose) {
        return {
          authorized: false,
          reason: "purpose-mismatch" as const
        };
      }

      if (hashMatch.moduleId !== request.moduleId) {
        return {
          authorized: false,
          reason: "module-mismatch" as const
        };
      }

      if ((hashMatch.targetProfileId ?? null) !== (request.targetProfileId ?? null)) {
        return {
          authorized: false,
          reason: "profile-mismatch" as const
        };
      }

      return {
        authorized: true,
        record: hashMatch
      };
    }

    return {
      authorized: false,
      reason: (await this.#repository.hasOutput(request)) ? ("key-mismatch" as const) : ("not-found" as const)
    };
  }

  async revokeKey(keyId: string): Promise<OverlayAccessKey | null> {
    const record = await this.#repository.findById(keyId);
    if (record === null) {
      return null;
    }
    // Idempotent: the original revocation time is authoritative and is never overwritten.
    if (record.revokedAt !== null) {
      return record;
    }

    return this.#repository.update({
      ...record,
      revokedAt: this.#clock().toISOString()
    });
  }
}

export function generateRawOverlayRouteKey(): string {
  return `ovl_${randomBytes(32).toString("base64url")}`;
}

export function generateOverlayAccessKeyId(): string {
  return `overlay-key_${randomBytes(16).toString("base64url")}`;
}

export function hashOverlayRouteKey(rawKey: string): string {
  return `sha256:${createHash("sha256").update(rawKey, "utf8").digest("hex")}`;
}

function assertValidScopeInput(input: CreateOverlayKeyInput): void {
  if (!isOrdinaryOverlayOutput(input)) throw new Error("Overlay output retired or unsupported. Use an ordinary module profile source from management.");
}
