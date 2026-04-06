const router = require('express').Router();
const db     = require('../db');
const auth   = require('../middleware/auth');

// GET /api/categories — public (used by player)
router.get('/', async (req, res) => {
  const { rows } = await db.query(`
    SELECT c.*, COUNT(v.id)::int AS video_count
    FROM categories c
    LEFT JOIN videos v ON v.category_id = c.id AND v.published = true
    GROUP BY c.id
    ORDER BY c.sort_order
  `);
  res.json(rows);
});

// POST /api/categories — admin only
router.post('/', auth, async (req, res) => {
  const { name, icon = '📁', sort_order } = req.body;
  if (!name) return res.status(400).json({ error: 'name is required' });

  // Auto sort_order = max + 1 if not provided
  let order = sort_order;
  if (order === undefined || order === null) {
    const { rows } = await db.query('SELECT COALESCE(MAX(sort_order),0)+1 AS next FROM categories');
    order = rows[0].next;
  }

  const { rows } = await db.query(
    'INSERT INTO categories(name,icon,sort_order) VALUES($1,$2,$3) RETURNING *',
    [name, icon, order]
  );
  res.status(201).json(rows[0]);
});

// PUT /api/categories/:id — admin only (edit name/icon/sort)
router.put('/:id', auth, async (req, res) => {
  const { name, icon, sort_order } = req.body;
  const { rows } = await db.query(
    'UPDATE categories SET name=$1, icon=$2, sort_order=$3 WHERE id=$4 RETURNING *',
    [name, icon, sort_order, req.params.id]
  );
  if (!rows.length) return res.status(404).json({ error: 'Category not found' });
  res.json(rows[0]);
});

// PATCH /api/categories/reorder — admin only (drag & drop reorder)
router.patch('/reorder', auth, async (req, res) => {
  const { order } = req.body; // [{ id, sort_order }, ...]
  if (!Array.isArray(order)) return res.status(400).json({ error: 'order must be an array' });

  const client = await db.connect();
  try {
    await client.query('BEGIN');
    for (const item of order) {
      await client.query('UPDATE categories SET sort_order=$1 WHERE id=$2', [item.sort_order, item.id]);
    }
    await client.query('COMMIT');
    res.json({ message: 'Reordered', count: order.length });
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
});

// DELETE /api/categories/:id — admin only
router.delete('/:id', auth, async (req, res) => {
  const { rows } = await db.query('SELECT id FROM categories WHERE id=$1', [req.params.id]);
  if (!rows.length) return res.status(404).json({ error: 'Category not found' });

  // Unlink videos before deleting (videos have ON DELETE SET NULL already)
  await db.query('DELETE FROM categories WHERE id=$1', [req.params.id]);
  res.json({ message: 'Category deleted' });
});

module.exports = router;
