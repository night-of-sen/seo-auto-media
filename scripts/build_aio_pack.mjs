#!/usr/bin/env node
/**
 * Builds the AIO Video Feeding Pack alongside the rendered MP4:
 *   - /tmp/seo-render/<jobId>.vtt   (exact WebVTT subtitle track)
 *   - /tmp/seo-render/<jobId>.srt   (exact SubRip track for YouTube Captions API)
 *   - /tmp/seo-render/<jobId>.aio.json (chapters, answer-first YouTube description,
 *     Schema.org VideoObject JSON-LD, transcript, used_media_urls & source_pages)
 */

import fs from 'node:fs';
import path from 'node:path';

const RENDER_DIR = '/tmp/seo-render';
const MEDIA_DIR = path.resolve('remotion/public/media');
fs.mkdirSync(RENDER_DIR, { recursive: true });

function fmtChapterTime(sec = 0) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}

function toIsoDuration(sec = 0) {
  const total = Math.max(1, Math.round(Number(sec) || 1));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return m > 0 ? `PT${m}M${s}S` : `PT${s}S`;
}

function cleanHashtags(siteName = '', templateType = '') {
  const tagBase = String(siteName || '')
    .replace(/[^a-zA-Z0-9]+/g, '')
    .slice(0, 22);
  const tags = [];
  if (tagBase) tags.push(`#${tagBase}`);
  if (templateType === 'b2b-industrial') tags.push('#Manufacturing', '#Engineering');
  else if (templateType === 'game-arcade') tags.push('#BrowserGames', '#IndieGames');
  else tags.push('#SEO', '#AISearch');
  tags.push('#Shorts');
  return [...new Set(tags)].slice(0, 5).join(' ');
}

