const router = require('express').Router();
const auth   = require('../middleware/auth');

// ── Generate single step from screenshot ─────────────────
router.post('/generate-step', auth, async(req,res)=>{
  const {screenshot_base64,step_description,step_number,total_steps}=req.body;
  if(!screenshot_base64||!step_description) return res.status(400).json({error:'screenshot_base64 and step_description required'});
  const response=await fetch('https://api.anthropic.com/v1/messages',{
    method:'POST',
    headers:{'Content-Type':'application/json','x-api-key':process.env.CLAUDE_API_KEY,'anthropic-version':'2023-06-01'},
    body:JSON.stringify({
      model:'claude-sonnet-4-20250514',max_tokens:1000,
      messages:[{role:'user',content:[
        {type:'image',source:{type:'base64',media_type:'image/png',data:screenshot_base64}},
        {type:'text',text:`You are building a training video step for Seoul Dak restaurant staff.\nStep ${step_number} of ${total_steps}: "${step_description}"\nAnalyse the screenshot and return ONLY a JSON object (no markdown):\n{"label":"short action label","tooltip_title":"short heading max 5 words","tooltip_body":"1-2 sentence description","audio_text":"full narration sentence","badge_text":"Step ${step_number}","hl_x":30,"hl_y":30,"hl_w":30,"hl_h":20,"tooltip_side":"bottom","is_warning":false,"is_click":true}`}
      ]}]
    })
  });
  const data=await response.json();
  const text=data.content?.[0]?.text||'{}';
  try { res.json(JSON.parse(text.replace(/```json|```/g,'').trim())); }
  catch { res.status(500).json({error:'AI parse failed',raw:text}); }
});

// ── Generate FULL video from description ─────────────────
router.post('/generate-video', auth, async(req,res)=>{
  const {title, description, num_steps, category_name} = req.body;
  if(!title) return res.status(400).json({error:'title required'});
  const steps = parseInt(num_steps) || 6;

  const response = await fetch('https://api.anthropic.com/v1/messages',{
    method:'POST',
    headers:{'Content-Type':'application/json','x-api-key':process.env.CLAUDE_API_KEY,'anthropic-version':'2023-06-01'},
    body: JSON.stringify({
      model:'claude-sonnet-4-20250514', max_tokens:4000,
      messages:[{role:'user', content:`You are creating a step-by-step training guide for Seoul Dak restaurant staff.

Title: "${title}"
Description: "${description || title}"
Category: "${category_name || 'General'}"
Number of steps: ${steps}

Generate exactly ${steps} training steps as a JSON array. Each step:
- label: short action label (max 6 words)
- tooltip_title: heading max 5 words
- tooltip_body: clear 1-2 sentence instruction for staff
- audio_text: full natural narration sentence (will be spoken aloud)
- badge_text: "Step N"
- tooltip_side: "bottom"
- is_warning: false (true only for critical/dangerous steps)
- is_click: true
- cursor_x: 50, cursor_y: 50
- hl_x: 20, hl_y: 20, hl_w: 60, hl_h: 40
- duration: 9000
- banner_type: "" (use "warning", "info", or "success" for key steps)
- banner_text: "" (short message if banner_type is set)
- img_url: ""

Make the steps realistic, practical, and specific to a Korean food restaurant (Seoul Dak) in the UAE/KSA region. Staff may be from India, Philippines, or Arab countries.

Return ONLY a valid JSON array. No markdown fences, no explanation.`}]
    })
  });

  const data = await response.json();
  const text = data.content?.[0]?.text || '[]';
  try {
    const parsed = JSON.parse(text.replace(/```json|```/g,'').trim());
    res.json({ steps: parsed, count: parsed.length });
  } catch(e) {
    res.status(500).json({ error:'AI generation failed', raw: text.substring(0,500) });
  }
});

// ── Improve existing step with AI ─────────────────────────
router.post('/improve-step', auth, async(req,res)=>{
  const {step, context} = req.body;
  const response = await fetch('https://api.anthropic.com/v1/messages',{
    method:'POST',
    headers:{'Content-Type':'application/json','x-api-key':process.env.CLAUDE_API_KEY,'anthropic-version':'2023-06-01'},
    body: JSON.stringify({
      model:'claude-sonnet-4-20250514', max_tokens:800,
      messages:[{role:'user', content:`Improve this training step for Seoul Dak restaurant staff.
Context: ${context || 'Restaurant training'}
Current step: ${JSON.stringify(step)}

Return improved step as JSON with same fields. Make tooltip_body clearer and audio_text more natural and engaging.
Return ONLY JSON, no markdown.`}]
    })
  });
  const data = await response.json();
  const text = data.content?.[0]?.text || '{}';
  try { res.json(JSON.parse(text.replace(/```json|```/g,'').trim())); }
  catch { res.status(500).json({error:'Failed', raw:text}); }
});


router.post('/chat', async(req, res) => {
  const { messages, system } = req.body;
  if(!messages||!messages.length) return res.status(400).json({error:'messages required'});
  const response = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {'Content-Type':'application/json','x-api-key':process.env.CLAUDE_API_KEY,'anthropic-version':'2023-06-01'},
    body: JSON.stringify({model:'claude-sonnet-4-20250514',max_tokens:500,system:system||'You are a helpful assistant.',messages})
  });
  const data = await response.json();
  const reply = data.content?.[0]?.text || 'Sorry, no response.';
  res.json({ reply });
});

module.exports = router;
