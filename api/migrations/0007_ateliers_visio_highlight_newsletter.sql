-- Retours cliente 5 (2026-12-12) : ateliers, cours en visio, description et tarif par cours,
-- encart « À découvrir » sur l'accueil, inscriptions à la newsletter. Migration additive.

ALTER TABLE classes ADD COLUMN kind TEXT NOT NULL DEFAULT 'cours';      -- 'cours' | 'atelier'
ALTER TABLE classes ADD COLUMN visio INTEGER NOT NULL DEFAULT 0;        -- 1 = cours en ligne
ALTER TABLE classes ADD COLUMN meeting_url TEXT;                        -- lien Zoom/Meet, envoyé aux seuls inscrits
ALTER TABLE classes ADD COLUMN description TEXT NOT NULL DEFAULT '';
ALTER TABLE classes ADD COLUMN price_cents INTEGER;                     -- NULL = tarif normal (PRICE_ONLINE_CENTS)

-- Encart « À découvrir » (une seule ligne, id = 1)
CREATE TABLE highlight (
  id            INTEGER PRIMARY KEY CHECK (id = 1),
  enabled       INTEGER NOT NULL DEFAULT 0,
  class_id      INTEGER,                    -- cours/atelier mis en avant (NULL = annonce libre)
  eyebrow       TEXT    NOT NULL DEFAULT '',
  title         TEXT    NOT NULL DEFAULT '',
  text          TEXT    NOT NULL DEFAULT '',
  button_label  TEXT    NOT NULL DEFAULT '',
  link_url      TEXT    NOT NULL DEFAULT '',
  photo_at      TEXT,                       -- version de la photo de fond (NULL = pas de photo)
  photo_type    TEXT,
  photo_data    BLOB,
  updated_at    TEXT
);
INSERT INTO highlight (id) VALUES (1);

CREATE TABLE newsletter_subscribers (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  email       TEXT    NOT NULL UNIQUE,
  token       TEXT    NOT NULL UNIQUE,      -- lien de désinscription
  created_at  TEXT    NOT NULL
);
