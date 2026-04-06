const router = require('express').Router();
const db     = require('../db');
const auth   = require('../middleware/auth');

// GET /api/dashboard — admin dashboard stats
router.get('/', auth, async (req, res) => {
  const [
    totals,
    categoryBreakdown,
    recentVideos,
    recentAdmins,
    publishStats
  ] = await Promise.all([
    // Overall counts
    db.query(`
      SELECT
        (SELECT COUNT(*) FROM videos)::int            AS total_videos,
        (SELECT COUNT(*) FROM videos WHERE published=true)::int  AS published_videos,
        (SELECT COUNT(*) FROM videos WHERE published=false)::int AS draft_videos,
        (SELECT COUNT(*) FROM categories)::int        AS total_categories,
        (SELECT COUNT(*) FROM admins)::int            AS total_admins,
        (SELECT COUNT(*) FROM steps)::int             AS total_steps
    `),

    // Videos per category
    db.query(`
      SELECT c.id, c.name, c.icon,
             COUNT(v.id)::int AS total_videos,
             COUNT(v.id) FILTER (WHERE v.published=true)::int AS published_videos
      FROM categories c
      LEFT JOIN videos v ON v.category_id = c.id
      GROUP BY c.id
      ORDER BY c.sort_order
    `),

    // 5 most recently created videos
    db.query(`
      SELECT v.id, v.title, v.published, v.created_at,
             c.name AS category_name, c.icon AS category_icon,
             a.name AS created_by_name
      FROM videos v
      LEFT JOIN categories c ON c.id = v.category_id
      LEFT JOIN admins a ON a.id = v.created_by
      ORDER BY v.created_at DESC
      LIMIT 5
    `),

    // Recently joined admins
    db.query(`
      SELECT id, name, email, created_at
      FROM admins
      ORDER BY created_at DESC
      LIMIT 5
    `),

    // Published vs draft breakdown
    db.query(`
      SELECT published, COUNT(*)::int AS count
      FROM videos
      GROUP BY published
    `)
  ]);

  res.json({
    totals:             totals.rows[0],
    category_breakdown: categoryBreakdown.rows,
    recent_videos:      recentVideos.rows,
    recent_admins:      recentAdmins.rows,
    publish_stats:      publishStats.rows
  });
});

module.exports = router;
