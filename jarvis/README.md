# 🧠 J.A.R.V.I.S. — Interface de pilotage Maison Le Guern

Interface HUD façon Iron Man pour piloter :
- **Home Assistant** (`maison-le-guern.com`) — lumières, prises, volets, alarme, capteurs, scènes
- **Docker sur le NAS Synology DS225+** — start/stop/restart, CPU/RAM, logs des conteneurs
- **L'IA locale** (Ollama, via l'agent Assist natif de Home Assistant) — commandes vocales et texte en langage naturel, 100% on-premise, zéro cloud

## Architecture

```
┌─────────────────────┐        wss/https        ┌──────────────────────┐
│   HUD (React/Vite)  │ ◄──────────────────────► │  Passerelle (Node)   │
│   Three.js + voix    │      /api  /ws           │  jarvis-gateway      │
└─────────────────────┘                          └──────────┬───────────┘
                                                              │
                        ┌─────────────────────────────────────┼─────────────────────┐
                        ▼                                     ▼                     ▼
              Home Assistant (REST+WS)              Portainer (API Docker)   Assist → Ollama
              maison-le-guern.com                   NAS Synology DS225+      (IA locale, dans HA)
```

Le frontend ne parle **jamais** directement à Home Assistant ni à Portainer : tout passe par la
passerelle, seule dépositaire des jetons d'API. Le HUD n'a besoin que d'une clé d'accès partagée
(`JARVIS_ACCESS_KEY`).

## ⚠️ Ce que je ne peux pas faire à ta place

Cette session tourne dans un environnement cloud isolé, sans accès réseau à ta maison. Je ne peux
donc **ni créer de comptes sur tes propres services, ni me connecter à ton NAS ou ta box, ni
déployer directement sur ton infra** — je n'ai aucune route réseau vers `maison-le-guern.com` ni
vers ton DS225+. Ce que j'ai fait : écrit et poussé sur GitHub l'intégralité du code, prêt à
déployer en une commande. Ce qui reste à faire chez toi (15 minutes) :

1. Générer un jeton HA et un jeton Portainer (étapes ci-dessous — nécessitent tes identifiants).
2. Lancer `docker compose up -d --build` sur le NAS.
3. Pointer ton reverse proxy Synology vers le conteneur.

Aucun compte tiers payant n'est requis : l'IA est locale (Ollama, déjà supporté nativement par
Home Assistant), pas de clé OpenAI/Anthropic/cloud à acheter.

## 🛠 Installation sur le NAS Synology DS225+

### 1. Prérequis
- **Container Manager** installé (Panneau de configuration → Centre de paquets).
- Accès SSH activé (Panneau de configuration → Terminal & SNMP) — ou tout faire depuis
  l'interface graphique de Container Manager si tu préfères éviter le SSH.

### 2. Récupérer le code
```bash
ssh admin@<ip-du-nas>
git clone https://github.com/leguernadrian-boop/apple-music-mac-ha.git
cd apple-music-mac-ha/jarvis
```

### 3. Jeton Home Assistant
Dans Home Assistant (`https://maison-le-guern.com`) :
`Profil` (icône en bas à gauche) → `Sécurité` → `Jetons d'accès longue durée` → `Créer un jeton`.
Copie la valeur immédiatement (elle n'est affichée qu'une fois).

### 4. Portainer (gestion Docker du NAS)
Si Portainer n'est pas déjà installé sur le NAS :
```bash
docker volume create portainer_data
docker run -d -p 9000:9000 --name portainer --restart=always \
  -v /var/run/docker.sock:/var/run/docker.sock \
  -v portainer_data:/data portainer/portainer-ce:latest
```
Ouvre `http://<ip-du-nas>:9000`, crée le compte admin **toi-même** (mot de passe fort, propre à
toi — je ne peux pas le générer à ta place). Puis `Mon compte` → `Jetons d'accès` → `Ajouter un
jeton d'accès API` → copie la valeur.

> 🔒 On passe par l'API de Portainer plutôt que d'exposer le socket Docker brut sur le réseau :
> c'est authentifié par clé API, contrairement à `tcp://0.0.0.0:2375` qui est en clair.

