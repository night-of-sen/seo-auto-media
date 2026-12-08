import React from 'react';
import { Composition } from 'remotion';
import { SeoShortVideo } from './templates/SeoShortVideo.jsx';

const FPS = 30;

export const RemotionRoot = () => {
  return (
    <Composition
      id="SeoShortVideo"
      component={SeoShortVideo}
      durationInFrames={15 * FPS}
      fps={FPS}
      width={1080}
      height={1920}
      defaultProps={{
        templateType: 'saas-dense',
        siteId: 'globalfacthub',
        siteName: 'Global Fact Hub',
        domain: 'globalfacthub.com',
        title: 'AI Visibility Benchmarks 2026',
        hookHeadline: 'AI VISIBILITY 2026',
        ctaText: 'EXPLORE NOW',
        aspectRatio: '9:16',
        durationSec: 15,
        screenshots: [],
        extractedImages: [],
        factCards: [],
        words: [],
      }}
      calculateMetadata={({ props }) => {
        const safeSec = Math.min(30, Math.max(6, Number(props.durationSec || 15)));
        const isLandscape = props.aspectRatio === '16:9';
        return {
          durationInFrames: Math.round(safeSec * FPS),
          fps: FPS,
          width: isLandscape ? 1920 : 1080,
          height: isLandscape ? 1080 : 1920,
        };
      }}
    />
  );
};
