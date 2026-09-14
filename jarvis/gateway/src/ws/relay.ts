import type { Server as HttpServer } from "node:http";
import { WebSocketServer, WebSocket } from "ws";
import { URL } from "node:url";
import { config } from "../config.js";
import { homeAssistant } from "../services/homeAssistant.js";
import { dockerGateway } from "../services/docker.js";
import { dockerEnabled } from "../config.js";
import { logger } from "../logger.js";

/**
 * Relais WebSocket vers le HUD : pousse en temps réel les changements
 * d'état Home Assistant, et un snapshot Docker toutes les 5s.
 * Une seule connexion HA côté serveur est partagée entre tous les clients HUD.
 */
export function attachRelay(server: HttpServer) {
  const wss = new WebSocketServer({ noServer: true });

  server.on("upgrade", (req, socket, head) => {
    const url = new URL(req.url ?? "", "http://localhost");
    if (url.pathname !== "/ws") return socket.destroy();

    const token = url.searchParams.get("token");
    if (token !== config.JARVIS_ACCESS_KEY) {
      socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
      return socket.destroy();
    }

    wss.handleUpgrade(req, socket, head, (ws) => wss.emit("connection", ws, req));
  });

  wss.on("connection", (ws: WebSocket) => {
    logger.info("🔌 HUD connecté au relais WebSocket");

    // Snapshot initial
    ws.send(JSON.stringify({ type: "entities", data: homeAssistant.getEntities() }));

    const unsubscribe = homeAssistant.onUpdate((entities) => {
      if (ws.readyState === ws.OPEN) {
        ws.send(JSON.stringify({ type: "entities", data: entities }));
      }
    });

    let dockerInterval: NodeJS.Timeout | undefined;
    if (dockerEnabled) {
      dockerInterval = setInterval(async () => {
        try {
          const containers = await dockerGateway.listContainers();
          if (ws.readyState === ws.OPEN) {
            ws.send(JSON.stringify({ type: "docker", data: containers }));
          }
        } catch (err) {
          logger.warn({ err }, "Échec de rafraîchissement Docker sur le relais");
        }
      }, 5000);
    }

    ws.on("close", () => {
      unsubscribe();
      if (dockerInterval) clearInterval(dockerInterval);
      logger.info("🔌 HUD déconnecté du relais WebSocket");
    });
  });

  return wss;
}
