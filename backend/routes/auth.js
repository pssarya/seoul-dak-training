const router = require('express').Router();
const db     = require('../db');
const bcrypt = require('bcryptjs');
const jwt    = require('jsonwebtoken');
const auth   = require('../middleware/auth');

// POST /api/auth/setup — first-time admin creation (no auth needed)
router.post('/setup', async (req, res) => {
  const { rows } = await db.query('SELECT COUNT(*) FROM admins');
  if (parseInt(rows[0].count) > 0)
    return res.status(403).json({ error: 'Setup already done' });

  const { name, email, password } = req.body;
  if (!name || !email || !password)
    return res.status(400).json({ error: 'name, email and password required' });

  const hash = await bcrypt.hash(password, 12);
  const r = await db.query(
    'INSERT INTO admins(name,email,password) VALUES($1,$2,$3) RETURNING id,name,email',
    [name, email, hash]
  );
  res.json({ message: 'First admin created', admin: r.rows[0] });
});

// POST /api/auth/login
router.post('/login', async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password)
    return res.status(400).json({ error: 'email and password required' });

  const { rows } = await db.query('SELECT * FROM admins WHERE email=$1', [email]);
  if (!rows.length) return res.status(401).json({ error: 'Invalid credentials' });

  const ok = await bcrypt.compare(password, rows[0].password);
  if (!ok) return res.status(401).json({ error: 'Invalid credentials' });

  const token = jwt.sign(
    { id: rows[0].id, name: rows[0].name, email: rows[0].email },
    process.env.JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRES }
  );
  res.json({ token, admin: { id: rows[0].id, name: rows[0].name, email: rows[0].email } });
});

// POST /api/auth/register — create new admin (protected)
router.post('/register', auth, async (req, res) => {
  const { name, email, password } = req.body;
  if (!name || !email || !password)
    return res.status(400).json({ error: 'name, email and password required' });

  const exists = await db.query('SELECT id FROM admins WHERE email=$1', [email]);
  if (exists.rows.length) return res.status(409).json({ error: 'Email already registered' });

  const hash = await bcrypt.hash(password, 12);
  const { rows } = await db.query(
    'INSERT INTO admins(name,email,password) VALUES($1,$2,$3) RETURNING id,name,email,created_at',
    [name, email, hash]
  );
  res.status(201).json({ admin: rows[0] });
});

// GET /api/auth/me — current logged-in admin profile
router.get('/me', auth, async (req, res) => {
  const { rows } = await db.query(
    'SELECT id,name,email,created_at FROM admins WHERE id=$1',
    [req.admin.id]
  );
  if (!rows.length) return res.status(404).json({ error: 'Admin not found' });
  res.json(rows[0]);
});

// PUT /api/auth/me — update own profile (name / email)
router.put('/me', auth, async (req, res) => {
  const { name, email } = req.body;
  if (!name || !email) return res.status(400).json({ error: 'name and email required' });

  const { rows } = await db.query(
    'UPDATE admins SET name=$1,email=$2 WHERE id=$3 RETURNING id,name,email,created_at',
    [name, email, req.admin.id]
  );
  res.json(rows[0]);
});

// PUT /api/auth/me/password — change own password
router.put('/me/password', auth, async (req, res) => {
  const { current_password, new_password } = req.body;
  if (!current_password || !new_password)
    return res.status(400).json({ error: 'current_password and new_password required' });

  const { rows } = await db.query('SELECT password FROM admins WHERE id=$1', [req.admin.id]);
  const ok = await bcrypt.compare(current_password, rows[0].password);
  if (!ok) return res.status(401).json({ error: 'Current password is incorrect' });

  const hash = await bcrypt.hash(new_password, 12);
  await db.query('UPDATE admins SET password=$1 WHERE id=$2', [hash, req.admin.id]);
  res.json({ message: 'Password updated' });
});

// ─── Staff / Admin Management ───────────────────────────────────────────────

// GET /api/auth/admins — list all admins
router.get('/admins', auth, async (req, res) => {
  const { rows } = await db.query(
    'SELECT id,name,email,created_at FROM admins ORDER BY created_at ASC'
  );
  res.json(rows);
});

// GET /api/auth/admins/:id — get single admin
router.get('/admins/:id', auth, async (req, res) => {
  const { rows } = await db.query(
    'SELECT id,name,email,created_at FROM admins WHERE id=$1',
    [req.params.id]
  );
  if (!rows.length) return res.status(404).json({ error: 'Admin not found' });
  res.json(rows[0]);
});

// PUT /api/auth/admins/:id — update another admin's name/email
router.put('/admins/:id', auth, async (req, res) => {
  const { name, email } = req.body;
  if (!name || !email) return res.status(400).json({ error: 'name and email required' });

  const { rows } = await db.query(
    'UPDATE admins SET name=$1,email=$2 WHERE id=$3 RETURNING id,name,email,created_at',
    [name, email, req.params.id]
  );
  if (!rows.length) return res.status(404).json({ error: 'Admin not found' });
  res.json(rows[0]);
});

// PUT /api/auth/admins/:id/password — reset another admin's password
router.put('/admins/:id/password', auth, async (req, res) => {
  const { new_password } = req.body;
  if (!new_password) return res.status(400).json({ error: 'new_password required' });

  const hash = await bcrypt.hash(new_password, 12);
  const { rows } = await db.query(
    'UPDATE admins SET password=$1 WHERE id=$2 RETURNING id,name,email',
    [hash, req.params.id]
  );
  if (!rows.length) return res.status(404).json({ error: 'Admin not found' });
  res.json({ message: 'Password reset', admin: rows[0] });
});

// DELETE /api/auth/admins/:id — remove admin (cannot delete yourself)
router.delete('/admins/:id', auth, async (req, res) => {
  if (req.params.id === req.admin.id)
    return res.status(400).json({ error: 'Cannot delete your own account' });

  const { rows } = await db.query('SELECT id FROM admins WHERE id=$1', [req.params.id]);
  if (!rows.length) return res.status(404).json({ error: 'Admin not found' });

  await db.query('DELETE FROM admins WHERE id=$1', [req.params.id]);
  res.json({ message: 'Admin deleted' });
});

module.exports = router;
