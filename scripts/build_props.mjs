#!/usr/bin/env node
/**
 * Combines RENDER_PAYLOAD_B64 + capture manifest.json + TTS audio_meta.json
 * into /tmp/seo-render/props.json for Remotion rendering.
 */

import fs from 'node:fs';
import path from 'node:path';

const MEDIA_DIR = path.resolve('remotion/public/media');
const OUT_PROPS = '/tmp/seo-render/props.json';
fs.mkdirSync('/tmp/seo-render', { recursive: true });

const payload = JSON.parse(Buffer.from(process.env.RENDER_PAYLOAD_B64, 'base64').toString('utf8'));
const manifest = fs.existsSync(path.join(MEDIA_DIR, 'manifest.json'))
  ? JSON.parse(fs.readFileSync(path.join(MEDIA_DIR, 'manifest.json'), 'utf8'))
  : { templateType: 'saas-dense', siteId: payload.site_id || 'brand', siteName: payload.site_id || 'Brand', domain: '', screenshots: [], extractedImages: [] };

const audioMeta = fs.existsSync(path.join(MEDIA_DIR, 'audio_meta.json'))
  ? JSON.parse(fs.readFileSync(path.join(MEDIA_DIR, 'audio_meta.json'), 'utf8'))
  : { durationSec: 15, words: [] };

const storyboard = payload.storyboard || {};
const scenes = Array.isArray(storyboard.scenes) ? storyboard.scenes : [];

// Build clean first-party fact/highlight cards from payload.facts, summary_bullets, or scene captions
const rawBullets = [
  ...(Array.isArray(payload.facts) ? payload.facts : []),
  ...(Array.isArray(payload.summary_bullets) ? payload.summary_bullets : []),
]
  .map((s) => String(s || '').trim())
  .filter((s) => s.length >= 6);

const scenePoints = scenes
  .map((sc) => ({
    headline: String(sc.caption || '').trim(),
    detail: String(sc.narration || '').trim(),
  }))
  .filter((p) => p.headline || p.detail);

const factCards = rawBullets.length >= 2
  ? rawBullets.slice(0, 3).map((txt, idx) => ({
      headline: scenePoints[idx]?.headline || `KEY INSIGHT #${idx + 1}`,
      detail: txt.slice(0, 110),
    }))
  : scenePoints.slice(0, 3).map((p, idx) => ({
      headline: p.headline || `HIGHLIGHT #${idx + 1}`,
      detail: p.detail.slice(0, 110),
    }));

const aspectRatio = String(payload.aspect_ratio || '9:16') === '16:9' ? '16:9' : '9:16';

const props = {
  jobId: String(process.env.RENDER_JOB_ID || payload.job_id || 'job'),
  templateType: manifest.templateType,
  siteId: manifest.siteId,
  siteName: manifest.siteName,
  domain: manifest.domain,
  title: String(payload.title || scenes[0]?.caption || manifest.siteName).trim(),
  hookHeadline: String(scenes[0]?.caption || payload.title || manifest.siteName).trim(),
  ctaText: String(scenes[scenes.length - 1]?.caption || `Visit ${manifest.domain}`).trim(),
  aspectRatio,
  durationSec: Math.min(30, Math.max(6, Number(audioMeta.durationSec || 15))),
  screenshots: manifest.screenshots || [],
  extractedImages: manifest.extractedImages || [],
  factCards,
  words: audioMeta.words || [],
};

fs.writeFileSync(OUT_PROPS, JSON.stringify(props, null, 2), 'utf8');
console.log(`[props] Built ${OUT_PROPS}: template=${props.templateType} dur=${props.durationSec}s shots=${props.screenshots.length} imgs=${props.extractedImages.length} facts=${props.factCards.length} words=${props.words.length}`);