function main() {
  const payload = JSON.parse(Buffer.from(process.env.RENDER_PAYLOAD_B64, 'base64').toString('utf8'));
  const jobId = String(process.env.RENDER_JOB_ID || payload.job_id || 'job').trim();
  const baseUrl = String(process.env.ASSET_BASE_URL || '').trim().replace(/\/+$/, '');

  const props = fs.existsSync(path.join(RENDER_DIR, 'props.json'))
    ? JSON.parse(fs.readFileSync(path.join(RENDER_DIR, 'props.json'), 'utf8'))
    : {};
  const manifest = fs.existsSync(path.join(MEDIA_DIR, 'manifest.json'))
    ? JSON.parse(fs.readFileSync(path.join(MEDIA_DIR, 'manifest.json'), 'utf8'))
    : {};
  const audioMeta = fs.existsSync(path.join(MEDIA_DIR, 'audio_meta.json'))
    ? JSON.parse(fs.readFileSync(path.join(MEDIA_DIR, 'audio_meta.json'), 'utf8'))
    : {};

  const vttSrc = path.join(RENDER_DIR, 'subtitles.vtt');
  const srtSrc = path.join(RENDER_DIR, 'subtitles.srt');
  const vttOut = path.join(RENDER_DIR, `${jobId}.vtt`);
  const srtOut = path.join(RENDER_DIR, `${jobId}.srt`);

  if (fs.existsSync(vttSrc)) fs.copyFileSync(vttSrc, vttOut);
  if (fs.existsSync(srtSrc)) fs.copyFileSync(srtSrc, srtOut);

  const durationSec = Number(props.durationSec || audioMeta.durationSec || payload.duration_seconds || 30);
  const title = String(props.title || payload.title || manifest.siteName || 'Brief').trim();
  const siteName = String(props.siteName || payload.site_name || manifest.siteName || payload.site_id || 'Brand').trim();
  const domain = String(props.domain || manifest.domain || payload.domain || '').replace(/^https?:\/\//i, '').replace(/\/+$/, '');
  const siteOrigin = domain ? `https://${domain}` : '';
  const articleUrl = String(props.articleUrl || manifest.articleUrl || payload.article_url || siteOrigin).trim();
  const templateType = String(props.templateType || manifest.templateType || 'saas-dense');
  const uploadDate = new Date().toISOString();

  const scenes = Array.isArray(props.scenes) ? props.scenes : [];
  const chapters = scenes.map((sc, idx) => {
    const startSec = idx === 0 ? 0 : Math.max(0, Math.round(Number(sc.startSec || 0)));
    const endSec = Math.max(startSec + 1, Math.round(Number(sc.endSec || durationSec)));
    const label = String(sc.caption || sc.statBadge || `Section ${idx + 1}`)
      .replace(/\|/g, '—')
      .trim()
      .slice(0, 72);
    return {
      index: idx + 1,
      start_sec: startSec,
      end_sec: Math.min(Math.round(durationSec), endSec),
      timestamp: fmtChapterTime(startSec),
      label,
    };
  });

  const transcript = String(
    audioMeta.transcript ||
      scenes.map((s) => String(s.narration || '').trim()).filter(Boolean).join(' ')
  ).trim();

  const keyFacts = [
    ...(Array.isArray(payload.facts) ? payload.facts : []),
    ...(Array.isArray(payload.summary_bullets) ? payload.summary_bullets : []),
    ...scenes.map((s) => {
      const sb = String(s.statBadge || '').trim();
      const cap = String(s.caption || '').trim();
      if (!sb && !cap) return '';
      if (sb && cap && !cap.toLowerCase().includes(sb.toLowerCase())) return `${sb}: ${cap}`;
      return cap || sb;
    }),
  ]
    .map((x) => String(x || '').trim())
    .filter((x) => x.length >= 6);
  const uniqueFacts = [...new Set(keyFacts)].slice(0, 4);

  const firstAnswer =
    String(scenes[0]?.narration || '').trim() +
    (scenes[1]?.narration ? ` ${String(scenes[1].narration).trim()}` : '');
  const hashtags = cleanHashtags(siteName, templateType);

  const descParts = [
    firstAnswer.trim() || `${title} — verified summary from ${siteName}.`,
    '',
    uniqueFacts.length ? 'Key Verified Facts:' : '',
    ...uniqueFacts.map((f) => `- ${f}`),
    uniqueFacts.length ? '' : '',
    chapters.length >= 2 ? 'Chapters:' : '',
    ...chapters.map((c) => `${c.timestamp} ${c.label}`),
    chapters.length >= 2 ? '' : '',
    articleUrl ? `Full Guide & Sources: ${articleUrl}` : '',
    hashtags,
  ];
  const youtubeDescription = descParts
    .filter((line, idx, arr) => !(line === '' && arr[idx - 1] === ''))
    .join('\n')
    .trim()
    .slice(0, 4500);

  const youtubeTitle = `${title}${durationSec <= 60 ? ' #Shorts' : ''}`.slice(0, 100);
  const contentUrl = baseUrl ? `${baseUrl}/${jobId}.mp4` : '';
  const thumbnailUrl = baseUrl ? `${baseUrl}/${jobId}.jpg` : '';
  const vttUrl = baseUrl ? `${baseUrl}/${jobId}.vtt` : '';
  const srtUrl = baseUrl ? `${baseUrl}/${jobId}.srt` : '';

  const videoObjectSchema = {
    '@context': 'https://schema.org',
    '@type': 'VideoObject',
    name: title,
    description: firstAnswer.trim() || title,
    uploadDate,
    duration: toIsoDuration(durationSec),
    inLanguage: 'en',
    ...(thumbnailUrl ? { thumbnailUrl } : {}),
    ...(contentUrl ? { contentUrl } : {}),
    ...(articleUrl ? { isBasedOn: articleUrl } : {}),
    ...(transcript ? { transcript } : {}),
    publisher: {
      '@type': 'Organization',
      name: siteName,
      ...(siteOrigin ? { url: siteOrigin } : {}),
    },
    ...(durationSec >= 30 && chapters.length >= 2 && articleUrl
      ? {
          hasPart: chapters.map((c) => ({
            '@type': 'Clip',
            name: c.label,
            startOffset: c.start_sec,
            endOffset: c.end_sec,
            url: `${articleUrl}${articleUrl.includes('#') ? '' : `#t=${c.start_sec}`}`,
          })),
        }
      : {}),
  };

  const aioPack = {
    version: '1.0',
    job_id: jobId,
    site_id: manifest.siteId || payload.site_id || '',
    site_name: siteName,
    domain,
    article_url: articleUrl,
    title,
    language: 'en',
    aspect_ratio: props.aspectRatio || payload.aspect_ratio || '9:16',
    duration_sec: durationSec,
    youtube_title: youtubeTitle,
    youtube_description: youtubeDescription,
    transcript,
    chapters,
    used_media_urls: Array.isArray(manifest.usedMediaUrls) ? manifest.usedMediaUrls : [],
    source_pages: Array.isArray(manifest.sourcePages) ? manifest.sourcePages : [],
    files: {
      mp4: `${jobId}.mp4`,
      vtt: fs.existsSync(vttOut) ? `${jobId}.vtt` : '',
      srt: fs.existsSync(srtOut) ? `${jobId}.srt` : '',
      thumbnail: `${jobId}.jpg`,
      aio_json: `${jobId}.aio.json`,
    },
    urls: {
      content_url: contentUrl,
      thumbnail_url: thumbnailUrl,
      vtt_url: vttUrl,
      srt_url: srtUrl,
    },
    video_object_schema: videoObjectSchema,
  };

  const outPath = path.join(RENDER_DIR, `${jobId}.aio.json`);
  fs.writeFileSync(outPath, JSON.stringify(aioPack, null, 2), 'utf8');
  console.log(
    `[aio] Built ${outPath}: chapters=${chapters.length} transcriptChars=${transcript.length} usedMedia=${aioPack.used_media_urls.length} sourcePages=${aioPack.source_pages.length} vtt=${fs.existsSync(vttOut)} srt=${fs.existsSync(srtOut)}`
  );
}

main();
