CREATE TABLE IF NOT EXISTS job_versions (
  id TEXT PRIMARY KEY,
  job_id TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  created TEXT NOT NULL,
  UNIQUE(job_id, version)
);
INSERT OR IGNORE INTO job_versions (id, job_id, version, title, description, created)
  SELECT id || ':v' || revision, id, revision, title, description, created FROM jobs;

CREATE TABLE IF NOT EXISTS resume_analyses (
  id TEXT PRIMARY KEY,
  source_id TEXT NOT NULL REFERENCES profile_sources(id) ON DELETE CASCADE,
  source_version_id TEXT NOT NULL REFERENCES source_versions(id) ON DELETE CASCADE,
  job_id TEXT REFERENCES jobs(id) ON DELETE SET NULL,
  job_revision INTEGER NOT NULL,
  job_title TEXT NOT NULL,
  job_description_snapshot TEXT NOT NULL,
  provider TEXT NOT NULL CHECK (provider IN ('codex', 'claude', 'antigravity')),
  status TEXT NOT NULL CHECK (status IN ('preparing', 'extracting', 'analyzing', 'verifying', 'roadmap', 'saving', 'completed', 'failed', 'cancelled')),
  error TEXT,
  match_score REAL,
  summary TEXT,
  result TEXT,
  roadmap_progress TEXT NOT NULL DEFAULT '{}',
  created TEXT NOT NULL,
  updated TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS resume_analyses_source ON resume_analyses(source_id, created DESC);
CREATE INDEX IF NOT EXISTS resume_analyses_job ON resume_analyses(job_id, job_revision);
