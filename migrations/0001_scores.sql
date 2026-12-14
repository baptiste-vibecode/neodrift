-- Classement en ligne de NeoDrift (Cloudflare D1, SQLite).
-- Appliquer en local :  npm run db:local
-- Appliquer en ligne :  npm run db:remote

-- Pilotes : un identifiant anonyme par navigateur (UUID créé par le jeu) et un pseudo unique.
CREATE TABLE IF NOT EXISTS players (
  player_id  TEXT PRIMARY KEY,
  pseudo     TEXT NOT NULL,
  pseudo_key TEXT NOT NULL UNIQUE, -- forme simplifiée du pseudo : « Neo Drift » et « neodrift » sont le même
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

-- Temps : un seul (le meilleur) par pilote et par course.
CREATE TABLE IF NOT EXISTS scores (
  track      TEXT NOT NULL,
  player_id  TEXT NOT NULL REFERENCES players(player_id) ON DELETE CASCADE,
  time_ms    INTEGER NOT NULL,
  splits     TEXT NOT NULL, -- temps de passage (JSON), gardés pour vérification
  car        TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (track, player_id)
);
CREATE INDEX IF NOT EXISTS idx_scores_rank ON scores (track, time_ms, created_at);

-- Limite d'envoi : une empreinte (hachée) de l'adresse IP et l'heure du dernier envoi.
CREATE TABLE IF NOT EXISTS rate_limits (
  ip_hash TEXT PRIMARY KEY,
  last_at INTEGER NOT NULL
);
