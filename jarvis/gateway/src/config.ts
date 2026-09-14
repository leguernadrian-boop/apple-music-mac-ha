import { z } from "zod";
import "dotenv/config";

/**
 * Schéma de configuration de la passerelle J.A.R.V.I.S.
 * Toutes les valeurs sensibles viennent de variables d'environnement (.env),
 * jamais codées en dur, jamais exposées au frontend.
 */
const schema = z.object({
  PORT: z.coerce.number().default(4400),

  // Clé d'accès partagée entre le HUD et la passerelle (Bearer token).
  // Génère une valeur forte : `openssl rand -hex 32`
  JARVIS_ACCESS_KEY: z.string().min(16, "JARVIS_ACCESS_KEY doit faire au moins 16 caractères"),

  // Home Assistant (maison-le-guern.com)
  HA_BASE_URL: z.string().url(),
  HA_TOKEN: z.string().min(10),

  // Portainer (gestion Docker du NAS Synology DS225+)
  PORTAINER_BASE_URL: z.string().url().optional(),
  PORTAINER_API_KEY: z.string().optional(),
  PORTAINER_ENDPOINT_ID: z.coerce.number().default(1),

  // IA locale — Ollama, appelé directement OU via l'agent de conversation natif de HA
  OLLAMA_BASE_URL: z.string().url().optional(),
  OLLAMA_MODEL: z.string().default("qwen3:4b"),

  // CORS : origine(s) autorisée(s) pour le frontend (URL publique du HUD)
  ALLOWED_ORIGIN: z.string().default("*"),

  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace"]).default("info"),
});

const parsed = schema.safeParse(process.env);

if (!parsed.success) {
  console.error("❌ Configuration invalide (.env) :");
  console.error(parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const config = parsed.data;

export const dockerEnabled = Boolean(config.PORTAINER_BASE_URL && config.PORTAINER_API_KEY);
export const aiEnabled = Boolean(config.OLLAMA_BASE_URL);
