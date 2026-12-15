import { DefaultAlertService } from "@stream-jams/core";
import Fastify from "fastify";
import { describe, expect, it, vi } from "vitest";
import { createInMemoryStreamJamsDatabase } from "../../modules/db/database.js";
import { AlertSetManagementService } from "../../modules/alerts/alert-set-management-service.js";
import { SqliteAlertAggregateMutationStore } from "../../modules/alerts/sqlite-alert-aggregate-mutation-store.js";
import { SqliteAlertEditorDocumentRepository } from "../../modules/alerts/sqlite-alert-editor-document-repository.js";
import { SqliteAlertRepository } from "../../modules/alerts/sqlite-alert-repository.js";
import { SqliteAlertSetMetadataRepository } from "../../modules/alerts/sqlite-alert-set-metadata-repository.js";
import { registerManagementAlertRoutes } from "./management-alerts.js";

describe("management Alert Set routes over the SQLite aggregate store", () => {
  it("answers a rename that read a stale set with a 409 and keeps the other writer's change", async () => {
    using database = createInMemoryStreamJamsDatabase();
    const alerts = new SqliteAlertRepository(database.connection);
    const metadata = new SqliteAlertSetMetadataRepository(database.connection);
    const documents = new SqliteAlertEditorDocumentRepository(database.connection);
    const alertService = new DefaultAlertService({ repository: alerts });
    let nextId = 0;
    const service = new AlertSetManagementService({
      alertService,
      metadataRepository: metadata,
      documents,
      getEditorDocument: async (editorId) => {
        const document = await documents.find(editorId);
        if (document === null) throw new Error(`No editor document ${editorId}`);
        return document;
      },
      generateId: (kind) => `${kind}-${(nextId += 1)}`,
      mutationStore: new SqliteAlertAggregateMutationStore(database.connection, alerts, metadata, documents),
      listBrowserSources: async () => []
    });
    const app = Fastify();
    registerManagementAlertRoutes(app, {
      alertSetManagementService: service,
      alertEditorService: {} as never,
      reportAlertEditorError: async () => { throw new Error("not used"); },
      preHandlers: []
    });

    const [starter] = await service.listSets();
    // The rename reads the set, then another writer renames it before the rename commits.
    const staleRead = await alertService.listCollections();
    alerts.saveCollectionSync({ ...(await alerts.findCollectionById(starter!.id))!, name: "Renamed elsewhere" });
    vi.spyOn(alertService, "listCollections").mockResolvedValue(staleRead);

    const response = await app.inject({
      method: "PATCH",
      url: `/management/alert-sets/${starter!.id}`,
      payload: { name: "Mine" }
    });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toEqual({
      error: {
        code: "ALERT_CONFIGURATION_CHANGED",
        message: "This alert set changed while your change was being saved. Refresh it and try again."
      }
    });
    await expect(alerts.findCollectionById(starter!.id)).resolves.toMatchObject({ name: "Renamed elsewhere", enabled: true });
    await app.close();
  });
});
