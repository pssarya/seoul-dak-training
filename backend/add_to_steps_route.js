// ADD THESE 3 ROUTES to steps.js — BEFORE module.exports = router;

// 1. PATCH highlight only
router.patch('/:id/highlight', auth, async (req, res) => {
  const { hl_x, hl_y, hl_w, hl_h, cursor_x, cursor_y, tooltip_side } = req.body;
  await db.query(
    `UPDATE steps SET hl_x=$1,hl_y=$2,hl_w=$3,hl_h=$4,cursor_x=$5,cursor_y=$6,tooltip_side=COALESCE($7,tooltip_side) WHERE id=$8`,
    [hl_x,hl_y,hl_w,hl_h,cursor_x||(hl_x+hl_w/2),cursor_y||(hl_y+hl_h/2),tooltip_side||null,req.params.id]
  );
  res.json({ message:'Highlight saved', id:req.params.id });
});

// 2. PATCH full step update
router.patch('/:id/update', auth, async (req, res) => {
  const s = req.body;
  await db.query(
    `UPDATE steps SET label=$1,audio_text=$2,tooltip_title=$3,tooltip_body=$4,tooltip_side=$5,img_url=$6,cursor_x=$7,cursor_y=$8,hl_x=$9,hl_y=$10,hl_w=$11,hl_h=$12,is_warning=$13,is_click=$14,duration=$15,badge_text=$16,banner_type=$17,banner_text=$18 WHERE id=$19`,
    [s.label,s.audio_text,s.tooltip_title,s.tooltip_body,s.tooltip_side||'bottom',s.img_url,s.cursor_x||50,s.cursor_y||50,s.hl_x||30,s.hl_y||30,s.hl_w||30,s.hl_h||20,s.is_warning||false,s.is_click||false,s.duration||10000,s.badge_text,s.banner_type||null,s.banner_text||null,req.params.id]
  );
  res.json({ message:'Step updated', id:req.params.id });
});

// 3. POST single new step
router.post('/single/:videoId', auth, async (req, res) => {
  const s = req.body;
  const { rows } = await db.query(
    `INSERT INTO steps(video_id,step_order,label,audio_text,tooltip_title,tooltip_body,tooltip_side,img_url,cursor_x,cursor_y,hl_x,hl_y,hl_w,hl_h,is_warning,is_click,duration,badge_text,banner_type,banner_text) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20) RETURNING id`,
    [req.params.videoId,s.step_order||1,s.label,s.audio_text,s.tooltip_title,s.tooltip_body,s.tooltip_side||'bottom',s.img_url,s.cursor_x||50,s.cursor_y||50,s.hl_x||30,s.hl_y||30,s.hl_w||30,s.hl_h||20,s.is_warning||false,s.is_click||false,s.duration||10000,s.badge_text,s.banner_type||null,s.banner_text||null]
  );
  res.json({ message:'Step created', id:rows[0].id });
});
