const router = require('express').Router();
const db     = require('../db');
const auth   = require('../middleware/auth');

// GET /api/steps/:videoId — get all steps for a video
router.get('/:videoId', async (req, res) => {
  const { rows } = await db.query(
    'SELECT * FROM steps WHERE video_id=$1 ORDER BY step_order',
    [req.params.videoId]
  );
  res.json(rows);
});

// POST /api/steps/bulk/:videoId — replace all steps for a video
router.post('/bulk/:videoId', auth, async (req, res) => {
  const { videoId } = req.params;
  const { steps } = req.body;

  if (!Array.isArray(steps))
    return res.status(400).json({ error: 'steps must be an array' });

  // Check video exists
  const { rows: vRows } = await db.query('SELECT id FROM videos WHERE id=$1', [videoId]);
  if (!vRows.length) return res.status(404).json({ error: 'Video not found' });

  const client = await db.connect();
  try {
    await client.query('BEGIN');
    await client.query('DELETE FROM steps WHERE video_id=$1', [videoId]);

    for (let i = 0; i < steps.length; i++) {
      const s = steps[i];
      await client.query(`
        INSERT INTO steps(
          video_id, step_order, label, audio_text, audio_text_hi,
          tooltip_title, tooltip_body, tooltip_side,
          img_url, cursor_x, cursor_y,
          hl_x, hl_y, hl_w, hl_h,
          is_warning, is_click, duration,
          badge_text, banner_type, banner_text
        ) VALUES(
          $1,$2,$3,$4,$5,
          $6,$7,$8,
          $9,$10,$11,
          $12,$13,$14,$15,
          $16,$17,$18,
          $19,$20,$21
        )`,
        [
          videoId, i + 1, s.label, s.audio_text, s.audio_text_hi || null,
          s.tooltip_title, s.tooltip_body, s.tooltip_side || 'bottom',
          s.img_url, s.cursor_x ?? 50, s.cursor_y ?? 50,
          s.hl_x ?? 30, s.hl_y ?? 30, s.hl_w ?? 30, s.hl_h ?? 20,
          s.is_warning ?? false, s.is_click ?? false, s.duration ?? 10000,
          s.badge_text, s.banner_type, s.banner_text
        ]
      );
    }

    await client.query('COMMIT');
    res.json({ message: 'Steps saved', count: steps.length });
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
});

// DELETE /api/steps/:videoId — delete all steps for a video
router.delete('/:videoId', auth, async (req, res) => {
  await db.query('DELETE FROM steps WHERE video_id=$1', [req.params.videoId]);
  res.json({ message: 'Steps deleted' });
});

// PATCH /api/steps/reorder/:videoId — reorder steps
router.patch('/reorder/:videoId', auth, async (req, res) => {
  const { order } = req.body; // [{ id, step_order }, ...]
  if (!Array.isArray(order))
    return res.status(400).json({ error: 'order must be an array' });

  const client = await db.connect();
  try {
    await client.query('BEGIN');
    for (const item of order) {
      await client.query(
        'UPDATE steps SET step_order=$1 WHERE id=$2 AND video_id=$3',
        [item.step_order, item.id, req.params.videoId]
      );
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


router.patch('/:id/highlight', auth, async (req, res) => {
  const {hl_x,hl_y,hl_w,hl_h,cursor_x,cursor_y,tooltip_side}=req.body;
  await db.query('UPDATE steps SET hl_x=$1,hl_y=$2,hl_w=$3,hl_h=$4,cursor_x=$5,cursor_y=$6,tooltip_side=COALESCE($7,tooltip_side) WHERE id=$8',[hl_x,hl_y,hl_w,hl_h,cursor_x||(hl_x+hl_w/2),cursor_y||(hl_y+hl_h/2),tooltip_side||null,req.params.id]);
  res.json({message:'Highlight saved',id:req.params.id});
});

router.patch('/:id/update', auth, async (req, res) => {
  const s=req.body;
  await db.query('UPDATE steps SET label=$1,audio_text=$2,tooltip_title=$3,tooltip_body=$4,tooltip_side=$5,img_url=$6,cursor_x=$7,cursor_y=$8,hl_x=$9,hl_y=$10,hl_w=$11,hl_h=$12,is_warning=$13,is_click=$14,duration=$15,badge_text=$16,banner_type=$17,banner_text=$18 WHERE id=$19',[s.label,s.audio_text,s.tooltip_title,s.tooltip_body,s.tooltip_side||'bottom',s.img_url,s.cursor_x||50,s.cursor_y||50,s.hl_x||30,s.hl_y||30,s.hl_w||30,s.hl_h||20,s.is_warning||false,s.is_click||false,s.duration||10000,s.badge_text,s.banner_type||null,s.banner_text||null,req.params.id]);
  res.json({message:'Step updated',id:req.params.id});
});

router.post('/single/:videoId', auth, async (req, res) => {
  const s=req.body;
  const {rows}=await db.query('INSERT INTO steps(video_id,step_order,label,audio_text,tooltip_title,tooltip_body,tooltip_side,img_url,cursor_x,cursor_y,hl_x,hl_y,hl_w,hl_h,is_warning,is_click,duration,badge_text,banner_type,banner_text) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20) RETURNING id',[req.params.videoId,s.step_order||1,s.label,s.audio_text,s.tooltip_title,s.tooltip_body,s.tooltip_side||'bottom',s.img_url,s.cursor_x||50,s.cursor_y||50,s.hl_x||30,s.hl_y||30,s.hl_w||30,s.hl_h||20,s.is_warning||false,s.is_click||false,s.duration||10000,s.badge_text,s.banner_type||null,s.banner_text||null]);
  res.json({message:'Step created',id:rows[0].id});
});


router.get('/:id', auth, async (req, res) => {
  const {rows} = await db.query('SELECT * FROM steps WHERE id=$1', [req.params.id]);
  if(!rows.length) return res.status(404).json({error:'Step not found'});
  res.json(rows[0]);
});

module.exports = router;
