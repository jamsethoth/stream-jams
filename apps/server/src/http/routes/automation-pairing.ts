import { z } from "zod";
import type { FastifyInstance, preHandlerHookHandler } from "fastify";
import { proofInputSchema, type AutomationCredentialService } from "../../modules/automation/automation-credential-service.js";
import { getAutomationGrant } from "../middleware/automation-security.js";
import { mapDomainErrors } from "../domain-error-table.js";
export interface AutomationPairingRouteDependencies {
 readonly automationCredentialService: AutomationCredentialService;
 readonly managementAuthPreHandler: preHandlerHookHandler;
 readonly automationMachinePreHandler: preHandlerHookHandler;
 readonly automationAuthPreHandler: preHandlerHookHandler;
}
const emptyBody = z.object({}).strict();
const params = z.object({ pairingId: z.uuid() });
export function registerAutomationPairingRoutes(app: FastifyInstance, d: AutomationPairingRouteDependencies): void {
 const s = d.automationCredentialService;
 const machine = { preHandler: d.automationMachinePreHandler, bodyLimit: 4096 };
 const management = { preHandler: d.managementAuthPreHandler, bodyLimit: 4096 };
 app.post("/automation/v1/pairings", machine, mapDomainErrors("automation-pairing", async (req, reply) => reply.status(201).send(s.createPairing(req.body))));
 for (const action of ["status", "exchange"] as const) app.post(`/automation/v1/pairings/:pairingId/${action}`, machine, mapDomainErrors("automation-pairing", async (req, reply) => { const id = params.parse(req.params).pairingId; const { verifier } = proofInputSchema.parse(req.body); reply.header("cache-control", "no-store"); return action === "status" ? s.pairingStatus(id, verifier) : s.exchange(id, verifier); }));
 app.post("/automation/v1/grants/self/revoke", { preHandler: d.automationAuthPreHandler, bodyLimit: 4096 }, mapDomainErrors("automation-pairing", async (req) => { emptyBody.parse(req.body ?? {}); return { revoked: s.revoke(getAutomationGrant(req).id) }; }));
 app.get("/api/automation/pairings", management, async () => s.listPairings());
 app.get("/api/automation/pairings/:pairingId", management, mapDomainErrors("automation-pairing", async (req) => s.getPairing(params.parse(req.params).pairingId)));
 app.post("/api/automation/pairings/:pairingId/approve", management, mapDomainErrors("automation-pairing", async (req) => s.approve(params.parse(req.params).pairingId, req.body)));
 app.post("/api/automation/pairings/:pairingId/deny", management, mapDomainErrors("automation-pairing", async (req) => { emptyBody.parse(req.body ?? {}); return s.deny(params.parse(req.params).pairingId); }));
 app.get("/api/automation/grants", management, mapDomainErrors("automation-pairing", async () => s.listGrants()));
 app.post("/api/automation/grants/:grantId/revoke", management, mapDomainErrors("automation-pairing", async (req) => { emptyBody.parse(req.body ?? {}); return { revoked: s.revoke(z.object({ grantId: z.uuid() }).parse(req.params).grantId) }; }));
}
