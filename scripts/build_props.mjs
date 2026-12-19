#!/usr/bin/env node
/**
 * Combines RENDER_PAYLOAD_B64 + capture manifest.json + TTS v3 audio_meta.json
 * into /tmp/seo-render/props.json for Remotion v3 editorial rendering.
 */

import fs from 'node:fs';
import path from 'node:path';

const MEDIA_DIR = path.resolve('remotion/public/media');
const OUT_PROPS = '/tmp/seo-render/props.json';
fs.mkdirSync('/tmp/seo-render', { recursive: true });

const DEFAULT_CTAS = {
  'b2b-industrial': 'Request Turnkey Quote',
  'game-arcade': 'Play Free Now',
  'saas-dense': 'Read Full Guide',
};

const DEFAULT_KICKERS = {
  'b2b-industrial': 'VERIFIED ENGINEERING BRIEF',
  'game-arcade': 'FREE BROWSER HIGHLIGHT',
  'saas-dense': '2026 VERIFIED DATA',
};

function cleanArticleTitle(raw) {
  let t = String(raw || '').trim();
  // Strip noisy trailing "| Brand" or ": 2026 Engineering Guide"
  t = t.replace(/\s*\|\s*[^|]{2,40}$/, '');
  t = t.replace(/\s*:\s*20\d{2}\s+[^:]{4,36}$/, '');
  return t.trim();
}

function extractStatBadge(text = '') {
  const s = String(text || '');
  const patterns = [
    /\b\d{1,3}(?:,\d{3})+\+?\s*(?:m²|sqm|sq\.?\s*m|tonnes?|tons?|t\/yr|t\/year|MW|GW|users?|domains?|countries|pages)\b/i,
    /\b\d+(?:\.\d+)?\s*(?:M\+|B\+|K\+|%|x\b|million|billion)\b(?:\s*(?:tonnes?|tons?|users?|faster|lower|higher|countries))?/i,
    /\b(?:ISO\s*9001|ISO\s*14001|CE|EN\s*1090|AISC|AWS|Class\s*I|GDPR|SOC\s*2)\b/i,
    /\b\d+\s*\+\s*(?:countries|projects|years|clients|games)\b/i,
    /\b\d+\s*(?:days?|hours?|mins?|seconds?|weeks?)\b/i,
  ];
  for (const re of patterns) {
    const m = s.match(re);
    if (m) return m[0].trim();
  }
  return '';
}

function isBadCta(text = '') {
  const t = String(text || '').trim();
  if (!t || t.length > 26 || t.includes('|') || t.includes('…')) return true;
  if (t.split(/\s+/).length > 4) return true;
  return false;
}

const payload = JSON.parse(Buffer.from(process.env.RENDER_PAYLOAD_B64, 'base64').toString('utf8'));
const manifest = fs.existsSync(path.join(MEDIA_DIR, 'manifest.json'))
  ? JSON.parse(fs.readFileSync(path.join(MEDIA_DIR, 'manifest.json'), 'utf8'))
  : {
      templateType: 'saas-dense',
      siteId: payload.site_id || 'brand',
      siteName: payload.site_id || 'Brand',
      domain: '',
      screenshots: [],
      scrollStrips: [],
      extractedImages: [],
    };

const audioMeta = fs.existsSync(path.join(MEDIA_DIR, 'audio_meta.json'))
  ? JSON.parse(fs.readFileSync(path.join(MEDIA_DIR, 'audio_meta.json'), 'utf8'))
  : { durationSec: 15, scenes: [], words: [] };

const templateType = manifest.templateType || 'saas-dense';
const storyboard = payload.storyboard || {};
const rawScenes = Array.isArray(storyboard.scenes) ? storyboard.scenes : [];
const audioScenes = Array.isArray(audioMeta.scenes) ? audioMeta.scenes : [];
const finalDur = Math.min(30, Math.max(6, Number(audioMeta.durationSec || 15)));

