const router = require('express').Router();
const db     = require('../db');
const auth   = require('../middleware/auth');
const multer = require('multer');
const path   = require('path');
const fs     = require('fs');

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const d = path.join(__dirname, '../uploads');
    if (!fs.existsSync(d)) fs.mkdirSync(d, { recursive: true });
    cb(null, d);
  },
  filename: (req, file, cb) =>
    cb(null, Date.now() + '_' + file.originalname.replace(/\s/g, '_'))
});
const upload = multer({ storage, limits: { fileSize: 10 * 1024 * 1024 } });

// GET /api/videos — public (only published)
router.get('/', async (req, res) => {
  const { category } = req.query;
  let q = `
    SELECT v.*, c.name AS category_name, c.icon AS category_icon,
           a.name AS created_by_name, COUNT(s.id)::int AS step_count
    FROM videos v
    LEFT JOIN categories c ON c.id = v.category_id
    LEFT JOIN admins a ON a.id = v.created_by
    LEFT JOIN steps s ON s.video_id = v.id
    WHERE v.published = true
  `;
  const params = [];
  if (category) { params.push(category); q += ` AND c.name=$${params.length}`; }
  q += ' GROUP BY v.id,c.name,c.icon,a.name ORDER BY v.created_at DESC';
  const { rows } = await db.query(q, params);
  res.json(rows);
});

// GET /api/videos/admin/all — protected (all videos including unpublished)
router.get('/admin/all', auth, async (req, res) => {
  const { category, published } = req.query;
  let q = `
    SELECT v.*, c.name AS category_name, c.icon AS category_icon,
           a.name AS created_by_name, COUNT(s.id)::int AS step_count
    FROM videos v
    LEFT JOIN categories c ON c.id = v.category_id
    LEFT JOIN admins a ON a.id = v.created_by
    LEFT JOIN steps s ON s.video_id = v.id
    WHERE 1=1
  `;
  const params = [];
  if (category) { params.push(category); q += ` AND c.name=$${params.length}`; }
  if (published !== undefined) { params.push(published === 'true'); q += ` AND v.published=$${params.length}`; }
  q += ' GROUP BY v.id,c.name,c.icon,a.name ORDER BY v.created_at DESC';
  const { rows } = await db.query(q, params);
  res.json(rows);
});

// GET /api/videos/:id — public (single video with steps, must be published)
router.get('/:id', async (req, res) => {
  const { rows: vRows } = await db.query(`
    SELECT v.*, c.name AS category_name, c.icon AS category_icon
    FROM videos v LEFT JOIN categories c ON c.id = v.category_id
    WHERE v.id=$1 AND v.published=true
  `, [req.params.id]);
  if (!vRows.length) return res.status(404).json({ error: 'Not found' });

  const { rows: steps } = await db.query(
    'SELECT * FROM steps WHERE video_id=$1 ORDER BY step_order',
    [req.params.id]
  );
  res.json({ ...vRows[0], steps });
});

// GET /api/videos/admin/:id — protected (single video including unpublished)
router.get('/admin/:id', auth, async (req, res) => {
  const { rows: vRows } = await db.query(`
    SELECT v.*, c.name AS category_name, c.icon AS category_icon,
           a.name AS created_by_name
    FROM videos v
    LEFT JOIN categories c ON c.id = v.category_id
    LEFT JOIN admins a ON a.id = v.created_by
    WHERE v.id=$1
  `, [req.params.id]);
  if (!vRows.length) return res.status(404).json({ error: 'Not found' });

  const { rows: steps } = await db.query(
    'SELECT * FROM steps WHERE video_id=$1 ORDER BY step_order',
    [req.params.id]
  );
  res.json({ ...vRows[0], steps });
});

// POST /api/videos — create video
router.post('/', auth, async (req, res) => {
  const { title, description, category_id, published = true } = req.body;
  if (!title) return res.status(400).json({ error: 'title is required' });

  const { rows } = await db.query(
    'INSERT INTO videos(title,description,category_id,created_by,published) VALUES($1,$2,$3,$4,$5) RETURNING *',
    [title, description, category_id, req.admin.id, published]
  );
  res.status(201).json(rows[0]);
});

// PUT /api/videos/:id — full update
router.put('/:id', auth, async (req, res) => {
  const { title, description, category_id, published } = req.body;
  const { rows } = await db.query(
    'UPDATE videos SET title=$1,description=$2,category_id=$3,published=$4 WHERE id=$5 RETURNING *',
    [title, description, category_id, published, req.params.id]
  );
  if (!rows.length) return res.status(404).json({ error: 'Video not found' });
  res.json(rows[0]);
});

// PATCH /api/videos/:id/publish — toggle publish status
router.patch('/:id/publish', auth, async (req, res) => {
  const { published } = req.body;
  if (typeof published !== 'boolean')
    return res.status(400).json({ error: 'published must be boolean' });

  const { rows } = await db.query(
    'UPDATE videos SET published=$1 WHERE id=$2 RETURNING id,title,published',
    [published, req.params.id]
  );
  if (!rows.length) return res.status(404).json({ error: 'Video not found' });
  res.json(rows[0]);
});

// DELETE /api/videos/:id
router.delete('/:id', auth, async (req, res) => {
  const { rows } = await db.query('SELECT id FROM videos WHERE id=$1', [req.params.id]);
  if (!rows.length) return res.status(404).json({ error: 'Video not found' });

  await db.query('DELETE FROM videos WHERE id=$1', [req.params.id]);
  res.json({ message: 'Video deleted' });
});

// POST /api/videos/upload/screenshot — upload image
router.post('/upload/screenshot', auth, upload.single('screenshot'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No file uploaded' });
  res.json({ url: `/uploads/${req.file.filename}` });
});

module.exports = router;
