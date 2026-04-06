const router   = require('express').Router();
const auth     = require('../middleware/auth');
const db       = require('../db');
const path     = require('path');
const fs       = require('fs');
const { execSync, spawnSync } = require('child_process');

const COMPOSE_SCRIPT = '/var/www/seouldk-training/backend/scripts/compose_frame.py';
const BACKEND_ROOT   = '/var/www/seouldk-training/backend';

function composeFrame(imgPath, step, stepNum, total, outPath) {
  const payload = JSON.stringify({ img_path: imgPath||null, step, step_num: stepNum, total_steps: total, output_path: outPath });
  const r = spawnSync('python3', [COMPOSE_SCRIPT, payload], { timeout: 30000 });
  if (r.status !== 0) { console.error('compose error:', r.stderr?.toString()); return false; }
  return true;
}

function blendFrames(fromPng, toPng, tmpDir, prefix, steps=8) {
  const files = [];
  for (let i=0; i<steps; i++) {
    const t = ((i+1)/(steps+1)).toFixed(2);
    const out = `${tmpDir}/${prefix}_t${i}.png`;
    try {
      execSync(`ffmpeg -y -i "${fromPng}" -i "${toPng}" -filter_complex "[0:v][1:v]blend=all_expr='A*(1-${t})+B*${t}'" "${out}" 2>/dev/null`, {stdio:'pipe'});
      if (fs.existsSync(out)) files.push(out);
    } catch(_) {}
  }
  return files;
}

function generateTTS(text, lang, outMp3) {
  try {
    const clean = text.replace(/"/g,"'").replace(/[^\w\s.,!?\-']/g,' ').substring(0,500);
    const script = `
from gtts import gTTS
import sys
tts = gTTS("""${clean}""", lang='${lang === 'hi' ? 'hi' : 'en'}', slow=False)
tts.save('${outMp3}')
`.trim();
    const r = spawnSync('python3', ['-c', script], {timeout:20000});
    return fs.existsSync(outMp3);
  } catch(e) { return false; }
}

function wavToMp3(wavFile, mp3File) {
  try {
    execSync(`ffmpeg -y -i "${wavFile}" -ar 44100 -ac 1 -b:a 128k "${mp3File}" 2>/dev/null`, {stdio:'pipe'});
    return fs.existsSync(mp3File);
  } catch(e) { return false; }
}

