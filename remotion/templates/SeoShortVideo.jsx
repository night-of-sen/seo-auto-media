import React from 'react';
import {
  AbsoluteFill,
  Audio,
  Img,
  Sequence,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
  spring,
  interpolate,
} from 'remotion';
import { BrowserMockup } from '../components/BrowserMockup.jsx';
import { KineticCaptions } from '../components/KineticCaptions.jsx';

const THEMES = {
  'saas-dense': {
    bg: '#070b14',
    surface: 'rgba(13, 20, 36, 0.82)',
    accent: '#38bdf8',
    accent2: '#6366f1',
    accentText: '#040812',
    badgeLabel: '2026 VERIFIED DATA',
    ctaLabel: 'Read Full Guide',
    gridColor: 'rgba(56, 189, 248, 0.06)',
  },
  'game-arcade': {
    bg: '#080514',
    surface: 'rgba(20, 13, 40, 0.82)',
    accent: '#22d3ee',
    accent2: '#c084fc',
    accentText: '#060412',
    badgeLabel: 'FREE BROWSER PLAY',
    ctaLabel: 'Play Free Now',
    gridColor: 'rgba(192, 132, 252, 0.07)',
  },
  'b2b-industrial': {
    bg: '#0a0d12',
    surface: 'rgba(17, 21, 29, 0.86)',
    accent: '#f59e0b',
    accent2: '#38bdf8',
    accentText: '#0b0f14',
    badgeLabel: 'DIRECT FACTORY SPECS',
    ctaLabel: 'Request a Quote',
    gridColor: 'rgba(245, 158, 11, 0.055)',
  },
};

