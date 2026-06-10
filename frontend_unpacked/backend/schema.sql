-- Enable required extensions (safe to run multiple times)
CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS citext;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Enums capture the finite sets used in the UI filters
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'surface_type') THEN
    CREATE TYPE surface_type AS ENUM ('paved', 'gravel', 'dirt', 'mixed');
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'project_type') THEN
    CREATE TYPE project_type AS ENUM ('greenway', 'multi_use_path');
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'project_status') THEN
    CREATE TYPE project_status AS ENUM ('planning', 'under_construction', 'completed');
  END IF;
END$$;

-- Projects aggregate metadata and own multiple segments
CREATE TABLE IF NOT EXISTS projects (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  info TEXT NOT NULL,
  project_type project_type NOT NULL,
  surface surface_type NOT NULL,
  status project_status NOT NULL DEFAULT 'planning',
  construction_years TEXT CHECK (construction_years ~ '^(20[0-9]{2})-(20[0-9]{2})$'),
  last_updated TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Optional helper table to store up to five links per project
CREATE TABLE IF NOT EXISTS project_links (
  id BIGSERIAL PRIMARY KEY,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  label TEXT,
  href TEXT NOT NULL CHECK (href ~* '^https?://'),
  UNIQUE (project_id, href)
);

-- Segments store each LineString tied to a project
CREATE TABLE IF NOT EXISTS segments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  geom geometry(LineString, 4326) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Basic users table for authentication and role checks
CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email CITEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('basic', 'admin')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Trigger to keep project/segment timestamps fresh
CREATE OR REPLACE FUNCTION touch_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION touch_last_updated()
RETURNS TRIGGER AS $$
BEGIN
  NEW.last_updated = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION enforce_project_link_limit()
RETURNS TRIGGER AS $$
DECLARE
  link_count INTEGER;
BEGIN
  SELECT COUNT(*) INTO link_count
  FROM project_links
  WHERE project_id = NEW.project_id;

  IF link_count >= 5 THEN
    RAISE EXCEPTION 'A project can have at most 5 links';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger WHERE tgname = 'segments_touch_updated_at'
  ) THEN
    CREATE TRIGGER segments_touch_updated_at
    BEFORE UPDATE ON segments
    FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger WHERE tgname = 'users_touch_updated_at'
  ) THEN
    CREATE TRIGGER users_touch_updated_at
    BEFORE UPDATE ON users
    FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger WHERE tgname = 'projects_touch_last_updated'
  ) THEN
    CREATE TRIGGER projects_touch_last_updated
    BEFORE UPDATE ON projects
    FOR EACH ROW EXECUTE FUNCTION touch_last_updated();
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger WHERE tgname = 'project_links_limit'
  ) THEN
    CREATE TRIGGER project_links_limit
    BEFORE INSERT ON project_links
    FOR EACH ROW EXECUTE FUNCTION enforce_project_link_limit();
  END IF;
END$$;
