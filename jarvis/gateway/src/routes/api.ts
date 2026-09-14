import { Router } from "express";
import { z } from "zod";
import { homeAssistant } from "../services/homeAssistant.js";
import { dockerGateway } from "../services/docker.js";
import { dockerEnabled, aiEnabled } from "../config.js";
import { logger } from "../logger.js";

export const api = Router();

/** État global — utilisé par le HUD au chargement puis en delta via WebSocket */
api.get("/status", (_req, res) => {
  res.json({
    ha: true,
    docker: dockerEnabled,
    ai: aiEnabled,
    time: new Date().toISOString(),
  });
});

api.get("/ha/entities", (_req, res) => {
  res.json(homeAssistant.getEntities());
});

const serviceCallSchema = z.object({
  domain: z.string().min(1),
  service: z.string().min(1),
  data: z.record(z.unknown()).default({}),
});

api.post("/ha/service", async (req, res) => {
  const parsed = serviceCallSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });

  try {
    await homeAssistant.callService(parsed.data.domain, parsed.data.service, parsed.data.data);
    res.json({ ok: true });
  } catch (err) {
    logger.error({ err }, "Échec de l'appel de service HA");
    res.status(502).json({ error: "ha_service_failed" });
  }
});

api.get("/ha/history/:entityId", async (req, res) => {
  try {
    const hours = Number(req.query.hours ?? 24);
    res.json(await homeAssistant.history(req.params.entityId, hours));
  } catch (err) {
    logger.error({ err }, "Échec de récupération de l'historique");
    res.status(502).json({ error: "ha_history_failed" });
  }
});

const converseSchema = z.object({
  text: z.string().min(1),
  conversationId: z.string().optional(),
});

/** Commande vocale/texte en langage naturel → Assist HA → IA locale (Ollama) */
api.post("/ha/converse", async (req, res) => {
  const parsed = converseSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });

  try {
    const result = await homeAssistant.converse(parsed.data.text, parsed.data.conversationId);
    res.json(result);
  } catch (err) {
    logger.error({ err }, "Échec Assist/IA locale");
    res.status(502).json({ error: "assist_failed" });
  }
});

api.get("/docker/containers", async (_req, res) => {
  try {
    res.json(await dockerGateway.listContainers());
  } catch (err) {
    logger.error({ err }, "Échec de listage des conteneurs");
    res.status(502).json({ error: "docker_list_failed" });
  }
});

const actionSchema = z.object({
  action: z.enum(["start", "stop", "restart", "pause", "unpause"]),
});

api.post("/docker/containers/:id/action", async (req, res) => {
  const parsed = actionSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });

  try {
    await dockerGateway.action(req.params.id, parsed.data.action);
    res.json({ ok: true });
  } catch (err) {
    logger.error({ err }, "Échec d'action Docker");
    res.status(502).json({ error: "docker_action_failed" });
  }
});

api.get("/docker/containers/:id/logs", async (req, res) => {
  try {
    res.type("text/plain").send(await dockerGateway.logs(req.params.id, Number(req.query.tail ?? 200)));
  } catch (err) {
    logger.error({ err }, "Échec de récupération des logs");
    res.status(502).json({ error: "docker_logs_failed" });
  }
});
