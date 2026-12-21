import type {
  DiagramNode,
  StoryboardScene,
  VisualStyle,
} from '../../src/types/studio';

function esc(value: string | undefined | null): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function clamp(v: number, min = 0, max = 1): number {
  return Math.max(min, Math.min(max, v));
}

function easeOutCubic(t: number): number {
  const c = clamp(t);
  return 1 - Math.pow(1 - c, 3);
}

function wrapText(text: string, maxChars: number, maxLines = 3): string[] {
  const words = text.replace(/\s+/g, ' ').trim().split(' ');
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    if ((current + ' ' + word).trim().length > maxChars && current) {
      lines.push(current.trim());
      current = word;
      if (lines.length >= maxLines) break;
    } else {
      current = (current + ' ' + word).trim();
    }
  }
  if (current && lines.length < maxLines) lines.push(current.trim());
  return lines;
}

interface Palette {
  bg: string;
  bgAlt: string;
  surface: string;
  surfaceElevated: string;
  border: string;
  text: string;
  muted: string;
  accent: string;
  accentSoft: string;
  success: string;
  warning: string;
  danger: string;
  grid: string;
}

function getPalette(style: VisualStyle): Palette {
  switch (style) {
    case 'Blueprint Architecture':
      return {
        bg: '#081224',
        bgAlt: '#0E1C36',
        surface: '#0F1F3D',
        surfaceElevated: '#152A52',
        border: '#25427A',
        text: '#EDF3FF',
        muted: '#8DA9D4',
        accent: '#38BDF8',
        accentSoft: 'rgba(56,189,248,0.14)',
        success: '#34D399',
        warning: '#FBBF24',
        danger: '#F87171',
        grid: 'rgba(56,189,248,0.08)',
      };
    case 'Code Walkthrough Focus':
      return {
        bg: '#0C1017',
        bgAlt: '#111824',
        surface: '#141B26',
        surfaceElevated: '#1B2433',
        border: '#2A364C',
        text: '#E6EDF3',
        muted: '#8B949E',
        accent: '#60A5FA',
        accentSoft: 'rgba(96,165,250,0.16)',
        success: '#3FB950',
        warning: '#D29922',
        danger: '#F85149',
        grid: 'rgba(139,148,158,0.06)',
      };
    case 'High-Contrast Editorial':
      return {
        bg: '#0A0B0E',
        bgAlt: '#12141A',
        surface: '#161922',
        surfaceElevated: '#1F2430',
        border: '#323A4A',
        text: '#F8FAFC',
        muted: '#9AA4B5',
        accent: '#F59E0B',
        accentSoft: 'rgba(245,158,11,0.14)',
        success: '#22C55E',
        warning: '#FBBF24',
        danger: '#EF4444',
        grid: 'rgba(255,255,255,0.04)',
      };
    default:
      return {
        bg: '#0B0F17',
        bgAlt: '#111827',
        surface: '#131B2A',
        surfaceElevated: '#1A2438',
        border: '#26344E',
        text: '#E6ECF5',
        muted: '#94A3B8',
        accent: '#3B82F6',
        accentSoft: 'rgba(59,130,246,0.16)',
        success: '#22C55E',
        warning: '#F59E0B',
        danger: '#EF4444',
        grid: 'rgba(148,163,184,0.06)',
      };
  }
}

const ROLE_COLORS: Record<DiagramNode['role'], { stroke: string; bg: string; label: string }> = {
  client: { stroke: '#60A5FA', bg: '#10203B', label: 'CLIENT' },
  gateway: { stroke: '#38BDF8', bg: '#0E263B', label: 'GATEWAY' },
  service: { stroke: '#818CF8', bg: '#191D3E', label: 'SERVICE' },
  cache: { stroke: '#F87171', bg: '#32161E', label: 'CACHE' },
  database: { stroke: '#34D399', bg: '#0F2B24', label: 'DATABASE' },
  queue: { stroke: '#FBBF24', bg: '#33270F', label: 'QUEUE' },
  ai: { stroke: '#A78BFA', bg: '#21183D', label: 'AI MODEL' },
  external: { stroke: '#94A3B8', bg: '#1B2230', label: 'EXTERNAL' },
};

