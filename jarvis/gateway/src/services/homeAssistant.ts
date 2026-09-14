import {
  createConnection,
  createLongLivedTokenAuth,
  subscribeEntities,
  type Connection,
  type HassEntities,
} from "home-assistant-js-websocket";
import WebSocket from "ws";
import { config } from "../config.js";
import { logger } from "../logger.js";

// home-assistant-js-websocket cible le navigateur : on lui fournit un WebSocket Node.
// @ts-expect-error - polyfill global pour l'environnement Node
globalThis.WebSocket = WebSocket;

type Listener = (entities: HassEntities) => void;

/**
 * Enveloppe la connexion à Home Assistant (maison-le-guern.com) :
 *  - État temps réel de toutes les entités via WebSocket (poussé au HUD)
 *  - Appel de services (lumières, prises, alarme, scènes, media_player…)
 *  - Passerelle vers l'agent de conversation (Assist), lui-même relié à
 *    l'IA locale (Ollama) côté Home Assistant — aucune clé cloud requise.
 */
class HomeAssistantClient {
  private connection: Connection | null = null;
  private latestEntities: HassEntities = {};
  private listeners = new Set<Listener>();

  async connect(): Promise<void> {
    const auth = createLongLivedTokenAuth(config.HA_BASE_URL, config.HA_TOKEN);
    this.connection = await createConnection({ auth });

    this.connection.addEventListener("ready", () => logger.info("✅ Connecté à Home Assistant (WebSocket)"));
    this.connection.addEventListener("disconnected", () => logger.warn("⚠️  Déconnecté de Home Assistant, reconnexion automatique…"));
    this.connection.addEventListener("reconnect-error", (_conn, err) => logger.error({ err }, "Échec de reconnexion à Home Assistant"));

    subscribeEntities(this.connection, (entities) => {
      this.latestEntities = entities;
      for (const listener of this.listeners) listener(entities);
    });
  }

  onUpdate(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  getEntities(): HassEntities {
    return this.latestEntities;
  }

  private assertConnected(): Connection {
    if (!this.connection) throw new Error("Non connecté à Home Assistant");
    return this.connection;
  }

  /** Appelle un service HA, ex: callService("light", "turn_on", { entity_id: "light.salon" }) */
  async callService(domain: string, service: string, serviceData: Record<string, unknown> = {}): Promise<void> {
    const conn = this.assertConnected();
    await conn.sendMessagePromise({
      type: "call_service",
      domain,
      service,
      service_data: serviceData,
    });
  }

  /**
   * Envoie une commande en langage naturel à l'agent Assist de Home Assistant.
   * Si l'intégration Ollama (IA locale) est configurée côté HA, c'est elle
   * qui traite la requête — zéro dépendance cloud.
   */
  async converse(text: string, conversationId?: string): Promise<{ speech: string; conversationId: string }> {
    const res = await fetch(`${config.HA_BASE_URL}/api/conversation/process`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.HA_TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ text, conversation_id: conversationId ?? null, language: "fr" }),
    });

    if (!res.ok) {
      throw new Error(`Assist HTTP ${res.status}: ${await res.text()}`);
    }

    const data = (await res.json()) as {
      response: { speech?: { plain?: { speech?: string } } };
      conversation_id: string;
    };

    return {
      speech: data.response?.speech?.plain?.speech ?? "Commande exécutée.",
      conversationId: data.conversation_id,
    };
  }

  /** Historique récent d'une entité (pour les graphes du HUD) */
  async history(entityId: string, hours = 24): Promise<unknown> {
    const start = new Date(Date.now() - hours * 3600_000).toISOString();
    const url = `${config.HA_BASE_URL}/api/history/period/${start}?filter_entity_id=${entityId}&minimal_response`;
    const res = await fetch(url, { headers: { Authorization: `Bearer ${config.HA_TOKEN}` } });
    if (!res.ok) throw new Error(`Historique HTTP ${res.status}`);
    return res.json();
  }
}

export const homeAssistant = new HomeAssistantClient();
