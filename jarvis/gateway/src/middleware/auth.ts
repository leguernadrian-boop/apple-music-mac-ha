import type { NextFunction, Request, Response } from "express";
import { config } from "../config.js";

/**
 * Protège toute l'API par une clé partagée (Bearer token).
 * Le HUD ne fonctionne qu'après saisie de cette clé (JARVIS_ACCESS_KEY),
 * stockée uniquement côté serveur — jamais commitée, jamais en dur dans le front.
 */
export function requireAccessKey(req: Request, res: Response, next: NextFunction) {
  const header = req.header("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : null;

  if (!token || token !== config.JARVIS_ACCESS_KEY) {
    return res.status(401).json({ error: "unauthorized" });
  }
  next();
}