function tokenizeCodeLine(line: string, p: Palette): Array<{ text: string; color: string }> {
  const trimmed = line.trimStart();
  if (trimmed.startsWith('//') || trimmed.startsWith('#') || trimmed.startsWith('--')) {
    return [{ text: line, color: '#64748B' }];
  }
  const regex = /(@\w+|"[^"]*"|'[^']*'|\b(?:class|interface|public|private|final|return|new|void|var|true|false|null|import|package|async|await|const|let|function|SELECT|FROM|WHERE|INSERT|UPDATE|JOIN|GROUP|BY|enabled|virtual|threads|spring)\b|\b\d+\b)/g;
  const tokens: Array<{ text: string; color: string }> = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(line)) !== null) {
    if (match.index > lastIndex) {
      tokens.push({ text: line.slice(lastIndex, match.index), color: p.text });
    }
    const tok = match[0];
    let color = p.text;
    if (tok.startsWith('@')) color = '#FBBF24';
    else if (tok.startsWith('"') || tok.startsWith("'")) color = '#34D399';
    else if (/^\d+$/.test(tok)) color = '#F472B6';
    else color = '#60A5FA';
    tokens.push({ text: tok, color });
    lastIndex = match.index + tok.length;
  }
  if (lastIndex < line.length) {
    tokens.push({ text: line.slice(lastIndex), color: p.text });
  }
  return tokens;
}

export interface RenderSvgOptions {
  scene: StoryboardScene;
  width: number;
  height: number;
  visualStyle: VisualStyle;
  progress: number; // 0..1 across scene duration
  sceneNumber: number;
  totalScenes: number;
  projectTitle: string;
}

