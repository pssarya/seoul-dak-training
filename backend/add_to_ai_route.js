// ADD THIS to /var/www/seouldk-training/backend/routes/ai.js
// BEFORE module.exports = router;

// Public chat endpoint (used by training portal AI assistant - no auth needed)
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