### 5. IA locale (Ollama + Assist)
Recommandé : utiliser l'intégration **Ollama native de Home Assistant** (2025.6+, aucun code à
maintenir de notre côté) :
1. Installe Ollama (conteneur Docker sur le NAS, ou sur une machine avec plus de RAM/GPU si
   possible — un modèle comme `qwen3:4b` tourne correctement en CPU sur 8 Go de RAM).
   ```bash
   docker run -d -v ollama:/root/.ollama -p 11434:11434 --name ollama --restart=always ollama/ollama
   docker exec -it ollama ollama pull qwen3:4b
   ```
2. Dans Home Assistant : `Paramètres` → `Appareils et services` → `Ajouter une intégration` →
   `Ollama`. Renseigne l'URL (`http://<ip>:11434`) et le modèle.
3. `Paramètres` → `Voix` → `Assistants` : crée/édite un assistant Assist et sélectionne l'agent
   de conversation Ollama.

La passerelle J.A.R.V.I.S. appelle simplement `/api/conversation/process` de Home Assistant — elle
n'a donc besoin d'aucune clé Ollama : `HA_TOKEN` suffit. `OLLAMA_BASE_URL` dans `.env` est optionnel,
réservé à un usage direct futur (function calling avancé, etc.).

### 6. Configuration
```bash
cp .env.example .env
nano .env   # renseigne JARVIS_ACCESS_KEY, HA_TOKEN, PORTAINER_BASE_URL, PORTAINER_API_KEY
```

### 7. Déploiement
```bash
docker compose up -d --build
```
Vérifie :
```bash
docker compose logs -f gateway   # doit afficher "Connecté à Home Assistant"
curl http://localhost:8484       # doit renvoyer le HTML du HUD
```

### 8. Exposition publique via le reverse proxy Synology
`Panneau de configuration` → `Portail de connexion` → `Avancé` → `Reverse Proxy` → `Créer` :
- Source : `jarvis.maison-le-guern.com`, HTTPS, port 443
- Destination : `localhost`, HTTP, port `8484`
- Onglet `En-tête personnalisé` → profil **WebSocket** (indispensable pour `/ws`)

Génère/attache un certificat Let's Encrypt pour `jarvis.maison-le-guern.com` dans
`Panneau de configuration` → `Sécurité` → `Certificat`.

Ouvre ensuite `https://jarvis.maison-le-guern.com`, saisis ta `JARVIS_ACCESS_KEY` : le HUD se
connecte à Home Assistant, au NAS et à l'IA locale.

## 🔐 Sécurité — points à ne pas négliger

- **N'expose jamais** le port Docker TCP (2375) sans TLS + auth mutuelle : passe toujours par
  l'API Portainer, comme fait ici.
- La `JARVIS_ACCESS_KEY` protège l'API, mais reste une auth à un seul facteur. Vu que cette
  interface pilote des serrures/alarme, mets-la exclusivement derrière HTTPS (jamais en HTTP sur
  Internet), et envisage d'ajouter un reverse proxy avec 2FA (ex. Authelia) si tu comptes y
  accéder depuis l'extérieur du réseau local.
- Fais tourner la stack sur un réseau Docker dédié (déjà fait dans `docker-compose.yml`) pour
  qu'aucun autre conteneur du NAS ne puisse taper sur la passerelle sans passer par l'API.
- `.env` est dans `.gitignore` — ne le commite jamais.

## 💻 Développement local

```bash
# Terminal 1 — passerelle
cd jarvis/gateway && npm install && npm run dev

# Terminal 2 — HUD
cd jarvis/frontend && npm install && npm run dev
```
Ouvre `http://localhost:5173`.

## 📁 Structure

```
jarvis/
├── gateway/     # Backend Node.js/TypeScript — pont HA + Portainer + Assist/IA
├── frontend/    # HUD React/Vite/Three.js — voix, animations, panneaux de contrôle
├── docker-compose.yml
└── .env.example
```