export function buildSceneSvg(opts: RenderSvgOptions): string {
  const { scene, width, height, visualStyle, progress, sceneNumber, totalScenes, projectTitle } = opts;
  const p = getPalette(visualStyle);
  const isVertical = height > width;
  const isSquare = width === height;
  const padX = isVertical ? 76 : isSquare ? 72 : 96;
  const headerY = isVertical ? 96 : 64;
  const titleFontSize = isVertical ? 54 : isSquare ? 44 : 46;
  const contentTop = isVertical ? 270 : 185;
  const contentBottom = height - (isVertical ? 320 : 180);
  const contentH = contentBottom - contentTop;
  const contentW = width - padX * 2;
  const introAlpha = easeOutCubic(progress * 4.5);

  // Subtle background grid
  const gridSize = 64;
  let bodyContent = '';

  const renderHeader = () => {
    const titleLines = wrapText(scene.title, isVertical ? 28 : 48, 2);
    const barW = Math.round(((sceneNumber - 1 + clamp(progress)) / Math.max(1, totalScenes)) * contentW);
    return `
      <g opacity="${introAlpha.toFixed(3)}">
        <text x="${padX}" y="${headerY}" font-family="JetBrains Mono, monospace" font-size="${isVertical ? 24 : 20}" fill="${p.muted}" letter-spacing="1.2">${esc(`SCENE ${String(sceneNumber).padStart(2, '0')} / ${String(totalScenes).padStart(2, '0')}  ·  ${projectTitle.slice(0, 42)}`)}</text>
        <rect x="${padX}" y="${headerY + 18}" width="${contentW}" height="3" rx="2" fill="${p.border}"/>
        <rect x="${padX}" y="${headerY + 18}" width="${Math.max(24, barW)}" height="3" rx="2" fill="${p.accent}"/>
        ${titleLines
          .map(
            (ln, i) =>
              `<text x="${padX}" y="${headerY + (isVertical ? 82 : 74) + i * (titleFontSize + 8)}" font-family="Noto Sans, sans-serif" font-weight="700" font-size="${titleFontSize}" fill="${p.text}">${esc(ln)}</text>`
          )
          .join('')}
      </g>
    `;
  };

  if (scene.visualType === 'title_intro') {
    const headLines = wrapText(scene.title, isVertical ? 18 : 28, 3);
    const headSize = isVertical ? 82 : 86;
    const blockY = isVertical ? height * 0.31 : height * 0.33;
    const accentW = Math.round(140 * easeOutCubic(progress * 2.5));
    const subOpacity = easeOutCubic((progress - 0.12) * 3);
    const tags = scene.onScreenText?.slice(0, 3) ?? [];
    bodyContent = `
      <g>
        <rect x="${padX}" y="${blockY - 76}" width="${accentW}" height="6" rx="3" fill="${p.accent}"/>
        <text x="${padX}" y="${blockY - 98}" font-family="JetBrains Mono, monospace" font-size="${isVertical ? 26 : 22}" fill="${p.accent}" letter-spacing="1.5">CREATORFORGE AI · TECHNICAL EXPLAINER</text>
        ${headLines
          .map((ln, idx) => {
            const dy = Math.round((1 - easeOutCubic(progress * 3 - idx * 0.2)) * 28);
            const op = easeOutCubic(progress * 3 - idx * 0.2);
            return `<text x="${padX}" y="${blockY + idx * (headSize + 14) + dy}" opacity="${op.toFixed(3)}" font-family="Noto Sans, sans-serif" font-weight="800" font-size="${headSize}" fill="${p.text}">${esc(ln)}</text>`;
          })
          .join('')}
        <g opacity="${subOpacity.toFixed(3)}">
          ${tags
            .map((tag, idx) => {
              const yPos = blockY + headLines.length * (headSize + 14) + 38 + idx * (isVertical ? 56 : 48);
              return `
                <rect x="${padX}" y="${yPos - 26}" width="10" height="10" rx="2" fill="${idx === 0 ? p.accent : p.success}"/>
                <text x="${padX + 26}" y="${yPos - 14}" font-family="Noto Sans, sans-serif" font-size="${isVertical ? 34 : 30}" fill="${p.muted}">${esc(tag)}</text>
              `;
            })
            .join('')}
        </g>
      </g>
    `;
  } else if (scene.visualType === 'code_walkthrough' && scene.codeBlock) {
    const codeLines = scene.codeBlock.code.split('\n').slice(0, 18);
    const lineH = isVertical ? 46 : Math.min(44, Math.floor((contentH - 96) / Math.max(codeLines.length, 6)));
    const codeFontSize = isVertical ? 25 : Math.min(24, Math.max(17, Math.floor(lineH * 0.58)));
    const boxY = contentTop + 12;
    const boxH = Math.min(contentH - 20, Math.max(320, codeLines.length * lineH + 92));
    const visibleLines = Math.max(1, Math.ceil(codeLines.length * clamp(progress * 1.65)));
    const hlSet = new Set(scene.codeBlock.highlightLines || []);
    const activeHlIdx = Math.floor(clamp((progress - 0.35) * 1.55) * Math.max(1, scene.codeBlock.highlightLines.length));
    const activeLineNum = scene.codeBlock.highlightLines[activeHlIdx];

    bodyContent = `
      ${renderHeader()}
      <g>
        <rect x="${padX}" y="${boxY}" width="${contentW}" height="${boxH}" rx="16" fill="${p.surface}" stroke="${p.border}" stroke-width="2"/>
        <rect x="${padX}" y="${boxY}" width="${contentW}" height="52" rx="16" fill="${p.surfaceElevated}"/>
        <rect x="${padX}" y="${boxY + 34}" width="${contentW}" height="18" fill="${p.surfaceElevated}"/>
        <circle cx="${padX + 28}" cy="${boxY + 26}" r="7" fill="#F87171"/>
        <circle cx="${padX + 52}" cy="${boxY + 26}" r="7" fill="#FBBF24"/>
        <circle cx="${padX + 76}" cy="${boxY + 26}" r="7" fill="#34D399"/>
        <text x="${padX + 106}" y="${boxY + 32}" font-family="JetBrains Mono, monospace" font-size="20" fill="${p.muted}">${esc(scene.codeBlock.filename || `${scene.codeBlock.language} snippet`)}</text>
        ${codeLines
          .slice(0, visibleLines)
          .map((line, i) => {
            const lineNum = i + 1;
            const y = boxY + 84 + i * lineH;
            const isHighlighted = hlSet.has(lineNum) && progress > 0.25;
            const isPrimaryFocus = lineNum === activeLineNum && progress > 0.35;
            const tokens = tokenizeCodeLine(line, p);
            let tspan = '';
            for (const tok of tokens) {
              tspan += `<tspan fill="${tok.color}">${esc(tok.text)}</tspan>`;
            }
            const annotation = scene.codeBlock?.annotations?.find((a) => a.line === lineNum);
            return `
              ${isHighlighted ? `<rect x="${padX + 10}" y="${y - lineH + 14}" width="${contentW - 20}" height="${lineH}" rx="6" fill="${isPrimaryFocus ? 'rgba(59,130,246,0.22)' : 'rgba(59,130,246,0.10)'}" stroke="${isPrimaryFocus ? p.accent : 'none'}" stroke-width="1"/>` : ''}
              <text x="${padX + 30}" y="${y}" font-family="JetBrains Mono, monospace" font-size="${codeFontSize - 2}" fill="#64748B" text-anchor="end">${lineNum}</text>
              <text x="${padX + 54}" y="${y}" font-family="JetBrains Mono, monospace" font-size="${codeFontSize}" xml:space="preserve">${tspan}</text>
              ${annotation && progress > 0.45 ? `<text x="${padX + contentW - 28}" y="${y}" font-family="Noto Sans, sans-serif" font-size="18" fill="${p.accent}" text-anchor="end">← ${esc(annotation.text.slice(0, 38))}</text>` : ''}
            `;
          })
          .join('')}
      </g>
    `;
  } else if (
    (scene.visualType === 'architecture_diagram' ||
      scene.visualType === 'flowchart' ||
      scene.visualType === 'database_interaction') &&
    scene.diagram &&
    scene.diagram.nodes.length > 0
  ) {
    const nodes = scene.diagram.nodes;
    const edges = scene.diagram.edges || [];
    const maxCol = Math.max(1, ...nodes.map((n) => n.col));
    const maxRow = Math.max(1, ...nodes.map((n) => n.row));
    const nodeW = isVertical ? Math.min(280, Math.floor(contentW / 2.2)) : Math.min(290, Math.floor(contentW / (maxCol + 1.5)));
    const nodeH = isVertical ? 128 : 132;

    const coords = new Map<string, { cx: number; cy: number; x: number; y: number }>();
    for (const node of nodes) {
      const colFrac = maxCol === 0 ? 0.5 : node.col / maxCol;
      const rowFrac = maxRow === 0 ? 0.5 : node.row / maxRow;
      let cx: number;
      let cy: number;
      if (isVertical) {
        // Vertical layout stacks nicely top-to-bottom for 9:16 Reels/Shorts
        const idx = nodes.indexOf(node);
        const stepY = contentH / Math.max(nodes.length, 1);
        cx = width / 2 + (idx % 2 === 0 ? -95 : 95);
        cy = contentTop + 90 + idx * stepY;
      } else {
        cx = padX + nodeW / 2 + colFrac * Math.max(1, contentW - nodeW);
        cy = contentTop + 90 + nodeH / 2 + rowFrac * Math.max(1, contentH - nodeH - 180);
      }
      coords.set(node.id, { cx, cy, x: cx - nodeW / 2, y: cy - nodeH / 2 });
    }

    const edgeSvg = edges
      .map((edge, idx) => {
        const from = coords.get(edge.from);
        const to = coords.get(edge.to);
        if (!from || !to) return '';
        const edgeProg = easeOutCubic(progress * 2.2 - idx * 0.16);
        const x1 = from.cx;
        const y1 = from.cy;
        const x2 = to.cx;
        const y2 = to.cy;
        const mx = (x1 + x2) / 2;
        const my = (y1 + y2) / 2;
        const dash = edge.style === 'dashed' ? 'stroke-dasharray="10 8"' : '';
        const packetT = ((progress * 2.4 + idx * 0.27) % 1);
        const px = x1 + (x2 - x1) * packetT;
        const py = y1 + (y2 - y1) * packetT;

        return `
          <g opacity="${edgeProg.toFixed(3)}">
            <line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${edge.style === 'dashed' ? p.warning : p.accent}" stroke-width="3.5" ${dash} opacity="0.72"/>
            ${edge.animated !== false && progress > 0.15 ? `<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="9" fill="${edge.style === 'dashed' ? p.warning : '#7DD3FC'}" opacity="0.95"/>` : ''}
            ${edge.label ? `<rect x="${mx - 66}" y="${my - 20}" width="132" height="28" rx="6" fill="${p.bgAlt}" stroke="${p.border}" stroke-width="1"/><text x="${mx}" y="${my}" font-family="JetBrains Mono, monospace" font-size="16" fill="${p.text}" text-anchor="middle">${esc(edge.label.slice(0, 16))}</text>` : ''}
          </g>
        `;
      })
      .join('');

    const nodeSvg = nodes
      .map((node, idx) => {
        const pos = coords.get(node.id);
        if (!pos) return '';
        const op = easeOutCubic(progress * 2.8 - idx * 0.14);
        const dy = Math.round((1 - op) * 20);
        const rc = ROLE_COLORS[node.role] || ROLE_COLORS.service;
        return `
          <g opacity="${op.toFixed(3)}" transform="translate(0, ${dy})">
            <rect x="${pos.x}" y="${pos.y}" width="${nodeW}" height="${nodeH}" rx="14" fill="${rc.bg}" stroke="${rc.stroke}" stroke-width="2.5"/>
            <text x="${pos.cx}" y="${pos.y + 34}" font-family="JetBrains Mono, monospace" font-size="15" font-weight="600" fill="${rc.stroke}" text-anchor="middle" letter-spacing="1.2">${rc.label}</text>
            <text x="${pos.cx}" y="${pos.y + 72}" font-family="Noto Sans, sans-serif" font-weight="700" font-size="${isVertical ? 28 : 26}" fill="${p.text}" text-anchor="middle">${esc(node.label.slice(0, 18))}</text>
            ${node.sublabel ? `<text x="${pos.cx}" y="${pos.y + 104}" font-family="Noto Sans, sans-serif" font-size="19" fill="${p.muted}" text-anchor="middle">${esc(node.sublabel.slice(0, 22))}</text>` : ''}
          </g>
        `;
      })
      .join('');

    bodyContent = `
      ${renderHeader()}
      <g>
        ${edgeSvg}
        ${nodeSvg}
      </g>
    `;
  } else if (scene.visualType === 'comparison' && scene.comparison) {
    const { leftTitle, leftPoints, rightTitle, rightPoints } = scene.comparison;
    const colGap = 40;
    const cardW = isVertical ? contentW : Math.floor((contentW - colGap) / 2);
    const cardH = isVertical ? Math.floor((contentH - 60) / 2) : Math.min(540, contentH - 20);
    const rightX = isVertical ? padX : padX + cardW + colGap;
    const rightY = isVertical ? contentTop + cardH + 36 : contentTop + 12;
    const leftOp = easeOutCubic(progress * 2.8);
    const rightOp = easeOutCubic((progress - 0.18) * 2.8);

    const renderList = (pts: string[], x: number, y: number, color: string) =>
      pts
        .slice(0, 5)
        .map((pt, i) => {
          const lines = wrapText(pt, isVertical ? 34 : 30, 2);
          return lines
            .map(
              (ln, li) =>
                `<text x="${x + 34}" y="${y + i * 80 + li * 30}" font-family="Noto Sans, sans-serif" font-size="${isVertical ? 28 : 25}" fill="${p.text}">${li === 0 ? `<tspan fill="${color}">•  </tspan>` : '   '}${esc(ln)}</text>`
            )
            .join('');
        })
        .join('');

    bodyContent = `
      ${renderHeader()}
      <g opacity="${leftOp.toFixed(3)}">
        <rect x="${padX}" y="${contentTop + 12}" width="${cardW}" height="${cardH}" rx="16" fill="${p.surface}" stroke="${p.border}" stroke-width="2"/>
        <text x="${padX + 34}" y="${contentTop + 72}" font-family="Noto Sans, sans-serif" font-weight="700" font-size="32" fill="${p.muted}">${esc(leftTitle)}</text>
        <line x1="${padX + 34}" y1="${contentTop + 96}" x2="${padX + cardW - 34}" y2="${contentTop + 96}" stroke="${p.border}" stroke-width="1.5"/>
        ${renderList(leftPoints, padX, contentTop + 150, p.warning)}
      </g>
      <g opacity="${rightOp.toFixed(3)}">
        <rect x="${rightX}" y="${rightY}" width="${cardW}" height="${cardH}" rx="16" fill="${p.surfaceElevated}" stroke="${p.accent}" stroke-width="2.5"/>
        <text x="${rightX + 34}" y="${rightY + 60}" font-family="Noto Sans, sans-serif" font-weight="700" font-size="32" fill="${p.accent}">${esc(rightTitle)}</text>
        <line x1="${rightX + 34}" y1="${rightY + 84}" x2="${rightX + cardW - 34}" y2="${rightY + 84}" stroke="${p.accent}" stroke-width="1.5" opacity="0.5"/>
        ${renderList(rightPoints, rightX, rightY + 138, p.success)}
      </g>
    `;
  } else if (scene.visualType === 'api_request_response' && scene.apiExample) {
    const api = scene.apiExample;
    const gap = 36;
    const cardW = isVertical ? contentW : Math.floor((contentW - gap) / 2);
    const cardH = isVertical ? Math.floor((contentH - 60) / 2) : 480;
    const resX = isVertical ? padX : padX + cardW + gap;
    const resY = isVertical ? contentTop + cardH + 34 : contentTop + 18;
    const reqLines = (api.requestBody || '// No request body').split('\n').slice(0, 12);
    const resLines = api.responseBody.split('\n').slice(0, 12);
    const statusColor = api.statusCode < 300 ? p.success : api.statusCode < 400 ? p.warning : p.danger;

    bodyContent = `
      ${renderHeader()}
      <g opacity="${easeOutCubic(progress * 3).toFixed(3)}">
        <rect x="${padX}" y="${contentTop + 18}" width="${cardW}" height="${cardH}" rx="16" fill="${p.surface}" stroke="${p.border}" stroke-width="2"/>
        <text x="${padX + 28}" y="${contentTop + 68}" font-family="JetBrains Mono, monospace" font-weight="700" font-size="24" fill="${p.accent}">${esc(api.method)} ${esc(api.endpoint)}</text>
        ${reqLines.map((ln, i) => `<text x="${padX + 28}" y="${contentTop + 126 + i * 32}" font-family="JetBrains Mono, monospace" font-size="20" fill="${p.text}" xml:space="preserve">${esc(ln)}</text>`).join('')}
      </g>
      <g opacity="${easeOutCubic((progress - 0.25) * 3).toFixed(3)}">
        <rect x="${resX}" y="${resY}" width="${cardW}" height="${cardH}" rx="16" fill="${p.surfaceElevated}" stroke="${statusColor}" stroke-width="2"/>
        <text x="${resX + 28}" y="${resY + 50}" font-family="JetBrains Mono, monospace" font-weight="700" font-size="24" fill="${statusColor}">HTTP ${api.statusCode} RESPONSE</text>
        ${resLines.map((ln, i) => `<text x="${resX + 28}" y="${resY + 108 + i * 32}" font-family="JetBrains Mono, monospace" font-size="20" fill="${p.text}" xml:space="preserve">${esc(ln)}</text>`).join('')}
      </g>
    `;
  } else if (scene.visualType === 'step_by_step' && scene.steps && scene.steps.length > 0) {
    const steps = scene.steps.slice(0, 4);
    const stepH = Math.min(130, Math.floor((contentH - 40) / steps.length) - 18);
    bodyContent = `
      ${renderHeader()}
      <g>
        ${steps
          .map((st, idx) => {
            const op = easeOutCubic(progress * 2.8 - idx * 0.22);
            const y = contentTop + 20 + idx * (stepH + 22);
            const dx = Math.round((1 - op) * 32);
            return `
              <g opacity="${op.toFixed(3)}" transform="translate(${dx}, 0)">
                <rect x="${padX}" y="${y}" width="${contentW}" height="${stepH}" rx="14" fill="${p.surface}" stroke="${p.border}" stroke-width="2"/>
                <rect x="${padX + 24}" y="${y + Math.floor((stepH - 54) / 2)}" width="54" height="54" rx="12" fill="${p.accentSoft}" stroke="${p.accent}" stroke-width="1.5"/>
                <text x="${padX + 51}" y="${y + Math.floor(stepH / 2) + 10}" font-family="JetBrains Mono, monospace" font-weight="700" font-size="26" fill="${p.accent}" text-anchor="middle">${st.number}</text>
                <text x="${padX + 102}" y="${y + 46}" font-family="Noto Sans, sans-serif" font-weight="700" font-size="${isVertical ? 30 : 28}" fill="${p.text}">${esc(st.title)}</text>
                <text x="${padX + 102}" y="${y + 84}" font-family="Noto Sans, sans-serif" font-size="${isVertical ? 23 : 22}" fill="${p.muted}">${esc(st.detail.slice(0, isVertical ? 48 : 84))}</text>
              </g>
            `;
          })
          .join('')}
      </g>
    `;
  } else {
    // animated_text, animated_icons, conclusion, or graceful fallback when structured data omitted
    const items = scene.onScreenText?.length ? scene.onScreenText : wrapText(scene.narrationText, 56, 3);
    const isOutro = scene.visualType === 'conclusion';
    const cardH = Math.min(126, Math.floor((contentH - 60) / Math.max(items.length, 2)) - 20);
    bodyContent = `
      ${renderHeader()}
      <g>
        ${items
          .slice(0, 4)
          .map((item, idx) => {
            const op = easeOutCubic(progress * 2.6 - idx * 0.2);
            const y = contentTop + 26 + idx * (cardH + 22);
            const lines = wrapText(item, isVertical ? 36 : 56, 2);
            return `
              <g opacity="${op.toFixed(3)}">
                <rect x="${padX}" y="${y}" width="${contentW}" height="${cardH}" rx="14" fill="${p.surface}" stroke="${idx === 0 || isOutro ? p.accent : p.border}" stroke-width="2"/>
                <rect x="${padX + 26}" y="${y + Math.floor((cardH - 16) / 2)}" width="16" height="16" rx="4" fill="${isOutro ? p.success : p.accent}"/>
                ${lines
                  .map(
                    (ln, li) =>
                      `<text x="${padX + 64}" y="${y + Math.floor(cardH / 2) + (lines.length === 1 ? 10 : li === 0 ? -4 : 30)}" font-family="Noto Sans, sans-serif" font-weight="600" font-size="${isVertical ? 30 : 28}" fill="${p.text}">${esc(ln)}</text>`
                  )
                  .join('')}
              </g>
            `;
          })
          .join('')}
      </g>
    `;
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <defs>
    <pattern id="cfGrid" width="${gridSize}" height="${gridSize}" patternUnits="userSpaceOnUse">
      <path d="M ${gridSize} 0 L 0 0 0 ${gridSize}" fill="none" stroke="${p.grid}" stroke-width="1"/>
    </pattern>
    <radialGradient id="cfGlow" cx="80%" cy="18%" r="65%">
      <stop offset="0%" stop-color="${p.accent}" stop-opacity="0.13"/>
      <stop offset="100%" stop-color="${p.bg}" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="${width}" height="${height}" fill="${p.bg}"/>
  <rect width="${width}" height="${height}" fill="url(#cfGrid)"/>
  <rect width="${width}" height="${height}" fill="url(#cfGlow)"/>
  ${bodyContent}
</svg>`;
}
