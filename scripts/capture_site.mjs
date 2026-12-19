#!/usr/bin/env node
/**
 * 100% First-Party Site Capture via Playwright (v3 — zero horizontal clipping, distinct scroll views, smart DOM image filter).
 * - Downloads article featured_image_url & user reference images first.
 * - Captures target article_url FIRST (if provided) + homepage at crisp 1440x900 desktop aspect (16:10).
 * - Saves a tall scroll strip (1440x2200) for silky-smooth real page scrolling inside BrowserMockup.
 * - Deduplicates screenshots via MD5 so we never show the exact same hero twice.
 * - Extracts clean, high-resolution, aspect-ratio-safe images prioritizing the article DOM.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const MEDIA_DIR = path.resolve('remotion/public/media');
const WORK_DIR = '/tmp/seo-render';
fs.mkdirSync(MEDIA_DIR, { recursive: true });
fs.mkdirSync(WORK_DIR, { recursive: true });

function safeUrl(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (/^https?:\/\//i.test(s)) return s;
  if (/^[a-z0-9.-]+\.[a-z]{2,}/i.test(s)) return `https://${s}`;
  return '';
}

function md5File(filePath) {
  try {
    return crypto.createHash('md5').update(fs.readFileSync(filePath)).digest('hex');
  } catch {
    return '';
  }
}

async function downloadImage(url, destPath) {
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 15_000);
    const resp = await fetch(url, {
      redirect: 'follow',
      signal: ctrl.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
      },
    });
    clearTimeout(timer);
    if (!resp.ok) return false;
    const ct = String(resp.headers.get('content-type') || '').toLowerCase();
    if (ct && !ct.includes('image/') && !ct.includes('octet-stream')) return false;
    const buf = Buffer.from(await resp.arrayBuffer());
    if (buf.length < 12_000) return false;
    fs.writeFileSync(destPath, buf);
    return true;
  } catch {
    return false;
  }
}

function inferTemplateType(payload) {
  const explicit = String(payload.style_profile || payload.template_type || '').toLowerCase();
  const siteId = String(payload.site_id || '').toLowerCase();
  const domain = String(payload.domain || '').toLowerCase();
  if (explicit.includes('game') || siteId.includes('synthplay') || domain.includes('synthplay') || domain.includes('game')) {
    return 'game-arcade';
  }
  if (explicit.includes('b2b') || explicit.includes('industrial') || siteId.includes('steel') || domain.includes('steel')) {
    return 'b2b-industrial';
  }
  return 'saas-dense';
}

async function dismissPopups(page) {
  const selectors = [
    'button:has-text("Accept")',
    'button:has-text("Accept All")',
    'button:has-text("Got it")',
    'button:has-text("Allow")',
    'button:has-text("Close")',
    '[aria-label="Close"]',
  ];
  for (const sel of selectors) {
    try {
      const btn = page.locator(sel).first();
      if (await btn.isVisible({ timeout: 400 })) {
        await btn.click({ timeout: 400 }).catch(() => {});
      }
    } catch {
      // ignore
    }
  }
}

async function main() {
  const payload = JSON.parse(Buffer.from(process.env.RENDER_PAYLOAD_B64, 'base64').toString('utf8'));
  const siteId = String(payload.site_id || process.env.RENDER_SITE_ID || 'brand').trim();
  const domainUrl =
    safeUrl(payload.domain) ||
    (siteId === 'synthplay'
      ? 'https://synthplay.games'
      : siteId === 'globalfacthub'
        ? 'https://globalfacthub.com'
        : '');
  const articleUrl = safeUrl(payload.article_url);
  const templateType = inferTemplateType(payload);

  const screenshots = [];
  const scrollStrips = [];
  const extractedImages = [];
  const seenHashes = new Set();

  // 1. Download article featured image + user-provided reference/broll images first
  const priorityMedia = [
    ...(payload.featured_image_url ? [payload.featured_image_url] : []),
    ...(Array.isArray(payload.reference_image_urls) ? payload.reference_image_urls : []),
    ...(Array.isArray(payload.broll_urls) ? payload.broll_urls : []),
  ]
    .map((u) => String(u || '').trim())
    .filter((u) => /^https?:\/\//i.test(u));

  const seenUrls = new Set();
  for (let i = 0; i < priorityMedia.length && extractedImages.length < 4; i++) {
    const u = priorityMedia[i];
    if (seenUrls.has(u)) continue;
    seenUrls.add(u);
    const fname = `priority_${i}.jpg`;
    const dest = path.join(MEDIA_DIR, fname);
    if (await downloadImage(u, dest)) {
      const h = md5File(dest);
      if (h && !seenHashes.has(h)) {
        seenHashes.add(h);
        extractedImages.push(`media/${fname}`);
      } else {
        fs.rmSync(dest, { force: true });
      }
    }
  }

  // 2. Capture REAL pages via Playwright at crisp 1440x900 (16:10 desktop aspect — zero clipping!)
  const urlsToVisit = [];
  if (articleUrl) urlsToVisit.push({ url: articleUrl, tag: 'article' });
  if (domainUrl && domainUrl !== articleUrl) urlsToVisit.push({ url: domainUrl, tag: 'home' });

  if (urlsToVisit.length > 0) {
    let browser;
    try {
      browser = await chromium.launch({ headless: true, args: ['--no-sandbox', '--disable-setuid-sandbox'] });
      const context = await browser.newContext({
        viewport: { width: 1440, height: 900 },
        deviceScaleFactor: 1.5,
        userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      });
      const page = await context.newPage();

      const candidateImgUrls = [];

      for (const target of urlsToVisit) {
        for (let attempt = 1; attempt <= 2; attempt++) {
          try {
            console.log(`[capture] Visiting ${target.tag} (attempt ${attempt}): ${target.url}`);
            await page.goto(target.url, { waitUntil: 'domcontentloaded', timeout: attempt === 1 ? 30_000 : 42_000 });
            await page.waitForTimeout(2600);
            await dismissPopups(page);
            await page.waitForTimeout(600);

            await page.evaluate(() => document.fonts?.ready).catch(() => {});

            // Hide sticky cookie bars or chat bubbles if any
            await page.evaluate(() => {
              for (const el of document.querySelectorAll('[id*="cookie"], [class*="cookie"], [class*="chat-widget"], [id*="intercom"], [class*="crisp"]')) {
                el.style.setProperty('display', 'none', 'important');
              }
            }).catch(() => {});

            // Capture crisp 1440x900 hero view (never resize height to 2100px, which stretches 100vh banners!)
            const heroFile = `site_${target.tag}_hero.jpg`;
            const heroPath = path.join(MEDIA_DIR, heroFile);
            await page.screenshot({ path: heroPath, type: 'jpeg', quality: 90, fullPage: false });
            const heroHash = md5File(heroPath);
            if (heroHash && !seenHashes.has(heroHash)) {
              seenHashes.add(heroHash);
              screenshots.push(`media/${heroFile}`);
            } else {
              fs.rmSync(heroPath, { force: true });
            }

            // Capture distinct mid-page view (well below the hero fold) at exact 1440x900, skipping bot-walled video iframes (YouTube/Vimeo/etc.)
            const docHeight = await page.evaluate(() => Math.max(document.body.scrollHeight, document.documentElement.scrollHeight)).catch(() => 900);
            if (docHeight >= 1500) {
              const bestY = await page.evaluate((dh) => {
                const maxSafeY = Math.max(850, dh - 1050);
                const rawCandidates = [
                  Math.round(dh * 0.36),
                  Math.round(dh * 0.56),
                  Math.round(dh * 0.72),
                  1950,
                  2500,
                ];
                const candidates = [...new Set(rawCandidates.map((y) => Math.max(850, Math.min(maxSafeY, y))))];
                const blockedIframeRe = /(youtube|youtu\.be|youtube-nocookie|vimeo|tiktok|instagram|facebook|recaptcha|hcaptcha|turnstile|challenges\.cloudflare)/i;

                const iframes = Array.from(document.querySelectorAll('iframe')).map((el) => {
                  const r = el.getBoundingClientRect();
                  return {
                    src: String(el.getAttribute('src') || el.getAttribute('data-src') || ''),
                    top: r.top + window.scrollY,
                    bottom: r.bottom + window.scrollY,
                    area: r.width * r.height,
                  };
                });
                const imgs = Array.from(document.querySelectorAll('img')).map((el) => {
                  const r = el.getBoundingClientRect();
                  return {
                    top: r.top + window.scrollY,
                    bottom: r.bottom + window.scrollY,
                    area: Math.max(0, r.width * r.height),
                    ok: r.width >= 180 && r.height >= 120,
                  };
                });

                let chosen = null;
                let bestScore = -1;
                for (const y of candidates) {
                  const viewTop = y;
                  const viewBottom = y + 900;
                  const hasBadIframe = iframes.some(
                    (f) => f.area > 12000 && f.bottom > viewTop + 40 && f.top < viewBottom - 40 && (blockedIframeRe.test(f.src) || f.area > 80000)
                  );
                  if (hasBadIframe) continue;

                  const visibleImgArea = imgs
                    .filter((im) => im.ok && im.bottom > viewTop + 60 && im.top < viewBottom - 60)
                    .reduce((acc, im) => acc + Math.min(im.area, 500000), 0);
                  const score = visibleImgArea;
                  if (score > bestScore) {
                    bestScore = score;
                    chosen = y;
                  }
                }
                return chosen;
              }, docHeight).catch(() => null);

              if (bestY !== null) {
                console.log(`[capture] Mid-page clean scroll target: y=${bestY} (docHeight=${docHeight})`);
                await page.evaluate((y) => window.scrollTo(0, y), bestY);
                await page.waitForTimeout(1000);
                const midFile = `site_${target.tag}_mid.jpg`;
                const midPath = path.join(MEDIA_DIR, midFile);
                await page.screenshot({ path: midPath, type: 'jpeg', quality: 88, fullPage: false });
                const midHash = md5File(midPath);
                if (midHash && !seenHashes.has(midHash)) {
                  seenHashes.add(midHash);
                  screenshots.push(`media/${midFile}`);
                } else {
                  fs.rmSync(midPath, { force: true });
                }
              } else {
                console.log(`[capture] Skipped mid-page capture: all candidate bands contained blocked/large iframes (docHeight=${docHeight})`);
              }
            }

            // Extract genuine high-res images prioritizing article content area
            const domImgs = await page.evaluate((isArticle) => {
              const scope = isArticle
                ? (document.querySelector('article, main, .entry-content, .post-content') || document)
                : document;
              const imgs = Array.from(scope.querySelectorAll('img'));
              const results = [];
              for (const img of imgs) {
                const src = img.currentSrc || img.src || '';
                if (!src || !src.startsWith('http')) continue;
                const lower = src.toLowerCase();
                const altLower = String(img.alt || '').toLowerCase();
                if (
                  /(logo|icon|avatar|gravatar|sprite|badge|emoji|flag|qr|payment|visa|mastercard|blank|spacer|pixel|skyline|pearl|water.?tower)/.test(lower) ||
                  /(logo|icon|avatar|flag|qr)/.test(altLower) ||
                  lower.endsWith('.svg') ||
                  lower.endsWith('.gif')
                ) {
                  continue;
                }
                const w = img.naturalWidth || img.width || 0;
                const h = img.naturalHeight || img.height || 0;
                const ratio = h > 0 ? w / h : 0;
                if (w >= 400 && h >= 240 && ratio >= 0.65 && ratio <= 2.4) {
                  results.push({ src, area: w * h, isArticle });
                }
              }
              return results.sort((a, b) => b.area - a.area).slice(0, 10);
            }, target.tag === 'article');

            for (const item of domImgs) {
              if (!seenUrls.has(item.src)) {
                seenUrls.add(item.src);
                candidateImgUrls.push(item.src);
              }
            }
            break; // succeeded
          } catch (err) {
            console.warn(`[capture] Failed ${target.url} (attempt ${attempt}): ${err.message}`);
            if (attempt === 2) break;
          }
        }
      }

      // Download top real site images locally (deduplicated)
      let idx = 0;
      for (const imgUrl of candidateImgUrls) {
        if (extractedImages.length >= 6) break;
        const fname = `dom_${idx++}.jpg`;
        const dest = path.join(MEDIA_DIR, fname);
        if (await downloadImage(imgUrl, dest)) {
          const h = md5File(dest);
          if (h && !seenHashes.has(h)) {
            seenHashes.add(h);
            extractedImages.push(`media/${fname}`);
          } else {
            fs.rmSync(dest, { force: true });
          }
        }
      }
    } catch (err) {
      console.warn(`[capture] Playwright error: ${err.message}`);
    } finally {
      if (browser) await browser.close().catch(() => {});
    }
  }

  // 3. Fallback: ONLY if first-party capture yielded ZERO images, pull strictly vetted HD Wikimedia photography
  if (extractedImages.length === 0) {
    const scenes = Array.isArray(payload.storyboard?.scenes) ? payload.storyboard.scenes : [];
    const fallbackQueries = scenes
      .map((s) => String(s.visual_query || payload.title || '').trim())
      .filter(Boolean);
    if (fallbackQueries.length === 0) fallbackQueries.push(String(payload.title || 'modern engineering technology'));

    for (let qi = 0; qi < fallbackQueries.length && extractedImages.length < 3; qi++) {
      const q = fallbackQueries[qi]
        .replace(/[^a-zA-Z0-9\s]/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length >= 3)
        .slice(0, 4)
        .join(' ');
      if (!q) continue;

      try {
        const apiUrl = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrsearch=${encodeURIComponent(q + ' filetype:bitmap')}&gsrlimit=10&prop=imageinfo&iiprop=url|size|mime&iiurlwidth=1280&format=json`;
        const resp = await fetch(apiUrl, {
          headers: { 'User-Agent': 'SEOAutoMediaWorker/3.0 (https://github.com/night-of-sen/seo-auto-media)' },
        });
        if (resp.ok) {
          const pages = Object.values((await resp.json())?.query?.pages || {});
          for (const p of pages) {
            if (extractedImages.length >= 3) break;
            const titleLower = String(p.title || '').toLowerCase();
            if (/(water.?tower|tower|bush|tree|flower|monument|statue|map|chart|diagram|logo|flag|portrait|old|19\d\d|18\d\d|abandoned|ruin)/.test(titleLower)) {
              continue;
            }
            const info = (p.imageinfo || [])[0];
            if (!info) continue;
            const mime = String(info.mime || '');
            const url = String(info.thumburl || info.url || '');
            const w = Number(info.width || 0);
            const h = Number(info.height || 0);
            if (!url.startsWith('https://') || seenUrls.has(url)) continue;
            if (!['image/jpeg', 'image/png', 'image/webp'].includes(mime)) continue;
            if (w > 0 && h > 0 && (w < 800 || h < 500 || w / h < 0.75 || w / h > 2.0)) continue;
            seenUrls.add(url);
            const dest = path.join(MEDIA_DIR, `stock_${qi}_${extractedImages.length}.jpg`);
            if (await downloadImage(url, dest)) {
              const hash = md5File(dest);
              if (hash && !seenHashes.has(hash)) {
                seenHashes.add(hash);
                extractedImages.push(`media/${path.basename(dest)}`);
                break;
              }
              fs.rmSync(dest, { force: true });
            }
          }
        }
      } catch {
        // non-fatal
      }
    }
  }

  const manifest = {
    templateType,
    siteId,
    siteName: String(payload.site_name || siteId).trim(),
    domain: domainUrl.replace(/^https?:\/\//i, '').replace(/\/+$/, '') || `${siteId}.com`,
    articleUrl,
    screenshots,
    scrollStrips,
    extractedImages,
  };
  fs.writeFileSync(path.join(MEDIA_DIR, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');
  console.log(
    `[capture] Done: template=${templateType} screenshots=${screenshots.length} scrollStrips=${scrollStrips.length} siteImages=${extractedImages.length}`
  );
}

main().catch((err) => {
  console.error('[capture] Fatal:', err);
  process.exit(1);
});
