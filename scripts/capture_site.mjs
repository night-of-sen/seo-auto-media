#!/usr/bin/env node
/**
 * 100% First-Party Site Capture via Playwright (Zero external random stock photos!).
 * - Downloads any user-provided reference_image_urls / broll_urls.
 * - Visits target site's real article_url and/or domain homepage.
 * - Captures crisp high-DPI screenshots (hero + scrolled showcase).
 * - Extracts real high-res product / game / article images directly from the site's DOM.
 * - Writes remotion/public/media/manifest.json + /tmp/seo-render/props.json.
 */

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
    if (buf.length < 6000) return false;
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
      if (await btn.isVisible({ timeout: 500 })) {
        await btn.click({ timeout: 500 }).catch(() => {});
      }
    } catch {
      // ignore
    }
  }
}

async function main() {
  const payload = JSON.parse(Buffer.from(process.env.RENDER_PAYLOAD_B64, 'base64').toString('utf8'));
  const siteId = String(payload.site_id || process.env.RENDER_SITE_ID || 'brand').trim();
  const domainUrl = safeUrl(payload.domain) || (siteId === 'synthplay' ? 'https://synthplay.games' : siteId === 'globalfacthub' ? 'https://globalfacthub.com' : '');
  const articleUrl = safeUrl(payload.article_url);
  const templateType = inferTemplateType(payload);

  const screenshots = [];
  const extractedImages = [];

  // 1. Download user-provided reference images or broll image URLs first
  const userMedia = [
    ...(Array.isArray(payload.reference_image_urls) ? payload.reference_image_urls : []),
    ...(Array.isArray(payload.broll_urls) ? payload.broll_urls : []),
  ]
    .map((u) => String(u || '').trim())
    .filter((u) => /^https?:\/\//i.test(u));

  for (let i = 0; i < Math.min(4, userMedia.length); i++) {
    const fname = `user_${i}.jpg`;
    const ok = await downloadImage(userMedia[i], path.join(MEDIA_DIR, fname));
    if (ok) extractedImages.push(`media/${fname}`);
  }

  // 2. Launch Playwright to capture REAL pages & REAL high-res images from target website
  const urlsToVisit = [];
  if (articleUrl) urlsToVisit.push({ url: articleUrl, tag: 'article' });
  if (domainUrl && domainUrl !== articleUrl) urlsToVisit.push({ url: domainUrl, tag: 'home' });

  if (urlsToVisit.length > 0) {
    let browser;
    try {
      browser = await chromium.launch({ headless: true, args: ['--no-sandbox', '--disable-setuid-sandbox'] });
      const context = await browser.newContext({
        viewport: { width: 1280, height: 1800 },
        deviceScaleFactor: 1.5,
        userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      });
      const page = await context.newPage();

      const candidateImgUrls = new Set();

      for (const target of urlsToVisit) {
        try {
          console.log(`[capture] Visiting ${target.tag}: ${target.url}`);
          await page.goto(target.url, { waitUntil: 'domcontentloaded', timeout: 22_000 });
          await page.waitForTimeout(2200);
          await dismissPopups(page);
          await page.waitForTimeout(500);

          // Capture crisp top hero screenshot
          const heroFile = `site_${target.tag}_hero.jpg`;
          await page.screenshot({
            path: path.join(MEDIA_DIR, heroFile),
            type: 'jpeg',
            quality: 88,
            clip: { x: 0, y: 0, width: 1280, height: 1400 },
          });
          screenshots.push(`media/${heroFile}`);

          // Scroll down smoothly and capture mid-page showcase (game cards / data tables / factory gallery)
          await page.evaluate(() => window.scrollBy(0, 720));
          await page.waitForTimeout(900);
          const scrollFile = `site_${target.tag}_scroll.jpg`;
          await page.screenshot({
            path: path.join(MEDIA_DIR, scrollFile),
            type: 'jpeg',
            quality: 88,
            clip: { x: 0, y: 0, width: 1280, height: 1400 },
          });
          screenshots.push(`media/${scrollFile}`);

          // Extract genuine high-res images directly from this site's DOM
          const domImgs = await page.evaluate(() => {
            const imgs = Array.from(document.querySelectorAll('img'));
            const results = [];
            for (const img of imgs) {
              const src = img.currentSrc || img.src || '';
              if (!src || !src.startsWith('http')) continue;
              const lower = src.toLowerCase();
              if (
                lower.includes('logo') ||
                lower.includes('icon') ||
                lower.includes('avatar') ||
                lower.includes('gravatar') ||
                lower.includes('sprite') ||
                lower.endsWith('.svg') ||
                lower.includes('badge') ||
                lower.includes('emoji')
              ) {
                continue;
              }
              const w = img.naturalWidth || img.width || 0;
              const h = img.naturalHeight || img.height || 0;
              if (w >= 380 && h >= 220) {
                results.push({ src, area: w * h });
              }
            }
            return results
              .sort((a, b) => b.area - a.area)
              .slice(0, 8)
              .map((x) => x.src);
          });

          for (const u of domImgs) candidateImgUrls.add(u);
        } catch (err) {
          console.warn(`[capture] Failed ${target.url}: ${err.message}`);
        }
      }

      // Download top real site images locally
      let idx = 0;
      for (const imgUrl of candidateImgUrls) {
        if (extractedImages.length >= 4) break;
        const fname = `dom_${idx++}.jpg`;
        const ok = await downloadImage(imgUrl, path.join(MEDIA_DIR, fname));
        if (ok) extractedImages.push(`media/${fname}`);
      }
    } catch (err) {
      console.warn(`[capture] Playwright error: ${err.message}`);
    } finally {
      if (browser) await browser.close().catch(() => {});
    }
  }

  // Read audio_meta.json if already generated (or compute later)
  const manifest = {
    templateType,
    siteId,
    siteName: String(payload.site_name || siteId).trim(),
    domain: domainUrl.replace(/^https?:\/\//i, '').replace(/\/+$/, '') || `${siteId}.com`,
    articleUrl,
    screenshots,
    extractedImages,
  };
  fs.writeFileSync(path.join(MEDIA_DIR, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');
  console.log(`[capture] Done: template=${templateType} screenshots=${screenshots.length} siteImages=${extractedImages.length}`);
}

main().catch((err) => {
  console.error('[capture] Fatal:', err);
  process.exit(1);
});
