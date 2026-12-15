import { sceneOutputCanvas } from "@stream-jams/core";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type {
  ModuleOutputRequest,
  OverlayComposition,
  OverlayCompositionService,
  OverlayModuleDefinition,
  OverlayModuleRegistry,
  UnifiedOutputRequest
} from "@stream-jams/core";
import { afterEach, describe, expect, it } from "vitest";
import type { ServerErrorLogEntry } from "../../app.js";
import {
  createWebShellAssetRouteTestApp,
  createWebShellOverlayRouteTestApp,
  createWebShellRouteTestApp
} from "./test-support/route-test-app.js";
import { LocalOverlayAccessService } from "../../modules/overlays/overlay-access-service.js";
import { InMemoryOverlayAccessKeyRepository } from "../../test-support/in-memory-overlay-access-key-repository.js";

const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

describe("web shell routes", () => {
  it.each(["/manage", "/manage/assets", "/operator"])("restricts executable content and framing on %s", async (url) => {
    const app = createWebShellRouteTestApp({
      metadata: { appName: "stream-jams", version: "1.2.3" },
      webBuildDirectory: await createWebBuildFixture()
    });

    const response = await app.inject({ method: "GET", url });

    expect(response.statusCode).toBe(200);
    const policy = response.headers["content-security-policy"];
    expect(policy).toContain("default-src 'none'");
    expect(policy).toContain("script-src 'self'");
    expect(policy).toContain("connect-src 'self' blob:");
    expect(policy).toContain("base-uri 'none'");
    expect(policy).toContain("form-action 'none'");
    expect(policy).toContain("frame-ancestors 'none'");
    expect(policy).not.toContain("'unsafe-eval'");
    expect(policy).not.toMatch(/script-src[^;]*'unsafe-inline'/u);
    expect(policy).not.toMatch(/https?:|wss?:|\*/u);
    expect(response.headers["x-frame-options"]).toBe("DENY");
    expect(response.headers["referrer-policy"]).toBe("no-referrer");
    await app.close();
  });

  it("serves manifest-driven management shell assets and redirects root to /manage", async () => {
    const webBuildDirectory = await createWebBuildFixture();
    const app = createWebShellAssetRouteTestApp({
      metadata: {
        appName: "stream-jams",
        version: "1.2.3"
      },
      webBuildDirectory,
      assetRepository: {
        async list() {
          return [];
        },
        async findById() {
          return null;
        }
      },
      mediaImportPipeline: {
        async importMedia() {
          throw new Error("Unused asset import dependency");
        }
      },
      assetStore: {
        async openRead() {
          throw new Error("Unused asset store dependency");
        }
      },
      managementAuthPreHandler: async (_request, reply) => reply.status(401).send(),
      managementRateLimitPreHandler: async () => undefined
    });

    const root = await app.inject({
      method: "GET",
      url: "/"
    });
    const management = await app.inject({
      method: "GET",
      url: "/manage"
    });
    const nestedManagement = await app.inject({
      method: "GET",
      url: "/manage/modules/alerts"
    });
    const operator = await app.inject({
      method: "GET",
      url: "/operator"
    });
    const assetApi = await app.inject({
      method: "GET",
      url: "/assets"
    });
    const legacyManagement = await app.inject({
      method: "GET",
      url: "/event-sources"
    });
    const removedLegacyPage = await app.inject({
      method: "GET",
      url: "/legacy/playback"
    });
    const script = await app.inject({
      method: "GET",
      url: "/assets/index-test.js"
    });
    const source = await app.inject({
      method: "GET",
      url: "/src/main.tsx"
    });

    expect(root.statusCode).toBe(302);
    expect(root.headers.location).toBe("/manage");
    expect(management.statusCode).toBe(200);
    expect(management.headers["content-type"]).toContain("text/html");
    expect(management.headers["referrer-policy"]).toBe("no-referrer");
    expect(management.body).toContain('<meta name="referrer" content="no-referrer">');
    expect(management.body).toContain('<link rel="modulepreload" crossorigin href="/assets/vendor-test.js">');
    expect(management.body).toContain('<link rel="stylesheet" crossorigin href="/assets/index-test.css">');
    expect(management.body).toContain('<script type="module" crossorigin src="/assets/index-test.js"></script>');
    expect(management.body).not.toContain("management-test.js");
    expect(management.body).not.toContain("operator-test.js");
    expect(management.body).not.toContain("overlay-test.js");
    expect(management.body).not.toContain("/src/main.tsx");
    expect(nestedManagement.statusCode).toBe(200);
    expect(nestedManagement.headers["content-type"]).toContain("text/html");
    expect(nestedManagement.body).toBe(management.body);
    expect(operator.statusCode).toBe(200);
    expect(operator.headers["content-type"]).toContain("text/html");
    expect(operator.body).toBe(management.body);
    expect(assetApi.statusCode).toBe(401);
    expect(legacyManagement.statusCode).toBe(404);
    expect(removedLegacyPage.statusCode).toBe(302);
    expect(removedLegacyPage.headers.location).toBe("/manage");
    expect(script.statusCode).toBe(200);
    expect(script.body).toBe("console.log('built app');");
    expect(source.statusCode).toBe(404);
  });

  it("does not let non-canonical static paths bypass authenticated asset routes", async () => {
    const webBuildDirectory = await createWebBuildFixture();
    const collidingAssetDirectory = join(webBuildDirectory, "assets", "asset_1");
    await mkdir(collidingAssetDirectory, { recursive: true });
    await writeFile(join(collidingAssetDirectory, "file"), "static route must not bypass auth", "utf8");
    const app = createWebShellAssetRouteTestApp({
      metadata: {
        appName: "stream-jams",
        version: "1.2.3"
      },
      webBuildDirectory,
      assetRepository: {
        async list() {
          return [];
        },
        async findById() {
          return null;
        }
      },
      mediaImportPipeline: {
        async importMedia() {
          throw new Error("Unused asset import dependency");
        }
      },
      assetStore: {
        async openRead() {
          throw new Error("Unused asset store dependency");
        }
      },
      managementAuthPreHandler: async (_request, reply) => reply.status(401).send(),
      managementRateLimitPreHandler: async () => undefined
    });

    for (const url of ["/assets/public/../asset_1/file", "/assets/public/%2E%2E/asset_1/file"]) {
      const response = await app.inject({ method: "GET", url });

      expect(response.statusCode).toBe(401);
      expect(response.body).not.toContain("static route must not bypass auth");
    }
  });

  it("returns a safe error envelope and logs details when the web build is unavailable", async () => {
    const webBuildDirectory = await createTemporaryDirectory();
    const serverErrors: ServerErrorLogEntry[] = [];
    const app = createWebShellRouteTestApp({
      metadata: {
        appName: "stream-jams",
        version: "1.2.3"
      },
      webBuildDirectory,
      generateServerErrorId: () => "err_web_build",
      serverErrorLogger(entry) {
        serverErrors.push(entry);
      }
    });

    const response = await app.inject({
      method: "GET",
      url: "/manage"
    });

    expect(response.statusCode).toBe(503);
    expect(response.json()).toEqual({
      error: {
        code: "WEB_BUILD_UNAVAILABLE",
        id: "err_web_build",
        message: "Web build assets are unavailable. Run the production web build before opening Stream Jams."
      }
    });
    expect(serverErrors).toHaveLength(1);
    expect(serverErrors[0]).toMatchObject({
      code: "WEB_BUILD_UNAVAILABLE",
      errorId: "err_web_build",
      method: "GET",
      statusCode: 503,
      url: "/manage"
    });
  });

  it("serves management and overlay shells from the same manifest-driven local app fixture", async () => {
    const webBuildDirectory = await createWebBuildFixture();
    const overlayAccessService = createAccessService(["ovl_moduleLive"]);
    const created = await overlayAccessService.createKey({
      overlayId: "default",
      moduleId: "alerts",
      purpose: "live",
      scope: "module", targetProfileId: "landscape"
    });
    const app = createWebShellOverlayRouteTestApp({
      metadata: {
        appName: "stream-jams",
        version: "1.2.3"
      },
      webBuildDirectory,
      overlayAccessService,
      overlayCompositionService: new NoopOverlayCompositionService(),
      overlayModuleRegistry: createRegistry(["alerts"])
    });

    const management = await app.inject({
      method: "GET",
      url: "/manage"
    });
    const overlay = await app.inject({
      method: "GET",
      url: `/overlay/modules/alerts/live/${created.rawKey}?profile=landscape`
    });

    expect(management.statusCode).toBe(200);
    expect(management.body).toContain('<script type="module" crossorigin src="/assets/index-test.js"></script>');
    expect(overlay.statusCode).toBe(200);
    expect(overlay.headers["content-type"]).toContain("text/html");
    expect(overlay.headers["content-security-policy"]).toBeUndefined();
    expect(overlay.headers["x-frame-options"]).toBeUndefined();
    expect(overlay.headers["referrer-policy"]).toBe("no-referrer");
    expect(overlay.body).toContain('<script type="module" crossorigin src="/assets/index-test.js"></script>');
    expect(overlay.body).not.toContain("/src/main.tsx");
    expect(overlay.body).not.toContain(created.rawKey);
  });
});

