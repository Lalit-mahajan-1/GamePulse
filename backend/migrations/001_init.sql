CREATE EXTENSION IF NOT EXISTS vector;

CREATE OR REPLACE FUNCTION set_updated_at() RETURNS trigger AS $$
BEGIN NEW.updated_at = now(); RETURN NEW; END;
$$ LANGUAGE plpgsql;

CREATE TABLE sports (
    id          SERIAL PRIMARY KEY,
    slug        TEXT NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9-]+$'),
    name        TEXT NOT NULL UNIQUE,
    description TEXT NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE rule_sources (
    id                 SERIAL PRIMARY KEY,
    sport_id           INT  NOT NULL REFERENCES sports(id) ON DELETE CASCADE,
    title              TEXT NOT NULL,
    publisher          TEXT NOT NULL,
    url                TEXT,
    version            TEXT NOT NULL DEFAULT 'unspecified',
    last_verified_date DATE,                       -- NULL = not yet verified by a human
    license_note       TEXT,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (sport_id, title, version)
);

CREATE TABLE rules (
    id          SERIAL PRIMARY KEY,
    sport_id    INT  NOT NULL REFERENCES sports(id) ON DELETE CASCADE,
    source_id   INT  NOT NULL REFERENCES rule_sources(id) ON DELETE RESTRICT,
    code        TEXT NOT NULL,
    title       TEXT NOT NULL,
    category    TEXT NOT NULL,
    summary     TEXT NOT NULL,
    explanation TEXT NOT NULL,
    conditions  TEXT,
    exceptions  TEXT,
    example     TEXT,
    reference   TEXT,                              -- e.g. "Law 11" when confirmed
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (sport_id, code)
);

CREATE TABLE concepts (
    id         SERIAL PRIMARY KEY,
    sport_id   INT  NOT NULL REFERENCES sports(id) ON DELETE CASCADE,
    source_id  INT  REFERENCES rule_sources(id) ON DELETE SET NULL,
    term       TEXT NOT NULL,
    definition TEXT NOT NULL,
    example    TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (sport_id, term)
);

CREATE TABLE positions (
    id                 SERIAL PRIMARY KEY,
    sport_id           INT  NOT NULL REFERENCES sports(id) ON DELETE CASCADE,
    name               TEXT NOT NULL,
    field_location     TEXT NOT NULL,
    responsibilities   TEXT NOT NULL,
    strategic_purpose  TEXT NOT NULL,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (sport_id, name)
);

CREATE TABLE learning_modules (
    id          SERIAL PRIMARY KEY,
    sport_id    INT  NOT NULL REFERENCES sports(id) ON DELETE CASCADE,
    title       TEXT NOT NULL,
    level       TEXT NOT NULL CHECK (level IN ('beginner','intermediate','advanced')),
    order_index INT  NOT NULL CHECK (order_index > 0),
    description TEXT NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (sport_id, order_index)
);

CREATE TABLE learning_topics (
    id          SERIAL PRIMARY KEY,
    module_id   INT  NOT NULL REFERENCES learning_modules(id) ON DELETE CASCADE,
    title       TEXT NOT NULL,
    content     TEXT NOT NULL,
    order_index INT  NOT NULL CHECK (order_index > 0),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (module_id, order_index)
);

CREATE TABLE animations (
    id               SERIAL PRIMARY KEY,
    sport_id         INT  NOT NULL REFERENCES sports(id) ON DELETE CASCADE,
    topic_id         INT  REFERENCES learning_topics(id) ON DELETE SET NULL,
    rule_id          INT  REFERENCES rules(id) ON DELETE SET NULL,
    title            TEXT NOT NULL,
    description      TEXT NOT NULL,
    scenes           JSONB NOT NULL DEFAULT '[]',   -- ordered scene-by-scene instructions
    labels           JSONB NOT NULL DEFAULT '[]',   -- positions / field spots to label
    duration_seconds INT  CHECK (duration_seconds > 0),
    asset_url        TEXT NOT NULL,                 -- placeholder:// until a real asset exists
    status           TEXT NOT NULL DEFAULT 'placeholder' CHECK (status IN ('placeholder','in_progress','ready')),
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (sport_id, title)
);

CREATE TABLE knowledge_chunks (
    id          BIGSERIAL PRIMARY KEY,
    sport_id    INT  NOT NULL REFERENCES sports(id) ON DELETE CASCADE,
    source_id   INT  NOT NULL REFERENCES rule_sources(id) ON DELETE RESTRICT,
    entity_type TEXT NOT NULL CHECK (entity_type IN ('rule','concept','position','topic')),
    entity_id   INT  NOT NULL,
    content     TEXT NOT NULL,
    content_hash TEXT NOT NULL,
    embedding   vector(384) NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (entity_type, entity_id)
);

CREATE INDEX idx_rule_sources_sport  ON rule_sources(sport_id);
CREATE INDEX idx_rules_sport_cat     ON rules(sport_id, category);
CREATE INDEX idx_concepts_sport      ON concepts(sport_id);
CREATE INDEX idx_positions_sport     ON positions(sport_id);
CREATE INDEX idx_modules_sport       ON learning_modules(sport_id);
CREATE INDEX idx_topics_module       ON learning_topics(module_id);
CREATE INDEX idx_animations_sport    ON animations(sport_id);
CREATE INDEX idx_chunks_sport        ON knowledge_chunks(sport_id);
CREATE INDEX idx_chunks_embedding    ON knowledge_chunks USING hnsw (embedding vector_cosine_ops);
CREATE INDEX idx_chunks_fts          ON knowledge_chunks USING gin (to_tsvector('english', content));

DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['sports','rule_sources','rules','concepts','positions',
                           'learning_modules','learning_topics','animations','knowledge_chunks']
  LOOP
    EXECUTE format('CREATE TRIGGER trg_%I_updated BEFORE UPDATE ON %I
                    FOR EACH ROW EXECUTE FUNCTION set_updated_at()', t, t);
  END LOOP;
END $$;
