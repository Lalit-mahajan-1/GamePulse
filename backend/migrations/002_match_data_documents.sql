CREATE TABLE data_documents (
    id            BIGSERIAL PRIMARY KEY,
    sport_id      INT NOT NULL REFERENCES sports(id) ON DELETE CASCADE,
    source_path   TEXT NOT NULL,
    file_name     TEXT NOT NULL,
    document_type TEXT NOT NULL,
    content_hash  TEXT NOT NULL,
    raw_data      JSONB NOT NULL,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (sport_id, source_path)
);

CREATE TABLE document_chunks (
    id           BIGSERIAL PRIMARY KEY,
    document_id  BIGINT NOT NULL REFERENCES data_documents(id) ON DELETE CASCADE,
    sport_id     INT NOT NULL REFERENCES sports(id) ON DELETE CASCADE,
    entity_type  TEXT NOT NULL CHECK (entity_type IN ('document','commentary','match_event','tactic')),
    chunk_index  INT NOT NULL CHECK (chunk_index >= 0),
    title        TEXT NOT NULL,
    content      TEXT NOT NULL,
    content_hash TEXT NOT NULL,
    embedding    vector(384) NOT NULL,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (document_id, chunk_index)
);

CREATE INDEX idx_data_documents_sport ON data_documents(sport_id);
CREATE INDEX idx_document_chunks_sport ON document_chunks(sport_id);
CREATE INDEX idx_document_chunks_embedding ON document_chunks USING hnsw (embedding vector_cosine_ops);
CREATE INDEX idx_document_chunks_fts ON document_chunks USING gin (to_tsvector('english', content));

CREATE TRIGGER trg_data_documents_updated BEFORE UPDATE ON data_documents
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_document_chunks_updated BEFORE UPDATE ON document_chunks
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();
