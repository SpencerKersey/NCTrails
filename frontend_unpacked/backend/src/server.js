require('dotenv').config();

const express = require('express');
const cors = require('cors');
const { Pool } = require('pg');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');

const app = express();
app.use(cors());
app.use(express.json());

const pool = new Pool({
  connectionString: process.env.DATABASE_URL
});

const PORT = process.env.PORT || 4000;
const JWT_SECRET = process.env.JWT_SECRET || 'insecure-development-secret';
const TOKEN_EXPIRY = '7d';

const PROJECT_TYPE_VALUES = ['greenway', 'multi_use_path'];
const SURFACE_VALUES = ['paved', 'gravel', 'dirt', 'mixed'];
const STATUS_VALUES = ['planning', 'under_construction', 'completed'];

const PROJECT_TYPE_MAP = {
  greenways: 'greenway',
  multiUsePaths: 'multi_use_path'
};

const STATUS_MAP = {
  planning: 'planning',
  underConstruction: 'under_construction',
  completed: 'completed'
};

function parseCSV(value) {
  if (!value) return [];
  if (Array.isArray(value)) {
    return value.flatMap(parseCSV);
  }
  return value
    .split(',')
    .map((token) => token.trim())
    .filter(Boolean);
}

function translateValues(rawValues, translationMap) {
  const next = new Set();
  rawValues.forEach((key) => {
    const mapped = translationMap[key];
    if (mapped) {
      next.add(mapped);
    }
  });
  return Array.from(next);
}

function normalizeLinks(rawLinks) {
  if (!Array.isArray(rawLinks)) return [];
  return rawLinks
    .map((link) => {
      if (!link || typeof link !== 'object') return null;
      const href = `${link.href || ''}`.trim();
      if (!href || !/^https?:\/\//i.test(href)) return null;
      return {
        label: (link.label || '').trim() || null,
        href
      };
    })
    .filter(Boolean)
    .slice(0, 5);
}

function isValidConstructionYears(value) {
  if (value === undefined || value === null || value === '') return true;
  return /^20\d{2}-20\d{2}$/.test(value);
}

function createToken(user) {
  return jwt.sign(
    {
      id: user.id,
      email: user.email,
      role: user.role
    },
    JWT_SECRET,
    { expiresIn: TOKEN_EXPIRY }
  );
}

async function findUserByEmail(email) {
  const { rows } = await pool.query(
    `SELECT id, email, role, password_hash
     FROM users
     WHERE email = $1`,
    [email]
  );
  return rows[0];
}

async function requireAuth(req, res, next) {
  try {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
    const payload = jwt.verify(token, JWT_SECRET);
    const { rows } = await pool.query(
      `SELECT id, email, role
       FROM users
       WHERE id = $1`,
      [payload.id]
    );
    if (!rows.length) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
    req.user = rows[0];
    next();
  } catch (err) {
    console.error('Auth error', err);
    res.status(401).json({ error: 'Unauthorized' });
  }
}

function requireAdmin(req, res, next) {
  if (!req.user || req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Admin access required' });
  }
  next();
}

app.get('/healthz', (_req, res) => {
  res.json({ ok: true, timestamp: new Date().toISOString() });
});

app.post('/auth/signup', async (req, res) => {
  try {
    const email = (req.body?.email || '').trim().toLowerCase();
    const password = req.body?.password || '';

    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required' });
    }
    if (password.length < 8) {
      return res.status(400).json({ error: 'Password must be at least 8 characters' });
    }

    const existing = await findUserByEmail(email);
    if (existing) {
      return res.status(409).json({ error: 'Account already exists' });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const { rows } = await pool.query(
      `INSERT INTO users (email, password_hash, role)
       VALUES ($1, $2, 'basic')
       RETURNING id, email, role, created_at`,
      [email, passwordHash]
    );

    const user = rows[0];
    const token = createToken(user);

    res.status(201).json({ token, user });
  } catch (err) {
    console.error('Signup error', err);
    res.status(500).json({ error: 'Failed to create account' });
  }
});

app.post('/auth/login', async (req, res) => {
  try {
    const email = (req.body?.email || '').trim().toLowerCase();
    const password = req.body?.password || '';

    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required' });
    }

    const user = await findUserByEmail(email);
    if (!user) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    const matches = await bcrypt.compare(password, user.password_hash);
    if (!matches) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    const token = createToken(user);

    res.json({
      token,
      user: {
        id: user.id,
        email: user.email,
        role: user.role
      }
    });
  } catch (err) {
    console.error('Login error', err);
    res.status(500).json({ error: 'Failed to login' });
  }
});