const SceneFade = ({ durationInFrames, isFirst = false, isLast = false, children }) => {
  const frame = useCurrentFrame();
  const fadeIn = isFirst
    ? 1
    : interpolate(frame, [0, 10], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  const fadeOut = isLast
    ? interpolate(
        frame,
        [Math.max(10, durationInFrames - 10), Math.max(11, durationInFrames)],
        [1, 0.92],
        { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }
      )
    : 1;
  return <AbsoluteFill style={{ opacity: Math.min(fadeIn, fadeOut) }}>{children}</AbsoluteFill>;
};

const FullBleedBackdrop = ({ imageFile, durationInFrames, motion = 'slow_push_in', opacity = 0.72, blurPx = 0 }) => {
  const frame = useCurrentFrame();
  const t = Math.max(1, durationInFrames);
  let transform = '';
  if (motion === 'zoom_out') {
    const sc = interpolate(frame, [0, t], [1.14, 1.03], { extrapolateRight: 'clamp' });
    transform = `scale(${sc})`;
  } else if (motion === 'pan_right' || motion === 'gentle_pan') {
    const tx = interpolate(frame, [0, t], [-2.5, 2.5], { extrapolateRight: 'clamp' });
    transform = `scale(1.12) translateX(${tx}%)`;
  } else if (motion === 'pan_left') {
    const tx = interpolate(frame, [0, t], [2.5, -2.5], { extrapolateRight: 'clamp' });
    transform = `scale(1.12) translateX(${tx}%)`;
  } else {
    const sc = interpolate(frame, [0, t], [1.03, 1.13], { extrapolateRight: 'clamp' });
    transform = `scale(${sc})`;
  }

  return (
    <AbsoluteFill style={{ overflow: 'hidden' }}>
      {imageFile ? (
        <Img
          src={staticFile(imageFile)}
          style={{
            width: '100%',
            height: '100%',
            objectFit: 'cover',
            objectPosition: 'center',
            opacity,
            transform,
            filter: blurPx > 0 ? `blur(${blurPx}px) saturate(1.1) brightness(0.75)` : 'contrast(1.06) saturate(1.08)',
          }}
        />
      ) : null}
    </AbsoluteFill>
  );
};

/* Scene 0: High-Impact Full-Bleed Editorial Hook */
const HookScene = ({ hookHeadline, hookKicker, siteName, domain, bgImage, theme, isLandscape, durationInFrames }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const enter = spring({ frame, fps, config: { damping: 15, stiffness: 150, mass: 0.8 } });
  const barW = interpolate(frame, [6, 26], [0, 140], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });

  const displayHeadline = hookHeadline.length > 68 ? `${hookHeadline.slice(0, 68).replace(/\s+\S*$/, '')}…` : hookHeadline;

  return (
    <SceneFade durationInFrames={durationInFrames} isFirst>
      <FullBleedBackdrop imageFile={bgImage} durationInFrames={durationInFrames} motion="slow_push_in" opacity={0.62} />
      {/* Editorial Dark Vignette Scrim — keeps photo rich while guaranteeing crisp headline readability */}
      <AbsoluteFill
        style={{
          background:
            'linear-gradient(180deg, rgba(7,10,16,0.72) 0%, rgba(7,10,16,0.48) 38%, rgba(7,10,16,0.88) 76%, rgba(7,10,16,0.96) 100%)',
        }}
      />

      <AbsoluteFill
        style={{
          justifyContent: 'center',
          alignItems: isLandscape ? 'flex-start' : 'center',
          textAlign: isLandscape ? 'left' : 'center',
          padding: isLandscape ? '90px 110px 170px' : '180px 68px 340px',
          gap: 28,
        }}
      >
        <div
          style={{
            opacity: enter,
            transform: `translateY(${interpolate(enter, [0, 1], [32, 0])}px)`,
            display: 'inline-flex',
            alignItems: 'center',
            gap: 12,
            background: 'rgba(10, 14, 22, 0.72)',
            backdropFilter: 'blur(12px)',
            border: `1.5px solid ${theme.accent}aa`,
            borderRadius: 999,
            padding: '10px 24px',
            fontFamily: '"Inter", system-ui, sans-serif',
            fontSize: isLandscape ? 20 : 23,
            fontWeight: 700,
            letterSpacing: '0.1em',
            color: theme.accent,
          }}
        >
          <span style={{ width: 9, height: 9, borderRadius: '50%', background: theme.accent }} />
          {hookKicker}
        </div>

        <h1
          style={{
            margin: 0,
            opacity: enter,
            transform: `translateY(${interpolate(enter, [0, 1], [44, 0])}px)`,
            fontFamily: '"Plus Jakarta Sans", "Inter", system-ui, sans-serif',
            fontSize: isLandscape ? 72 : displayHeadline.length > 44 ? 68 : 78,
            fontWeight: 800,
            lineHeight: 1.08,
            letterSpacing: '-0.03em',
            color: '#ffffff',
            textShadow: '0 14px 48px rgba(0,0,0,0.75)',
            maxWidth: isLandscape ? 1280 : 940,
          }}
        >
          {displayHeadline}
        </h1>

        <div
          style={{
            width: barW,
            height: 6,
            borderRadius: 99,
            background: `linear-gradient(90deg, ${theme.accent}, ${theme.accent2})`,
          }}
        />

        <div
          style={{
            opacity: enter,
            fontFamily: '"Inter", system-ui, sans-serif',
            fontSize: isLandscape ? 24 : 26,
            fontWeight: 600,
            color: '#cbd5e1',
            letterSpacing: '0.01em',
          }}
        >
          {siteName} <span style={{ color: theme.accent, margin: '0 8px' }}>·</span> {domain}
        </div>
      </AbsoluteFill>
    </SceneFade>
  );
};

