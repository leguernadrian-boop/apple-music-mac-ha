import express from "express";
import cors from "cors";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";
import { pinoHttp } from "pino-http";
import { createServer } from "node:http";

import { config, dockerEnabled, aiEnabled } from "./config.js";
import { logger } from "./logger.js";
import { requireAccessKey } from "./middleware/auth.js";
import { api } from "./routes/api.js";
import { attachRelay } from "./ws/relay.js";
import { homeAssistant } from "./services/homeAssistant.js";

async function main() {
  await homeAssistant.connect();

  const app = express();
  app.set("trust proxy", 1);

  app.use(helmet());
  app.use(cors({ origin: config.ALLOWED_ORIGIN }));
  app.use(express.json({ limit: "1mb" }));
  app.use(pinoHttp({ logger }));
  app.use(
    rateLimit({
      windowMs: 60_000,
      limit: 300, // large mais borné : évite un abus depuis une commande vocale en boucle
      standardHeaders: true,
      legacyHeaders: false,
    })
  );

  // Healthcheck public (pour Docker/Portainer), tout le reste est protégé.
  app.get("/health", (_req, res) => res.json({ status: "online" }));

  app.use("/api", requireAccessKey, api);

  const server = createServer(app);
  attachRelay(server);

  server.listen(config.PORT, () => {
    logger.info(`🧠 Passerelle J.A.R.V.I.S. en ligne sur le port ${config.PORT}`);
    logger.info(`   Home Assistant : ${config.HA_BASE_URL}`);
    logger.info(`   Docker/NAS     : ${dockerEnabled ? "activé (Portainer)" : "désactivé"}`);
    logger.info(`   IA locale      : ${aiEnabled ? `activée (${config.OLLAMA_MODEL})` : "via Assist HA uniquement"}`);
  });
}

main().catch((err) => {
  logger.error({ err }, "❌ Échec du démarrage de la passerelle J.A.R.V.I.S.");
  process.exit(1);
});
