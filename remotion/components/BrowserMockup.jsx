import React from 'react';
import { Img, staticFile, useCurrentFrame, useVideoConfig, spring, interpolate } from 'remotion';

/**
 * Uncropped Apple-style macOS Browser Showcase Frame (v3):
 * - Matches capture_site.mjs 1440x900 (16:10) aspect ratio -> ZERO horizontal clipping!
 * - Smoothly pans down real tall scroll strips (1440x2100) so the website feels alive.
 */
export const BrowserMockup = ({
  imageFile,
  isScrollStrip = false,
  domain = 'example.com',
  accentColor = '#38bdf8',
  isLandscape = false,
  durationInFrames = 150,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const enter = spring({
    frame,
    fps,
    config: { damping: 16, stiffness: 130, mass: 0.85 },
  });

  const translateY = interpolate(enter, [0, 1], [68, 0]);
  const scale = interpolate(enter, [0, 1], [0.94, 1]);

  // Exact 16:10 inner viewport matching 1440x900 capture -> zero left/right crop!
  const frameW = isLandscape ? 1160 : 964;
  const chromeH = 54;
  const viewportH = Math.round(frameW * (900 / 1440)); // 602px portrait / 725px landscape

  const panProgress = interpolate(frame, [12, Math.max(20, durationInFrames - 10)], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  return (
    <div
      style={{
        width: frameW,
        borderRadius: 24,
        overflow: 'hidden',
        background: '#0f172a',
        border: '1.5px solid rgba(255, 255, 255, 0.16)',
        boxShadow: `0 40px 100px rgba(0,0,0,0.68), 0 0 0 1px ${accentColor}22, 0 0 60px ${accentColor}1c`,
        transform: `translateY(${translateY}px) scale(${scale})`,
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      {/* Frosted macOS Top Chrome */}
      <div
        style={{
          height: chromeH,
          background: 'linear-gradient(180deg, rgba(30,41,59,0.98) 0%, rgba(15,23,42,0.98) 100%)',
          borderBottom: '1px solid rgba(255, 255, 255, 0.08)',
          display: 'flex',
          alignItems: 'center',
          padding: '0 20px',
          gap: 12,
          flexShrink: 0,
        }}
      >
        <div style={{ display: 'flex', gap: 8 }}>
          <div style={{ width: 12, height: 12, borderRadius: '50%', background: '#ff5f57' }} />
          <div style={{ width: 12, height: 12, borderRadius: '50%', background: '#febc2e' }} />
          <div style={{ width: 12, height: 12, borderRadius: '50%', background: '#28c840' }} />
        </div>
        <div
          style={{
            flex: 1,
            marginLeft: 10,
            background: 'rgba(2, 6, 23, 0.7)',
            border: '1px solid rgba(255, 255, 255, 0.09)',
            borderRadius: 8,
            padding: '5px 14px',
            color: '#cbd5e1',
            fontFamily: '"Inter", system-ui, sans-serif',
            fontSize: 19,
            fontWeight: 500,
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            overflow: 'hidden',
            whiteSpace: 'nowrap',
            textOverflow: 'ellipsis',
          }}
        >
          <span style={{ color: '#22c55e', fontSize: 14 }}>●</span>
          <span>https://{domain}</span>
        </div>
      </div>

      {/* Exact 16:10 Viewport — Full-Width Uncropped Capture */}
      <div
        style={{
          width: '100%',
          height: viewportH,
          overflow: 'hidden',
          position: 'relative',
          background: '#0b1220',
        }}
      >
        {imageFile ? (
          <Img
            src={staticFile(imageFile)}
            style={
              isScrollStrip
                ? {
                    width: '100%',
                    height: 'auto',
                    display: 'block',
                    transform: `translateY(${interpolate(panProgress, [0, 1], [0, -34])}%)`,
                  }
                : {
                    width: '100%',
                    height: '100%',
                    objectFit: 'contain',
                    objectPosition: 'top center',
                    display: 'block',
                    transform: `scale(${interpolate(panProgress, [0, 1], [1.0, 1.04])})`,
                  }
            }
          />
        ) : null}
        {/* Crisp glass sheen */}
        <div
          style={{
            position: 'absolute',
            inset: 0,
            background: 'linear-gradient(135deg, rgba(255,255,255,0.06) 0%, transparent 38%)',
            pointerEvents: 'none',
          }}
        />
      </div>
    </div>
  );
};
