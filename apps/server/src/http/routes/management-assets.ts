import {
  assetChangeImpactSchema,
  assetLibraryItemSchema,
  assetMediaTypeSchema,
  assetMetadataUpdateInputSchema
} from "@stream-jams/core";
import type { FastifyInstance, preHandlerHookHandler } from "fastify";
import { mapDomainErrors } from "../domain-error-table.js";
import { sendHttpError } from "../errors.js";
import type { AssetLibraryService } from "../../modules/assets/asset-library-service.js";
import { parseList, readParam, readValue } from "./management-route-errors.js";

type AssetLibraryCommands = Pick<
  AssetLibraryService,
  "listItems" | "updateMetadata" | "getChangeImpact" | "deleteAsset" | "repairDuration"
>;

export interface ManagementAssetRouteDependencies {
  readonly managementAssetLibraryService: AssetLibraryCommands;
  readonly preHandlers: preHandlerHookHandler[];
}

export function registerManagementAssetRoutes(
  app: FastifyInstance,
  dependencies: ManagementAssetRouteDependencies
): void {
  const { managementAssetLibraryService: assets } = dependencies;
  const preHandler = dependencies.preHandlers;

  app.get("/management/assets/library", { preHandler }, async () =>
    parseList(await assets.listItems(), assetLibraryItemSchema)
  );

  app.patch("/management/assets/:assetId", { preHandler }, mapDomainErrors("assets", async (request, reply) => {
    const input = assetMetadataUpdateInputSchema.safeParse(request.body);
    if (!input.success) {
      return sendHttpError(reply, 400, {
        code: "INVALID_ASSET_METADATA",
        message: "Enter a display name and valid asset tags."
      });
    }
    return assetLibraryItemSchema.parse(
      await assets.updateMetadata(readParam(request.params, "assetId"), input.data)
    );
  }));

  app.get("/management/assets/:assetId/change-impact", { preHandler }, mapDomainErrors("assets", async (request, reply) => {
    const candidateValue = readValue(request.query, "candidateMediaType");
    const candidate = candidateValue === undefined ? undefined : assetMediaTypeSchema.safeParse(candidateValue);
    if (candidate !== undefined && !candidate.success) {
      return sendHttpError(reply, 400, {
        code: "INVALID_ASSET_MEDIA_TYPE",
        message: "candidateMediaType must be image, gif, video, or audio."
      });
    }
    return assetChangeImpactSchema.parse(
      await assets.getChangeImpact(readParam(request.params, "assetId"), candidate?.data)
    );
  }));

  app.post("/management/assets/:assetId/repair-duration", { preHandler }, mapDomainErrors("asset-repair", async (request) =>
    assetLibraryItemSchema.parse(await assets.repairDuration(readParam(request.params, "assetId")))));

  app.delete("/management/assets/:assetId", { preHandler }, mapDomainErrors("assets", async (request, reply) => {
    await assets.deleteAsset(readParam(request.params, "assetId"));
    return reply.status(204).send();
  }));
}
