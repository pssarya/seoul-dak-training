const router = require('express').Router();
const crypto = require('crypto');

const cache = new Map();
const transCache = new Map();
const MAX_CACHE = 200;

const VOICES = {
  en: { languageCode: 'en-US', name: 'en-US-Neural2-C' },
  hi: { languageCode: 'hi-IN', name: 'hi-IN-Neural2-A' }
};

async function translateText(text, targetLang) {
  const tKey = targetLang + '_' + text;
  if (transCache.has(tKey)) return transCache.get(tKey);

  const response = await fetch(
    `https://translation.googleapis.com/language/translate/v2?key=${process.env.GOOGLE_TTS_KEY}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ q: text, target: targetLang, source: 'en', format: 'text' })
    }
  );
  if (!response.ok) throw new Error('Translation failed');
  const data = await response.json();
  const translated = data.data.translations[0].translatedText;

  if (transCache.size >= MAX_CACHE) transCache.delete(transCache.keys().next().value);
  transCache.set(tKey, translated);
  return translated;
}

router.post('/speak', async (req, res) => {
  const { text, voice, lang } = req.body;
  if (!text) return res.status(400).json({ error: 'text required' });
  if (!process.env.GOOGLE_TTS_KEY) return res.status(500).json({ error: 'GOOGLE_TTS_KEY not configured' });

  const voiceConfig = VOICES[lang] || VOICES.en;
  const voiceName = voice || voiceConfig.name;
  const languageCode = voiceConfig.languageCode;
  const cacheKey = crypto.createHash('md5').update(text + lang + voiceName).digest('hex');

  // Serve from cache
  if (cache.has(cacheKey)) {
    const cached = cache.get(cacheKey);
    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('Content-Length', cached.length);
    res.setHeader('Cache-Control', 'public, max-age=3600');
    return res.end(cached);
  }

  try {
    // Translate if not English
    let spkText = text.substring(0, 5000);
    if (lang && lang !== 'en') spkText = await translateText(spkText, lang);

    const response = await fetch(
      `https://texttospeech.googleapis.com/v1/text:synthesize?key=${process.env.GOOGLE_TTS_KEY}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          input: { text: spkText },
          voice: { languageCode: languageCode, name: voiceName },
          audioConfig: {
            audioEncoding: 'MP3',
            speakingRate: 0.95,
            pitch: 0.5,
            effectsProfileId: ['large-home-entertainment-class-device']
          }
        })
      }
    );

    if (!response.ok) {
      const err = await response.text();
      console.error('Google TTS error:', response.status, err);
      return res.status(502).json({ error: 'TTS generation failed' });
    }

    const data = await response.json();
    const buffer = Buffer.from(data.audioContent, 'base64');

    if (cache.size >= MAX_CACHE) cache.delete(cache.keys().next().value);
    cache.set(cacheKey, buffer);

    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('Content-Length', buffer.length);
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.end(buffer);
  } catch (e) {
    console.error('TTS error:', e.message);
    res.status(500).json({ error: 'TTS error: ' + e.message });
  }
});

module.exports = router;