// Build clean, concise hook headline (prefer explicit hook_headline or cleaned article title — NEVER a bare stat!)
const cleanedTitle = cleanArticleTitle(payload.title || '');
const rawHook = String(storyboard.hook_headline || '').trim();
const firstCap = String(rawScenes[0]?.caption || '').trim();
let hookHeadline = rawHook || cleanedTitle || firstCap || manifest.siteName;
if (!rawHook && cleanedTitle && firstCap.length < 24 && /^\d/.test(firstCap)) {
  hookHeadline = cleanedTitle;
}

// Strict CTA button sanitizer (2-4 clean action words — NEVER truncated subtitle fragments!)
const candidateCta = String(storyboard.cta_label || '').trim();
const ctaLabel = !isBadCta(candidateCta) ? candidateCta : DEFAULT_CTAS[templateType] || 'Read Full Guide';

// Trust chips for outro derived from real facts & bullets
const allFactTexts = [
  ...(Array.isArray(payload.facts) ? payload.facts : []),
  ...(Array.isArray(payload.summary_bullets) ? payload.summary_bullets : []),
  ...rawScenes.map((s) => `${s.caption || ''} ${s.narration || ''}`),
];
const trustChips = [];
const seenChips = new Set();
for (const ft of allFactTexts) {
  const badge = extractStatBadge(ft);
  const norm = badge.toLowerCase();
  if (badge && !seenChips.has(norm) && badge.length <= 20) {
    seenChips.add(norm);
    trustChips.push(badge);
  }
  if (trustChips.length >= 3) break;
}

// Assemble exact frame-synced scenes with unique assigned visuals
const imgPool = manifest.extractedImages || [];
const shotPool = manifest.screenshots || [];
const stripPool = manifest.scrollStrips || [];

const scenes = rawScenes.map((sc, idx) => {
  const aTiming = audioScenes[idx];
  const fallbackSpan = finalDur / Math.max(1, rawScenes.length);
  const startSec = aTiming ? Number(aTiming.startSec) : Number((idx * fallbackSpan).toFixed(3));
  const endSec = aTiming ? Number(aTiming.endSec) : Number(((idx + 1) * fallbackSpan).toFixed(3));
  const narration = String(sc.narration || '').trim();
  const caption = String(sc.caption || '').trim();
  const statBadge = String(sc.stat_badge || '').trim() || extractStatBadge(`${caption} ${narration}`);

  // Pick best distinct visual for each scene (prioritizing extracted images for hook/facts, scroll strip for proof scene)
  const imageFile = imgPool.length > 0 ? imgPool[idx % imgPool.length] : (shotPool[idx % Math.max(1, shotPool.length)] || null);
  return {
    index: idx,
    startSec,
    endSec,
    narration,
    caption: caption || (idx === 0 ? hookHeadline : ''),
    statBadge,
    cameraMotion: String(sc.camera_motion || 'slow_push_in'),
    imageFile,
  };
});

const aspectRatio = String(payload.aspect_ratio || '9:16') === '16:9' ? '16:9' : '9:16';

const props = {
  jobId: String(process.env.RENDER_JOB_ID || payload.job_id || 'job'),
  templateType,
  siteId: manifest.siteId,
  siteName: manifest.siteName,
  domain: manifest.domain,
  articleUrl: manifest.articleUrl || '',
  title: cleanedTitle || String(payload.title || manifest.siteName).trim(),
  hookHeadline,
  hookKicker: DEFAULT_KICKERS[templateType] || '2026 INSIGHTS',
  ctaLabel,
  trustChips,
  aspectRatio,
  durationSec: finalDur,
  screenshots: shotPool,
  scrollStrips: stripPool,
  extractedImages: imgPool,
  scenes,
  words: audioMeta.words || [],
};

fs.writeFileSync(OUT_PROPS, JSON.stringify(props, null, 2), 'utf8');
console.log(
  `[props] v3 Built ${OUT_PROPS}: template=${props.templateType} dur=${props.durationSec}s scenes=${props.scenes.length} shots=${props.screenshots.length} strips=${props.scrollStrips.length} imgs=${props.extractedImages.length} chips=${props.trustChips.length} cta="${props.ctaLabel}" words=${props.words.length}`
);
