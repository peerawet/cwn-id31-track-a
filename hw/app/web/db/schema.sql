-- BloodCount schema (DESIGN §2). Idempotent: safe to run on every start.

CREATE TABLE IF NOT EXISTS users (
  id            SERIAL PRIMARY KEY,
  username      TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,                       -- scrypt$N$salt$hash, never plaintext
  role          TEXT NOT NULL CHECK (role IN ('staff','reviewer','admin')),
  unit          TEXT                                 -- NULL = all units (reviewer) / none (admin)
);

CREATE TABLE IF NOT EXISTS batches (
  id         SERIAL PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id),
  unit       TEXT NOT NULL,
  urgent     BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS items (
  id              SERIAL PRIMARY KEY,
  batch_id        INTEGER NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
  resubmit_of     INTEGER REFERENCES items(id) ON DELETE SET NULL,
  filename        TEXT NOT NULL,
  file_path       TEXT,
  state           TEXT NOT NULL DEFAULT 'QUEUED' CHECK (state IN ('QUEUED','PROCESSING','DONE','ERROR')),
  original_status TEXT CHECK (original_status IN ('OK','WARN','ALERT','INVALID')),
  final_status    TEXT CHECK (final_status IN ('OK','WARN','ALERT','INVALID')),
  seq             INTEGER,
  attempts        INTEGER NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 3),
  raw             JSONB,
  answer          JSONB,                             -- {rbc, wbc, plt}
  lease_until     TIMESTAMPTZ,
  upstream        TEXT,                              -- last X-Upstream
  request_id      TEXT                               -- last X-Request-Id
);
CREATE INDEX IF NOT EXISTS items_batch_idx ON items(batch_id);
CREATE INDEX IF NOT EXISTS items_state_idx ON items(state, batch_id, id);
CREATE INDEX IF NOT EXISTS items_resubmit_idx ON items(resubmit_of) WHERE resubmit_of IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS items_seq_uq ON items(seq) WHERE seq IS NOT NULL;

CREATE TABLE IF NOT EXISTS attempts (
  id          SERIAL PRIMARY KEY,
  item_id     INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  attempt_no  INTEGER NOT NULL,
  http_status INTEGER,
  request_id  TEXT,
  upstream    TEXT,
  sent_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS attempts_item_idx ON attempts(item_id);

CREATE TABLE IF NOT EXISTS overrides (
  id          SERIAL PRIMARY KEY,
  item_id     INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  user_id     INTEGER NOT NULL REFERENCES users(id),
  from_status TEXT NOT NULL,
  to_status   TEXT NOT NULL,
  reason      TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS overrides_item_idx ON overrides(item_id);

-- single row, used as the pick lock (FOR UPDATE)
CREATE TABLE IF NOT EXISTS dispatcher_state (
  id            INTEGER PRIMARY KEY CHECK (id = 1),
  paused        BOOLEAN NOT NULL DEFAULT FALSE,
  next_seq      INTEGER NOT NULL DEFAULT 1,
  urgent_streak INTEGER NOT NULL DEFAULT 0
);
INSERT INTO dispatcher_state (id) VALUES (1) ON CONFLICT (id) DO NOTHING;