async function createWebBuildFixture(): Promise<string> {
  const webBuildDirectory = await createTemporaryDirectory();
  await mkdir(join(webBuildDirectory, ".vite"), { recursive: true });
  await mkdir(join(webBuildDirectory, "assets"), { recursive: true });
  await writeFile(join(webBuildDirectory, "assets", "index-test.js"), "console.log('built app');", "utf8");
  await writeFile(join(webBuildDirectory, "assets", "index-test.css"), "body { color: black; }", "utf8");
  await writeFile(join(webBuildDirectory, "assets", "vendor-test.js"), "export {};", "utf8");
  await writeFile(join(webBuildDirectory, "assets", "management-test.js"), "export {};", "utf8");
  await writeFile(join(webBuildDirectory, "assets", "operator-test.js"), "export {};", "utf8");
  await writeFile(join(webBuildDirectory, "assets", "overlay-test.js"), "export {};", "utf8");
  await writeFile(
    join(webBuildDirectory, ".vite", "manifest.json"),
    JSON.stringify({
      "index.html": {
        file: "assets/index-test.js",
        isEntry: true,
        css: ["assets/index-test.css"],
        imports: ["_vendor.js"],
        dynamicImports: ["src/App.tsx", "src/operator/OperatorApp.tsx", "src/overlay/OverlayApp.tsx"]
      },
      "_vendor.js": {
        file: "assets/vendor-test.js"
      },
      "src/App.tsx": {
        file: "assets/management-test.js",
        src: "src/App.tsx",
        isDynamicEntry: true,
        imports: ["_vendor.js"]
      },
      "src/operator/OperatorApp.tsx": {
        file: "assets/operator-test.js",
        src: "src/operator/OperatorApp.tsx",
        isDynamicEntry: true,
        imports: ["_vendor.js"]
      },
      "src/overlay/OverlayApp.tsx": {
        file: "assets/overlay-test.js",
        src: "src/overlay/OverlayApp.tsx",
        isDynamicEntry: true,
        imports: ["_vendor.js"]
      }
    }),
    "utf8"
  );

  return webBuildDirectory;
}