router.get('/video/:id', auth, async (req, res) => {
  const videoId = req.params.id;
  const audioLang = req.query.audio || 'none';
  const withTransitions = req.query.transitions !== 'false';

  try {
    const { rows:[video] } = await db.query('SELECT * FROM videos WHERE id=$1',[videoId]);
    if (!video) return res.status(404).json({error:'Video not found'});
    const { rows:steps } = await db.query('SELECT * FROM steps WHERE video_id=$1 ORDER BY step_order',[videoId]);
    if (!steps.length) return res.status(400).json({error:'No steps to export'});

    const tmpDir = `/tmp/export_${videoId}_${Date.now()}`;
    fs.mkdirSync(tmpDir, {recursive:true});
    const total = steps.length;
    const composedFrames = [];

    // Compose visual frames
    for (let i=0; i<steps.length; i++) {
      const step = steps[i];
      const imgPath = step.img_url
        ? (fs.existsSync(path.join(BACKEND_ROOT, step.img_url)) ? path.join(BACKEND_ROOT, step.img_url) : null)
        : null;
      const frameFile = `${tmpDir}/step_${i}.png`;
      const ok = composeFrame(imgPath, step, i+1, total, frameFile);
      if (!ok || !fs.existsSync(frameFile)) {
        execSync(`ffmpeg -y -f lavfi -i "color=c=0x111111:s=1280x720:d=1" -frames:v 1 "${frameFile}" 2>/dev/null`, {stdio:'pipe'});
      }
      composedFrames.push(frameFile);
    }

    const FPS = 25;
    const TRANS_DUR = (1/FPS).toFixed(4);

    if (audioLang === 'none') {
      // Video only — no audio
      let fileListContent = '';
      for (let i=0; i<composedFrames.length; i++) {
        const holdSec = Math.max(1, ((steps[i].duration||8000)/1000) - (withTransitions ? 0.4 : 0));
        fileListContent += `file '${composedFrames[i]}'\nduration ${holdSec.toFixed(3)}\n`;
        if (withTransitions && i < composedFrames.length-1) {
          const transFrames = blendFrames(composedFrames[i], composedFrames[i+1], tmpDir, `trans_${i}`, 10);
          for (const tf of transFrames) fileListContent += `file '${tf}'\nduration ${TRANS_DUR}\n`;
        }
      }
      fileListContent += `file '${composedFrames[composedFrames.length-1]}'\n`;
      const listFile = `${tmpDir}/list.txt`;
      const outputFile = `${tmpDir}/output.mp4`;
      fs.writeFileSync(listFile, fileListContent);
      execSync(`ffmpeg -y -f concat -safe 0 -i "${listFile}" -vf "fps=${FPS},scale=1280:720" -c:v libx264 -preset fast -crf 22 -pix_fmt yuv420p -movflags +faststart "${outputFile}" 2>/dev/null`, {stdio:'pipe'});
      if (!fs.existsSync(outputFile)) return res.status(500).json({error:'Export failed'});
      return sendFile(res, outputFile, video.title, tmpDir);
    }

    // With audio — generate TTS per step, then combine
    const audioFiles = [];
    for (let i=0; i<steps.length; i++) {
      const step = steps[i];
      const text = audioLang === 'hi'
        ? (step.audio_text_hi || step.audio_text || step.label || `Step ${i+1}`)
        : (step.audio_text || step.label || `Step ${i+1}`);
      const wavFile = `${tmpDir}/audio_${i}.wav`;
      const mp3File = `${tmpDir}/audio_${i}.mp3`;
      const ok = generateTTS(text, audioLang, mp3File);
      audioFiles.push(fs.existsSync(mp3File) ? mp3File : null);
      console.log(`Step ${i+1} TTS: ${ok ? 'OK' : 'FAILED'}`);
    }

    // Build per-step video segments with audio
    const segments = [];
    for (let i=0; i<composedFrames.length; i++) {
      const step = steps[i];
      const audioDuration = audioFiles[i]
        ? parseFloat(execSync(`ffprobe -v error -show_entries format=duration -of default=noprint_wrappers=1:nokey=1 "${audioFiles[i]}" 2>/dev/null`).toString().trim()) || 0
        : 0;
      const holdSec = Math.max(audioDuration + 0.5, (step.duration||8000)/1000);
      const segFile = `${tmpDir}/seg_${i}.mp4`;

      if (audioFiles[i]) {
        // Pad audio with silence to match duration
        const silenceFile = `${tmpDir}/sil_${i}.wav`;
        execSync(`ffmpeg -y -f lavfi -i "anullsrc=r=44100:cl=mono" -t ${holdSec} "${silenceFile}" 2>/dev/null`, {stdio:'pipe'});
        const mixedAudio = `${tmpDir}/mix_${i}.mp3`;
        execSync(`ffmpeg -y -i "${audioFiles[i]}" -i "${silenceFile}" -filter_complex "[0:a][1:a]concat=n=2:v=0:a=1[outa]" -map "[outa]" -t ${holdSec} "${mixedAudio}" 2>/dev/null`, {stdio:'pipe'});
        execSync(`ffmpeg -y -loop 1 -i "${composedFrames[i]}" -i "${mixedAudio}" -c:v libx264 -preset fast -crf 22 -pix_fmt yuv420p -c:a aac -b:a 128k -shortest -t ${holdSec} "${segFile}" 2>/dev/null`, {stdio:'pipe'});
      } else {
        execSync(`ffmpeg -y -loop 1 -i "${composedFrames[i]}" -f lavfi -i "anullsrc=r=44100:cl=mono" -c:v libx264 -preset fast -crf 22 -pix_fmt yuv420p -c:a aac -b:a 128k -t ${holdSec} "${segFile}" 2>/dev/null`, {stdio:'pipe'});
      }
      if (fs.existsSync(segFile)) segments.push(segFile);
    }

    // Concatenate all segments
    const concatList = segments.map(s=>`file '${s}'`).join('\n');
    const concatFile = `${tmpDir}/concat.txt`;
    const outputFile = `${tmpDir}/output.mp4`;
    fs.writeFileSync(concatFile, concatList);
    execSync(`ffmpeg -y -f concat -safe 0 -i "${concatFile}" -c copy -movflags +faststart "${outputFile}" 2>/dev/null`, {stdio:'pipe'});

    if (!fs.existsSync(outputFile)) return res.status(500).json({error:'Export failed'});
    return sendFile(res, outputFile, video.title, tmpDir);

  } catch(e) {
    console.error('Export error:', e.message);
    res.status(500).json({error:'Export error: '+e.message});
  }
});

function sendFile(res, filePath, title, tmpDir) {
  const filename = (title||'video').replace(/[^a-z0-9]/gi,'_').substring(0,40)+'.mp4';
  res.setHeader('Content-Type','video/mp4');
  res.setHeader('Content-Disposition',`attachment; filename="${filename}"`);
  const stream = fs.createReadStream(filePath);
  stream.pipe(res);
  stream.on('end', ()=>{ try{ fs.rmSync(tmpDir,{recursive:true}); }catch(_){} });
}

module.exports = router;