/* Scene 1: Real Uncropped Website Showcase (BrowserMockup + Live Metric Pill) */
const SiteProofScene = ({
  browserImage,
  secondaryBrowserImage,
  bgImage,
  domain,
  scene,
  sceneNumber,
  totalScenes,
  theme,
  isLandscape,
  durationInFrames,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const badgePop = spring({ frame: Math.max(0, frame - 2), fps, config: { damping: 14, stiffness: 170 } });

  return (
    <SceneFade durationInFrames={durationInFrames}>
      <FullBleedBackdrop imageFile={bgImage} durationInFrames={durationInFrames} motion="zoom_out" opacity={0.22} blurPx={18} />
      <AbsoluteFill
        style={{
          background: 'linear-gradient(180deg, rgba(7,10,16,0.88) 0%, rgba(7,10,16,0.58) 50%, rgba(7,10,16,0.92) 100%)',
        }}
      />

      <AbsoluteFill
        style={{
          justifyContent: 'center',
          alignItems: 'center',
          padding: isLandscape ? '76px 70px 150px' : '148px 54px 310px',
          gap: 30,
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 14,
            background: theme.surface,
            border: `1px solid ${theme.accent}66`,
            borderRadius: 999,
            padding: '10px 24px',
            fontFamily: '"Inter", system-ui, sans-serif',
            fontSize: 21,
            fontWeight: 700,
            letterSpacing: '0.07em',
            color: '#f8fafc',
          }}
        >
          <span style={{ width: 10, height: 10, borderRadius: '50%', background: '#22c55e', boxShadow: '0 0 12px #22c55e' }} />
          LIVE ON {domain.toUpperCase()}
          <span style={{ color: '#64748b', fontWeight: 600 }}>|</span>
          <span style={{ color: theme.accent }}>
            0{sceneNumber} / 0{totalScenes}
          </span>
        </div>

        <BrowserMockup
          imageFile={browserImage}
          secondaryImageFile={secondaryBrowserImage}
          domain={domain}
          accentColor={theme.accent}
          isLandscape={isLandscape}
          durationInFrames={durationInFrames}
        />

        {/* Crisp Focal Takeaway Card Under Browser */}
        {(scene.statBadge || scene.caption) && (
          <div
            style={{
              width: isLandscape ? 1160 : 964,
              opacity: badgePop,
              transform: `translateY(${interpolate(badgePop, [0, 1], [32, 0])}px)`,
              background: theme.surface,
              backdropFilter: 'blur(14px)',
              border: `1.5px solid rgba(255,255,255,0.14)`,
              borderLeft: `8px solid ${theme.accent}`,
              borderRadius: 22,
              padding: '26px 32px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 24,
              boxShadow: '0 24px 60px rgba(0,0,0,0.55)',
            }}
          >
            <div style={{ flex: 1 }}>
              {scene.statBadge ? (
                <div
                  style={{
                    fontFamily: '"Plus Jakarta Sans", "Inter", system-ui, sans-serif',
                    fontSize: 42,
                    fontWeight: 800,
                    letterSpacing: '-0.03em',
                    color: theme.accent,
                    marginBottom: 6,
                  }}
                >
                  {scene.statBadge}
                </div>
              ) : null}
              <div
                style={{
                  fontFamily: '"Inter", system-ui, sans-serif',
                  fontSize: 28,
                  fontWeight: 600,
                  color: '#f1f5f9',
                  lineHeight: 1.32,
                }}
              >
                {scene.caption || scene.narration.slice(0, 74)}
              </div>
            </div>
          </div>
        )}
      </AbsoluteFill>
    </SceneFade>
  );
};

/* Middle Scenes: Full-Bleed Editorial Photo + Single Focused Metric Card (never 3 walls of text!) */
const SpotlightScene = ({ scene, sceneNumber, totalScenes, theme, isLandscape, durationInFrames }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const cardEnter = spring({ frame: Math.max(0, frame - 4), fps, config: { damping: 14, stiffness: 150 } });
  const barPct = interpolate(frame, [6, Math.max(24, durationInFrames - 16)], [12, 100], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  const headline = scene.caption || scene.narration.split(/[.?!]/)[0] || 'Verified Data';
  const showDetail = scene.narration && scene.narration.toLowerCase() !== headline.toLowerCase();

  return (
    <SceneFade durationInFrames={durationInFrames}>
      {/* Full-Bleed Cinematic Photography Filling 100% of the Frame */}
      <FullBleedBackdrop
        imageFile={scene.imageFile}
        durationInFrames={durationInFrames}
        motion={scene.cameraMotion || (sceneNumber % 2 === 0 ? 'pan_right' : 'slow_push_in')}
        opacity={0.92}
      />

      {/* Top Subtle Readability Gradient + Strong Bottom Editorial Scrim */}
      <AbsoluteFill
        style={{
          background:
            'linear-gradient(180deg, rgba(7,10,16,0.68) 0%, rgba(7,10,16,0.10) 24%, rgba(7,10,16,0.18) 44%, rgba(7,10,16,0.86) 66%, rgba(7,10,16,0.97) 100%)',
        }}
      />

      {/* Ambient light orb when background image is absent or dim */}
      {!scene.imageFile ? (
        <div
          style={{
            position: 'absolute',
            width: 780,
            height: 780,
            borderRadius: '50%',
            background: `radial-gradient(circle, ${theme.accent}2e 0%, transparent 68%)`,
            top: '18%',
            left: '50%',
            transform: 'translateX(-50%)',
            filter: 'blur(40px)',
          }}
        />
      ) : null}

      {/* Single Focused Frosted Glass Spotlight Card */}
      <AbsoluteFill
        style={{
          justifyContent: scene.imageFile ? 'flex-end' : 'center',
          alignItems: isLandscape ? 'flex-start' : 'stretch',
          padding: isLandscape ? '0 90px 180px' : scene.imageFile ? '0 56px 320px' : '0 56px 140px',
        }}
      >
        <div
          style={{
            width: isLandscape ? 920 : '100%',
            opacity: cardEnter,
            transform: `translateY(${interpolate(cardEnter, [0, 1], [48, 0])}px)`,
            background: theme.surface,
            backdropFilter: 'blur(20px)',
            WebkitBackdropFilter: 'blur(20px)',
            border: '1.5px solid rgba(255, 255, 255, 0.14)',
            borderRadius: 28,
            padding: isLandscape ? '34px 40px' : '38px 38px',
            boxShadow: '0 32px 80px rgba(0, 0, 0, 0.65)',
            display: 'flex',
            flexDirection: 'column',
            gap: 18,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16 }}>
            <span
              style={{
                fontFamily: '"Inter", system-ui, sans-serif',
                fontSize: 20,
                fontWeight: 700,
                letterSpacing: '0.1em',
                color: theme.accent,
                textTransform: 'uppercase',
              }}
            >
              KEY FACT · 0{sceneNumber} / 0{totalScenes}
            </span>
            <div style={{ display: 'flex', gap: 7 }}>
              {Array.from({ length: totalScenes }).map((_, idx) => (
                <div
                  key={idx}
                  style={{
                    width: idx === sceneNumber - 1 ? 28 : 9,
                    height: 9,
                    borderRadius: 99,
                    background: idx === sceneNumber - 1 ? theme.accent : 'rgba(255,255,255,0.22)',
                  }}
                />
              ))}
            </div>
          </div>

          {scene.statBadge ? (
            <div
              style={{
                fontFamily: '"Plus Jakarta Sans", "Inter", system-ui, sans-serif',
                fontSize: isLandscape ? 64 : 74,
                fontWeight: 800,
                lineHeight: 1.02,
                letterSpacing: '-0.035em',
                color: '#ffffff',
                textShadow: `0 0 36px ${theme.accent}44`,
              }}
            >
              {scene.statBadge}
            </div>
          ) : null}

          <div
            style={{
              fontFamily: '"Plus Jakarta Sans", "Inter", system-ui, sans-serif',
              fontSize: scene.statBadge ? 34 : 44,
              fontWeight: 700,
              lineHeight: 1.2,
              letterSpacing: '-0.02em',
              color: scene.statBadge ? theme.accent : '#ffffff',
            }}
          >
            {headline}
          </div>

          {showDetail ? (
            <div
              style={{
                fontFamily: '"Inter", system-ui, sans-serif',
                fontSize: 26,
                fontWeight: 500,
                lineHeight: 1.38,
                color: '#cbd5e1',
              }}
            >
              {scene.narration.length > 125 ? `${scene.narration.slice(0, 125).replace(/\s+\S*$/, '')}…` : scene.narration}
            </div>
          ) : null}

          <div style={{ marginTop: 4, height: 6, borderRadius: 99, background: 'rgba(255,255,255,0.12)', overflow: 'hidden' }}>
            <div
              style={{
                width: `${barPct}%`,
                height: '100%',
                borderRadius: 99,
                background: `linear-gradient(90deg, ${theme.accent}, ${theme.accent2})`,
              }}
            />
          </div>
        </div>
      </AbsoluteFill>
    </SceneFade>
  );
};

/* Final Scene: Brand Authority Outro with Clean 2-4 Word CTA & Verified Trust Chips */
const OutroScene = ({ siteName, domain, ctaLabel, trustChips, bgImage, theme, isLandscape, durationInFrames }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const pop = spring({ frame, fps, config: { damping: 14, stiffness: 145 } });
  const pulse = 1 + Math.sin(frame / 6) * 0.025;
  const monogram = String(siteName || domain || 'G').trim().slice(0, 1).toUpperCase();

  return (
    <SceneFade durationInFrames={durationInFrames} isLast>
      <FullBleedBackdrop imageFile={bgImage} durationInFrames={durationInFrames} motion="zoom_out" opacity={0.34} blurPx={14} />
      <AbsoluteFill
        style={{
          background:
            'radial-gradient(circle at 50% 42%, rgba(15,23,42,0.55) 0%, rgba(7,10,16,0.92) 72%, rgba(7,10,16,0.98) 100%)',
        }}
      />

      <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center', padding: isLandscape ? '60px 100px 140px' : '120px 60px 300px' }}>
        <div
          style={{
            opacity: pop,
            transform: `scale(${interpolate(pop, [0, 1], [0.92, 1])})`,
            width: isLandscape ? 820 : '100%',
            background: theme.surface,
            backdropFilter: 'blur(24px)',
            WebkitBackdropFilter: 'blur(24px)',
            border: '1.5px solid rgba(255,255,255,0.14)',
            borderRadius: 34,
            padding: isLandscape ? '48px 56px' : '58px 46px',
            boxShadow: `0 40px 100px rgba(0,0,0,0.7), 0 0 60px ${theme.accent}1f`,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            textAlign: 'center',
            gap: 28,
          }}
        >
          <div
            style={{
              width: 96,
              height: 96,
              borderRadius: 28,
              background: `linear-gradient(135deg, ${theme.accent}, ${theme.accent2})`,
              color: theme.accentText,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontFamily: '"Plus Jakarta Sans", system-ui, sans-serif',
              fontSize: 48,
              fontWeight: 800,
              boxShadow: `0 18px 44px ${theme.accent}55`,
            }}
          >
            {monogram}
          </div>

          <div
            style={{
              fontFamily: '"Plus Jakarta Sans", "Inter", system-ui, sans-serif',
              fontSize: isLandscape ? 52 : 56,
              fontWeight: 800,
              letterSpacing: '-0.03em',
              color: '#ffffff',
              lineHeight: 1.1,
            }}
          >
            {siteName}
          </div>

          {trustChips.length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 12 }}>
              {trustChips.map((chip) => (
                <div
                  key={chip}
                  style={{
                    background: 'rgba(255,255,255,0.08)',
                    border: '1px solid rgba(255,255,255,0.16)',
                    color: '#e2e8f0',
                    borderRadius: 999,
                    padding: '9px 20px',
                    fontFamily: '"Inter", system-ui, sans-serif',
                    fontSize: 21,
                    fontWeight: 600,
                  }}
                >
                  ✓ {chip}
                </div>
              ))}
            </div>
          )}

          <div
            style={{
              marginTop: 6,
              background: `linear-gradient(135deg, ${theme.accent}, ${theme.accent2})`,
              color: theme.accentText,
              borderRadius: 999,
              padding: '22px 52px',
              fontFamily: '"Plus Jakarta Sans", "Inter", system-ui, sans-serif',
              fontSize: 34,
              fontWeight: 800,
              letterSpacing: '-0.01em',
              transform: `scale(${pulse})`,
              boxShadow: `0 20px 54px ${theme.accent}55`,
            }}
          >
            {ctaLabel} →
          </div>

          <div
            style={{
              fontFamily: '"Inter", system-ui, sans-serif',
              fontSize: 26,
              fontWeight: 600,
              color: theme.accent,
              letterSpacing: '0.01em',
            }}
          >
            https://{domain}
          </div>
        </div>
      </AbsoluteFill>
    </SceneFade>
  );
};

