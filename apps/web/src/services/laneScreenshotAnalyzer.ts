import type { LaneArrow, LaneSlot, ProviderId, ProviderLaneObservation } from '@navivote/consensus';

export interface AnalyzedLaneScreenshot {
  observation: ProviderLaneObservation;
  detectedBarBounds: { yStartPct: number; yEndPct: number };
  confidenceNote: string;
}

/**
 * Pure on-device browser <canvas> analyzer (zero REST APIs).
 * Scans the lower navigation lane-bar band (y = 77%..89%) of a Korean nav app screenshot
 * (TMAP / Naver Map / KakaoNavi), divides into N lane columns, and detects recommended lanes
 * by bright-white / magenta-pink / cyan highlight pixel ratios compared to dimmed grey arrows.
 */
export async function analyzeLaneBarScreenshot(
  file: File,
  provider: ProviderId,
  laneCount = 7,
  defaultArrow: LaneArrow = 'STRAIGHT',
): Promise<AnalyzedLaneScreenshot> {
  const bitmapUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('이미지를 불러올 수 없습니다.'));
      el.src = bitmapUrl;
    });

    const sampleW = Math.min(420, Math.max(180, img.naturalWidth));
    const sampleH = Math.round((img.naturalHeight / Math.max(1, img.naturalWidth)) * sampleW);
    const canvas = document.createElement('canvas');
    canvas.width = sampleW;
    canvas.height = sampleH;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D 컨텍스트를 생성하지 못했습니다.');
    ctx.drawImage(img, 0, 0, sampleW, sampleH);

    // Lower lane bar ROI typical of TMAP / Naver Map / KakaoNavi portrait screenshots
    const yStart = Math.floor(sampleH * 0.78);
    const yEnd = Math.floor(sampleH * 0.88);
    const xStart = Math.floor(sampleW * 0.16);
    const xEnd = Math.floor(sampleW * 0.84);
    const roiW = Math.max(10, xEnd - xStart);
    const roiH = Math.max(10, yEnd - yStart);
    const data = ctx.getImageData(xStart, yStart, roiW, roiH).data;

    // Estimate background darkness inside ROI
    let darkPixels = 0;
    const totalPixels = roiW * roiH;
    for (let i = 0; i < data.length; i += 4) {
      const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      if (lum < 90) darkPixels += 1;
    }
    const isDarkBar = darkPixels / Math.max(1, totalPixels) >= 0.45;

    const count = Math.max(2, Math.min(8, laneCount));
    const colW = roiW / count;
    const scores: number[] = [];

    for (let c = 0; c < count; c += 1) {
      const cStart = Math.floor(c * colW + colW * 0.14);
      const cEnd = Math.floor((c + 1) * colW - colW * 0.14);
      let activeCount = 0;
      let colPixels = 0;

      for (let y = 0; y < roiH; y += 1) {
        for (let x = cStart; x < cEnd; x += 1) {
          const idx = (y * roiW + x) * 4;
          const r = data[idx];
          const g = data[idx + 1];
          const b = data[idx + 2];
          const lum = 0.299 * r + 0.587 * g + 0.114 * b;
          const chroma = Math.max(r, g, b) - Math.min(r, g, b);
          const isPinkOrCyan = (r > 180 && b > 100 && chroma > 55) || (b > 170 && g > 130 && chroma > 45);
          const isHighlight = isDarkBar
            ? lum > 175 || isPinkOrCyan
            : lum < 65 || isPinkOrCyan;
          if (isHighlight) activeCount += 1;
          colPixels += 1;
        }
      }
      scores.push(colPixels > 0 ? activeCount / colPixels : 0);
    }

    const maxScore = Math.max(...scores, 0.01);
    const threshold = Math.max(0.03, maxScore * 0.55);

    const lanes: LaneSlot[] = scores.map((score, idx) => {
      const recommended = score >= threshold;
      let arrow: LaneArrow = defaultArrow;
      if (idx === 0) arrow = 'UTURN';
      else if (idx === count - 1) arrow = 'RIGHT';
      else if (idx <= 2 && recommended) arrow = 'LEFT';
      else arrow = 'STRAIGHT';
      return {
        arrows: [arrow],
        recommended,
      };
    });

    return {
      observation: {
        provider,
        observedAt: Date.now(),
        lanes,
        source: 'SCREENSHOT_CANVAS',
      },
      detectedBarBounds: { yStartPct: 78, yEndPct: 88 },
      confidenceNote: `${isDarkBar ? '다크' : '라이트'} 차로 바 분석 완료 (${lanes.filter((l) => l.recommended).length}/${count} 차로 활성 · 탭하여 미세 조정 가능)`,
    };
  } finally {
    URL.revokeObjectURL(bitmapUrl);
  }
}