async function createTemporaryDirectory(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), "stream-jams-web-shell-"));
  temporaryDirectories.push(directory);
  return directory;
}

function createAccessService(rawKeys: readonly string[]): LocalOverlayAccessService {
  let rawKeyIndex = 0;
  let id = 0;
  return new LocalOverlayAccessService({
    repository: new InMemoryOverlayAccessKeyRepository(),
    clock: () => new Date("2026-05-30T12:00:00.000Z"),
    generateId: () => {
      id += 1;
      return `key-${id}`;
    },
    generateRawKey: () => {
      const rawKey = rawKeys[rawKeyIndex];
      rawKeyIndex += 1;
      if (rawKey === undefined) {
        throw new Error("Missing raw key fixture");
      }

      return rawKey;
    }
  });
}

function createRegistry(moduleIds: readonly string[]): Pick<OverlayModuleRegistry, "listModules"> {
  return {
    listModules() {
      return moduleIds.map(
        (id) =>
          ({
            id
          }) as OverlayModuleDefinition
      );
    }
  };
}

class NoopOverlayCompositionService implements OverlayCompositionService {
  async resolveModuleOutput(request: ModuleOutputRequest): Promise<OverlayComposition> {
    return { runtimeId: "fixture-runtime", canvas: sceneOutputCanvas(),
      overlayId: request.overlayId,
      purpose: request.purpose,
      scope: "module",
      modules: []
    };
  }

  async resolveUnifiedOutput(request: UnifiedOutputRequest): Promise<OverlayComposition> {
    return { runtimeId: "fixture-runtime", canvas: sceneOutputCanvas(),
      overlayId: request.overlayId,
      purpose: request.purpose,
      scope: "unified",
      modules: []
    };
  }
}