app.get('/auth/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});

app.get('/api/projects', async (_req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT
        id,
        name,
        info,
        project_type,
        surface,
        status,
        construction_years,
        last_updated,
        created_at
      FROM projects
      ORDER BY name ASC`
    );
    res.json({ projects: rows });
  } catch (err) {
    console.error('Error fetching projects', err);
    res.status(500).json({ error: 'Failed to fetch projects' });
  }
});

app.post('/api/projects', requireAuth, requireAdmin, async (req, res) => {
  const payload = req.body || {};
  const name = (payload.name || '').trim();
  const info = (payload.info || '').trim();
  const projectType = payload.projectType;
  const surface = payload.surface;
  const status = payload.status || 'planning';
  const constructionYears = payload.constructionYears ? payload.constructionYears.trim() : null;
  const links = normalizeLinks(payload.links || []);

  if (!name || !info) {
    return res.status(400).json({ error: 'Name and info are required' });
  }
  if (!PROJECT_TYPE_VALUES.includes(projectType)) {
    return res.status(400).json({ error: 'Invalid project type' });
  }
  if (!SURFACE_VALUES.includes(surface)) {
    return res.status(400).json({ error: 'Invalid surface type' });
  }
  if (!STATUS_VALUES.includes(status)) {
    return res.status(400).json({ error: 'Invalid status value' });
  }
  if (!isValidConstructionYears(constructionYears)) {
    return res.status(400).json({ error: 'Construction years must look like 2023-2025' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const projectResult = await client.query(
      `INSERT INTO projects (name, info, project_type, surface, status, construction_years)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, name, info, project_type, surface, status, construction_years, last_updated, created_at`,
      [name, info, projectType, surface, status, constructionYears]
    );

    const project = projectResult.rows[0];

    for (const link of links) {
      await client.query(
        `INSERT INTO project_links (project_id, label, href)
         VALUES ($1, $2, $3)`,
        [project.id, link.label, link.href]
      );
    }

    await client.query('COMMIT');
    res.status(201).json({ project });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Error creating project', err);
    res.status(500).json({ error: 'Failed to create project' });
  } finally {
    client.release();
  }
});

app.get('/api/projects/:projectId', async (req, res) => {
  try {
    const { projectId } = req.params;
    const projectResult = await pool.query(
      `SELECT
        id,
        name,
        info,
        project_type,
        surface,
        status,
        construction_years,
        last_updated,
        created_at
      FROM projects
      WHERE id = $1`,
      [projectId]
    );

    if (!projectResult.rowCount) {
      return res.status(404).json({ error: 'Project not found' });
    }

    const linksResult = await pool.query(
      `SELECT id, label, href
       FROM project_links
       WHERE project_id = $1
       ORDER BY id ASC`,
      [projectId]
    );

    res.json({
      project: projectResult.rows[0],
      links: linksResult.rows
    });
  } catch (err) {
    console.error('Error fetching project', err);
    res.status(500).json({ error: 'Failed to fetch project' });
  }
});

app.post('/api/projects/:projectId/segments', requireAuth, requireAdmin, async (req, res) => {
  try {
    const { projectId } = req.params;
    const coordinates = Array.isArray(req.body?.coordinates) ? req.body.coordinates : [];

    if (coordinates.length < 2) {
      return res.status(400).json({ error: 'A segment needs at least two points' });
    }

    const projectCheck = await pool.query('SELECT id FROM projects WHERE id = $1', [projectId]);
    if (!projectCheck.rowCount) {
      return res.status(404).json({ error: 'Project not found' });
    }

    const geojson = JSON.stringify({
      type: 'LineString',
      coordinates
    });

    const segmentResult = await pool.query(
      `INSERT INTO segments (project_id, geom)
       VALUES ($1, ST_SetSRID(ST_GeomFromGeoJSON($2), 4326))
       RETURNING id, project_id, created_at`,
      [projectId, geojson]
    );

    res.status(201).json({ segment: segmentResult.rows[0] });
  } catch (err) {
    console.error('Error creating segment', err);
    res.status(500).json({ error: 'Failed to create segment' });
  }
});

app.get('/tiles/projects/:z/:x/:y.pbf', async (req, res) => {
  const { z, x, y } = req.params;

  const typeFilters = translateValues(parseCSV(req.query.types), PROJECT_TYPE_MAP);
  const statusFilters = translateValues(parseCSV(req.query.statuses), STATUS_MAP);

  const params = [z, x, y];
  const whereClauses = ['s.geom && bounds.geom'];
  let paramIndex = params.length + 1;

  if (typeFilters.length) {
    whereClauses.push(`p.project_type = ANY($${paramIndex}::project_type[])`);
    params.push(typeFilters);
    paramIndex += 1;
  }

  if (statusFilters.length) {
    whereClauses.push(`p.status = ANY($${paramIndex}::project_status[])`);
    params.push(statusFilters);
    paramIndex += 1;
  }

  const sql = `
    WITH bounds AS (
      SELECT ST_TileEnvelope($1, $2, $3) AS geom
    ),
    tile AS (
      SELECT
        s.id,
        s.project_id,
        p.name,
        p.project_type,
        p.surface,
        p.status,
        p.construction_years,
        p.last_updated,
        ST_AsMVTGeom(
          s.geom,
          bounds.geom,
          4096,
          32,
          true
        ) AS geom
      FROM segments s
      JOIN projects p ON p.id = s.project_id
      CROSS JOIN bounds
      WHERE ${whereClauses.join(' AND ')}
    )
    SELECT COALESCE(ST_AsMVT(tile, 'project_segments', 4096, 'geom'), ''::bytea) AS mvt
    FROM tile;
  `;

  try {
    const { rows } = await pool.query(sql, params);
    const tile = rows[0]?.mvt;
    if (!tile || !tile.length) {
      res.status(204).send();
      return;
    }

    res.setHeader('Content-Type', 'application/vnd.mapbox-vector-tile');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.send(tile);
  } catch (err) {
    console.error('Error generating vector tile', err);
    res.status(500).json({ error: 'Failed to generate tile' });
  }
});

process.on('SIGINT', () => {
  pool.end().finally(() => process.exit(0));
});

app.listen(PORT, () => {
  console.log(`VersaTiles backend listening on port ${PORT}`);
});
