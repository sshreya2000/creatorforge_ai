import fs from 'fs';
import path from 'path';
import { Resvg } from '@resvg/resvg-js';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** One transparent PNG per on-screen label, stacked near the top of the frame. */
export function writeLabelPngs(dir: string, labels: string[], width: number, height: number): string[] {
  const size = Math.round(Math.min(width, height) * 0.042);
  return labels.slice(0, 3).map((label, i) => {
    const text = label.slice(0, 32);
    const boxW = Math.min(width * 0.9, text.length * size * 0.6 + size * 2);
    const y = height * 0.07 + i * size * 2.4;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
      <rect x="${(width - boxW) / 2}" y="${y}" width="${boxW}" height="${size * 2}" rx="${size * 0.5}" fill="#0B1020" fill-opacity="0.82"/>
      <text x="${width / 2}" y="${y + size * 1.35}" text-anchor="middle" font-family="Noto Sans" font-weight="700" font-size="${size}" fill="#FFFFFF">${esc(text)}</text>
    </svg>`;
    const file = path.join(dir, `label_${i}.png`);
    fs.writeFileSync(file, new Resvg(svg, { font: { loadSystemFonts: true, defaultFontFamily: 'Noto Sans' } }).render().asPng());
    return file;
  });
}
