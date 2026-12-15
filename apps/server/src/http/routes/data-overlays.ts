import { dataCanvasInputSchema, dataGoalInputSchema, dataIdSchema, dataResetGroupInputSchema, dataValueCreateInputSchema, dataValueDeltaInputSchema, dataValueSetInputSchema, dataValueUpdateInputSchema, twitchFollowerSourceInputSchema, twitchGoalSourceInputSchema, type DataOverlayService } from "@stream-jams/core";
import { z } from "zod";
import type { FastifyInstance, FastifyRequest, preHandlerHookHandler } from "fastify";
import { mapDomainErrors } from "../domain-error-table.js";
import type { TwitchDataSourceRuntime } from "../../modules/twitch/twitch-data-source-runtime.js";
import { dataTemplateSaveInputSchema, dataTemplateInstantiateInputSchema, dataTemplateInsertInputSchema, type DataTemplateService } from "@stream-jams/core";
export interface DataOverlayRouteDependencies {
  readonly dataOverlayService: DataOverlayService;
  readonly twitchDataSourceRuntime?: TwitchDataSourceRuntime;
  readonly dataTemplateService?: DataTemplateService;
  readonly managementAuthPreHandler: preHandlerHookHandler;
  readonly managementRateLimitPreHandler: preHandlerHookHandler;
}
const paramsSchema = z.object({ id: dataIdSchema }).strict();
const empty = z.object({}).strict();
export function registerDataOverlayRoutes(app: FastifyInstance, dependencies: DataOverlayRouteDependencies): void {
  const service = dependencies.dataOverlayService;
  const preHandler = [dependencies.managementRateLimitPreHandler, dependencies.managementAuthPreHandler];
  const handle = (work: (request: FastifyRequest) => unknown, status = 200) =>
    mapDomainErrors("data-overlays", async (request, reply) => reply.status(status).send(await work(request)));
  const id = (params: unknown) => paramsSchema.parse(params).id;
  app.get("/data-overlays", { preHandler }, async () => service.getState());
  app.get("/operator/data-overlays", { preHandler }, async () => service.getState());
  if (dependencies.dataTemplateService) {
    const templates = dependencies.dataTemplateService;
    app.get("/data-overlays/templates", { preHandler }, async () => templates.getCatalog());
    app.post("/data-overlays/templates/save", { preHandler }, handle((request) => templates.save(dataTemplateSaveInputSchema.parse(request.body)), 201));
    app.put("/data-overlays/templates/:id", { preHandler }, handle((request) => templates.replace(id(request.params), dataTemplateSaveInputSchema.parse(request.body))));
    app.delete("/data-overlays/templates/:id", { preHandler }, handle((request) => templates.delete(id(request.params))));
    app.post("/data-overlays/templates/:id/instantiate", { preHandler }, handle((request) => templates.instantiate(id(request.params), dataTemplateInstantiateInputSchema.parse(request.body)), 201));
    app.post("/data-overlays/templates/:id/insert", { preHandler }, handle((request) => templates.insert(id(request.params), dataTemplateInsertInputSchema.parse(request.body))));
  }
  if (dependencies.twitchDataSourceRuntime) {
    const runtime = dependencies.twitchDataSourceRuntime;
    app.get("/data-overlays/sources/twitch", { preHandler }, async () => runtime.getStatus());
    app.post("/data-overlays/sources/twitch/followers", { preHandler }, handle((request) => runtime.createFollowerSource(twitchFollowerSourceInputSchema.parse(request.body).name), 201));
    app.post("/data-overlays/sources/twitch/goals", { preHandler }, handle((request) => runtime.createGoalSource(twitchGoalSourceInputSchema.parse(request.body)), 201));
    app.put("/data-overlays/sources/twitch/goals/:id", { preHandler }, handle((request) => runtime.createGoalSource(twitchGoalSourceInputSchema.parse(request.body), id(request.params))));
  }
  app.put("/data-overlays/pins", { preHandler }, handle((request) => service.setPins(z.object({ valueIds: z.array(dataIdSchema) }).strict().parse(request.body).valueIds)));
  app.post("/data-overlays/values", { preHandler }, handle((request) => service.createValue(dataValueCreateInputSchema.parse(request.body)),201));
  app.patch("/data-overlays/values/:id", { preHandler }, handle((request) => service.updateValue(id(request.params),dataValueUpdateInputSchema.parse(request.body))));
  app.delete("/data-overlays/values/:id", { preHandler }, handle((request) => service.deleteValue(id(request.params))));
  app.post("/data-overlays/goals", { preHandler }, handle((request) => service.createGoal(dataGoalInputSchema.parse(request.body)),201));
  app.put("/data-overlays/goals/:id", { preHandler }, handle((request) => service.updateGoal(id(request.params),dataGoalInputSchema.parse(request.body))));
  app.delete("/data-overlays/goals/:id", { preHandler }, handle((request) => service.deleteGoal(id(request.params))));
  app.post("/data-overlays/groups", { preHandler }, handle((request) => service.createResetGroup(dataResetGroupInputSchema.parse(request.body)),201));
  app.put("/data-overlays/groups/:id", { preHandler }, handle((request) => service.updateResetGroup(id(request.params),dataResetGroupInputSchema.parse(request.body))));
  app.delete("/data-overlays/groups/:id", { preHandler }, handle((request) => service.deleteResetGroup(id(request.params))));
  app.post("/data-overlays/canvases", { preHandler }, handle((request) => service.createCanvas(dataCanvasInputSchema.parse(request.body)),201));
  app.put("/data-overlays/canvases/:id", { preHandler }, handle((request) => service.updateCanvas(id(request.params),dataCanvasInputSchema.parse(request.body))));
  app.delete("/data-overlays/canvases/:id", { preHandler }, handle((request) => service.deleteCanvas(id(request.params))));
  app.post("/operator/data-overlays/values/:id/set", { preHandler }, handle((request) => service.commandValue(id(request.params), { action: "set", ...dataValueSetInputSchema.parse(request.body) })));
  for (const action of ["add","subtract"] as const) app.post(`/operator/data-overlays/values/:id/${action}`, { preHandler }, handle((request) => service.commandValue(id(request.params), { action, ...dataValueDeltaInputSchema.parse(request.body) })));
  app.post("/operator/data-overlays/values/:id/reset", { preHandler }, handle((request) => { empty.parse(request.body ?? {}); return service.commandValue(id(request.params), { action: "reset" }); }));
  app.post("/operator/data-overlays/groups/:id/reset", { preHandler }, handle((request) => { empty.parse(request.body ?? {}); return service.resetGroup(id(request.params)); }));
  app.post("/operator/data-overlays/goals/:id/restart", { preHandler }, handle((request) => { empty.parse(request.body ?? {}); return service.restartGoal(id(request.params)); }));
  app.put("/operator/data-overlays/canvases/:id/visibility", { preHandler }, handle((request) => service.setCanvasVisibility(id(request.params),z.object({ enabled: z.boolean() }).strict().parse(request.body).enabled)));
}