export const SeoShortVideo = (props) => {
  const frame = useCurrentFrame();
  const { durationInFrames, fps, width, height } = useVideoConfig();
  const isLandscape = width > height;
  const theme = THEMES[props.templateType] || THEMES['saas-dense'];

  const scenes = Array.isArray(props.scenes) && props.scenes.length > 0
    ? props.scenes
    : [
        {
          index: 0,
          startSec: 0,
          endSec: props.durationSec || 15,
          narration: props.title || props.siteName,
          caption: props.hookHeadline || props.title,
          statBadge: '',
          imageFile: (props.extractedImages || props.screenshots || [])[0] || null,
        },
      ];

  const totalScenes = scenes.length;
  const imgPool = props.extractedImages || [];
  const shotPool = props.screenshots || [];
  const heroBg = imgPool[0] || shotPool[0] || null;
  const browserImage = shotPool[0] || heroBg;
  const secondaryBrowserImage = shotPool.length > 1 ? shotPool[1] : null;
  const progressPct = Math.min(100, (frame / Math.max(1, durationInFrames - 1)) * 100);

  return (
    <AbsoluteFill
      style={{
        background: theme.bg,
        backgroundImage: `linear-gradient(${theme.gridColor} 1px, transparent 1px), linear-gradient(90deg, ${theme.gridColor} 1px, transparent 1px)`,
        backgroundSize: '72px 72px',
        overflow: 'hidden',
      }}
    >
      {/* Frame-Accurate Scene Timeline Synced 1:1 to Real Edge-TTS Audio Slices (with seamless 10-frame overlap) */}
      {scenes.map((sc, idx) => {
        const fromFrame = Math.max(0, Math.round(Number(sc.startSec || 0) * fps));
        const endFrame =
          idx === totalScenes - 1
            ? durationInFrames
            : Math.min(durationInFrames, Math.max(fromFrame + 18, Math.round(Number(sc.endSec || 0) * fps)));
        const overlap = idx === totalScenes - 1 ? 0 : Math.min(10, Math.max(0, durationInFrames - endFrame));
        const durFrames = Math.max(18, endFrame + overlap - fromFrame);
        const spotlightImg =
          imgPool.length > 1
            ? imgPool[(idx - 1) % imgPool.length]
            : (imgPool[0] || shotPool[1] || shotPool[0] || null);

        return (
          <Sequence key={idx} from={fromFrame} durationInFrames={durFrames}>
            {idx === 0 ? (
              <HookScene
                hookHeadline={props.hookHeadline || props.title}
                hookKicker={props.hookKicker || theme.badgeLabel}
                siteName={props.siteName}
                domain={props.domain}
                bgImage={heroBg}
                theme={theme}
                isLandscape={isLandscape}
                durationInFrames={durFrames}
              />
            ) : idx === totalScenes - 1 && totalScenes >= 2 ? (
              <OutroScene
                siteName={props.siteName}
                domain={props.domain}
                ctaLabel={props.ctaLabel || theme.ctaLabel}
                trustChips={props.trustChips || []}
                bgImage={imgPool[imgPool.length - 1] || shotPool[shotPool.length - 1] || heroBg}
                theme={theme}
                isLandscape={isLandscape}
                durationInFrames={durFrames}
              />
            ) : idx === 1 && browserImage ? (
              <SiteProofScene
                browserImage={browserImage}
                secondaryBrowserImage={secondaryBrowserImage}
                bgImage={heroBg}
                domain={props.domain}
                scene={sc}
                sceneNumber={idx + 1}
                totalScenes={totalScenes}
                theme={theme}
                isLandscape={isLandscape}
                durationInFrames={durFrames}
              />
            ) : (
              <SpotlightScene
                scene={{ ...sc, imageFile: spotlightImg }}
                sceneNumber={idx + 1}
                totalScenes={totalScenes}
                theme={theme}
                isLandscape={isLandscape}
                durationInFrames={durFrames}
              />
            )}
          </Sequence>
        );
      })}

      {/* Ultra-Thin Modern Top Progress Bar */}
      <div style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 6, background: 'rgba(255,255,255,0.14)', zIndex: 60 }}>
        <div
          style={{
            height: '100%',
            width: `${progressPct}%`,
            background: `linear-gradient(90deg, ${theme.accent}, ${theme.accent2})`,
          }}
        />
      </div>

      {/* Minimalist Top Brand Corner Mark */}
      <div
        style={{
          position: 'absolute',
          top: 32,
          left: 48,
          right: 48,
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          zIndex: 55,
        }}
      >
        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 10,
            background: 'rgba(8, 12, 22, 0.56)',
            backdropFilter: 'blur(10px)',
            border: '1px solid rgba(255,255,255,0.12)',
            borderRadius: 999,
            padding: '8px 18px',
          }}
        >
          <span style={{ width: 8, height: 8, borderRadius: '50%', background: theme.accent }} />
          <span
            style={{
              fontFamily: '"Plus Jakarta Sans", "Inter", system-ui, sans-serif',
              fontSize: 20,
              fontWeight: 800,
              color: '#f8fafc',
              letterSpacing: '0.03em',
            }}
          >
            {String(props.siteName || props.siteId || 'BRAND').toUpperCase()}
          </span>
        </div>

        <span
          style={{
            fontFamily: '"Inter", system-ui, sans-serif',
            fontSize: 20,
            fontWeight: 600,
            color: 'rgba(241, 245, 249, 0.8)',
            textShadow: '0 2px 10px rgba(0,0,0,0.7)',
          }}
        >
          {props.domain}
        </span>
      </div>

      {/* Sentence-Aware High-Contrast Kinetic Captions */}
      <KineticCaptions words={props.words} accentColor={theme.accent} isLandscape={isLandscape} />

      {/* Mastered Voiceover + Ducked Studio Ambient Pad + Transition SFX */}
      <Audio src={staticFile('media/voiceover.mp3')} />
    </AbsoluteFill>
  );
};
