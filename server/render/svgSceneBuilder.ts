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

const FEATURE_ACCENTS = [
  { stroke: '#38BDF8', glow: 'rgba(56,189,248,0.28)', bg: '#0D2238' },
  { stroke: '#A78BFA', glow: 'rgba(167,139,250,0.28)', bg: '#1E173B' },
  { stroke: '#34D399', glow: 'rgba(52,211,153,0.28)', bg: '#0E2A22' },
  { stroke: '#FBBF24', glow: 'rgba(251,191,36,0.28)', bg: '#30240E' },
  { stroke: '#F472B6', glow: 'rgba(244,114,182,0.28)', bg: '#321426' },
];

function renderFeatureIcon(idx: number, cx: number, cy: number, color: string): string {
  const kind = idx % 5;
  switch (kind) {
    case 0: // Box / Package
      return `<g transform="translate(${cx - 18}, ${cy - 18})" fill="none" stroke="${color}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">
        <path d="M18 3 L32 10.5 L32 25.5 L18 33 L4 25.5 L4 10.5 Z"/>
        <path d="M4 10.5 L18 18 L32 10.5"/>
        <line x1="18" y1="18" x2="18" y2="33"/>
      </g>`;
    case 1: // CPU / Chip
      return `<g transform="translate(${cx - 18}, ${cy - 18})" fill="none" stroke="${color}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">
        <rect x="9" y="9" width="18" height="18" rx="3"/>
        <rect x="14" y="14" width="8" height="8" rx="1"/>
        <line x1="13" y1="3" x2="13" y2="9"/><line x1="23" y1="3" x2="23" y2="9"/>
        <line x1="13" y1="27" x2="13" y2="33"/><line x1="23" y1="27" x2="23" y2="33"/>
        <line x1="3" y1="13" x2="9" y2="13"/><line x1="3" y1="23" x2="9" y2="23"/>
        <line x1="27" y1="13" x2="33" y2="13"/><line x1="27" y1="23" x2="33" y2="23"/>
      </g>`;
    case 2: // Bolt / Speed
      return `<g transform="translate(${cx - 18}, ${cy - 18})" fill="none" stroke="${color}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">
        <polygon points="20 3 7 20 18 20 16 33 29 16 18 16 20 3"/>
      </g>`;
    case 3: // Database / Cylinder
      return `<g transform="translate(${cx - 18}, ${cy - 18})" fill="none" stroke="${color}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">
        <ellipse cx="18" cy="8" rx="12" ry="5"/>
        <path d="M6 8 V28 C6 30.8 11.4 33 18 33 C24.6 33 30 30.8 30 28 V8"/>
        <path d="M6 18 C6 20.8 11.4 23 18 23 C24.6 23 30 20.8 30 18"/>
      </g>`;
    default: // Spark / Check node
      return `<g transform="translate(${cx - 18}, ${cy - 18})" fill="none" stroke="${color}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">
        <circle cx="18" cy="18" r="13"/>
        <polyline points="12 18 16.5 22.5 25 13.5"/>
      </g>`;
  }
}

/**
 * Small stylized 3D-shaded Maya presenter badge in the bottom-right corner
 * pointing toward the active diagram element without overlapping diagrams or captions.
 */
function renderCornerAvatar(
  x: number,
  y: number,
  targetX: number,
  targetY: number,
  accent: string,
  opacity: number
): string {
  const angle = Math.atan2(targetY - y, targetX - x);
  const handX = x + Math.cos(angle) * 52;
  const handY = y + Math.sin(angle) * 52;
  return `
    <g opacity="${opacity.toFixed(3)}">
      <line x1="${handX.toFixed(1)}" y1="${handY.toFixed(1)}" x2="${targetX.toFixed(1)}" y2="${targetY.toFixed(1)}" stroke="${accent}" stroke-width="2.5" stroke-dasharray="6 6" opacity="0.55"/>
      <circle cx="${x}" cy="${y}" r="46" fill="#0F172A" stroke="${accent}" stroke-width="2.5"/>
      <circle cx="${x}" cy="${y}" r="42" fill="url(#cfAvatarGlow)"/>
      <!-- Hair & shoulders -->
      <path d="M ${x - 24} ${y + 34} C ${x - 22} ${y + 14}, ${x + 22} ${y + 14}, ${x + 24} ${y + 34} Z" fill="#1E293B" stroke="#38BDF8" stroke-width="1.5"/>
      <path d="M ${x - 19} ${y - 4} C ${x - 22} ${y - 28}, ${x + 22} ${y - 28}, ${x + 19} ${y - 4} C ${x + 20} ${y + 8}, ${x + 15} ${y + 14}, ${x + 12} ${y + 14} L ${x - 12} ${y + 14} C ${x - 15} ${y + 14}, ${x - 20} ${y + 8}, ${x - 19} ${y - 4} Z" fill="#1F1614"/>
      <!-- Face -->
      <circle cx="${x}" cy="${y - 4}" r="14" fill="#D99B78"/>
      <circle cx="${x - 5}" cy="${y - 6}" r="2" fill="#1E1B18"/>
      <circle cx="${x + 5}" cy="${y - 6}" r="2" fill="#1E1B18"/>
      <path d="M ${x - 4} ${y + 2} Q ${x} ${y + 6} ${x + 4} ${y + 2}" fill="none" stroke="#7C3F2C" stroke-width="1.8" stroke-linecap="round"/>
      <!-- Pointing hand indicator -->
      <circle cx="${handX.toFixed(1)}" cy="${handY.toFixed(1)}" r="7" fill="${accent}"/>
    </g>
  `;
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
  const padX = isVertical ? 64 : isSquare ? 68 : 88;
  const headerY = isVertical ? 84 : 58;
  const titleLines = wrapText(scene.title, isVertical ? 24 : 42, 3);
  const titleFontSize = isVertical
    ? titleLines.length > 2 ? 46 : 52
    : isSquare
      ? titleLines.length > 2 ? 38 : 44
      : titleLines.length > 2 ? 40 : 46;
  const projectLabelLines = wrapText(
    `SCENE ${String(sceneNumber).padStart(2, '0')} / ${String(totalScenes).padStart(2, '0')}  ·  ${projectTitle}`,
    isVertical ? 44 : 74,
    2
  );
  const progressBarY = headerY + projectLabelLines.length * (isVertical ? 28 : 24) + 8;
  const progressBarH = isVertical ? 10 : 8;
  const titleStartY = progressBarY + progressBarH + (isVertical ? 54 : 48);
  const headerBottomY = titleStartY + (titleLines.length - 1) * (titleFontSize + 10) + 22;
  const contentTop = Math.max(isVertical ? 260 : 185, headerBottomY);
  const contentBottom = height - (isVertical ? 310 : 170);
  const contentH = contentBottom - contentTop;
  const contentW = width - padX * 2;
  const introAlpha = easeOutCubic(progress * 4.5);
  const entryEase = easeOutCubic(progress / 0.14);
  const entryScale = 0.96 + 0.04 * entryEase;
  const entryShiftX = Math.round((1 - entryEase) * 28);
  const sceneMotionTransform = `translate(${(width / 2) * (1 - entryScale) + entryShiftX}, ${(height / 2) * (1 - entryScale)}) scale(${entryScale.toFixed(4)})`;

  // Subtle background grid
  const gridSize = 64;
  let bodyContent = '';

  const renderHeader = () => {
    const barW = Math.round(((sceneNumber - 1 + clamp(progress)) / Math.max(1, totalScenes)) * contentW);
    return `
      <g opacity="${introAlpha.toFixed(3)}">
        ${projectLabelLines
          .map(
            (ln, i) =>
              `<text x="${padX}" y="${headerY + i * (isVertical ? 28 : 24)}" font-family="JetBrains Mono, monospace" font-size="${isVertical ? 23 : 20}" fill="${p.muted}" letter-spacing="1">${esc(ln)}</text>`
          )
          .join('')}
        <rect x="${padX}" y="${progressBarY}" width="${contentW}" height="${progressBarH}" rx="${progressBarH / 2}" fill="${p.border}"/>
        <rect x="${padX}" y="${progressBarY}" width="${Math.max(28, barW)}" height="${progressBarH}" rx="${progressBarH / 2}" fill="${p.accent}"/>
        ${titleLines
          .map(
            (ln, i) =>
              `<text x="${padX}" y="${titleStartY + i * (titleFontSize + 10)}" font-family="Noto Sans, sans-serif" font-weight="800" font-size="${titleFontSize}" fill="${p.text}">${esc(ln)}</text>`
          )
          .join('')}
      </g>
    `;
  };

  if (scene.visualType === 'code_walkthrough' && scene.codeBlock) {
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
    const nodeW = isVertical
      ? Math.min(340, Math.floor((contentW - 40) / 2))
      : Math.min(340, Math.floor((contentW - 60) / Math.max(1.8, maxCol + 1.1)));
    const nodeH = isVertical ? 148 : 154;

    const coords = new Map<string, { cx: number; cy: number; x: number; y: number }>();
    for (const node of nodes) {
      const colFrac = maxCol === 0 ? 0.5 : node.col / maxCol;
      const rowFrac = maxRow === 0 ? 0.5 : node.row / maxRow;
      let cx: number;
      let cy: number;
      if (isVertical) {
        const idx = nodes.indexOf(node);
        const stepY = (contentH - 120) / Math.max(nodes.length, 1);
        cx = width / 2 + (idx % 2 === 0 ? -110 : 110);
        cy = contentTop + 80 + idx * stepY;
      } else {
        cx = padX + nodeW / 2 + colFrac * Math.max(1, contentW - nodeW);
        cy = contentTop + 40 + nodeH / 2 + rowFrac * Math.max(1, contentH - nodeH - 80);
      }
      coords.set(node.id, { cx, cy, x: cx - nodeW / 2, y: cy - nodeH / 2 });
    }

    const activeIdx = Math.min(nodes.length - 1, Math.floor(clamp(progress) * nodes.length));

    const edgeSvg = edges
      .map((edge, idx) => {
        const from = coords.get(edge.from);
        const to = coords.get(edge.to);
        if (!from || !to) return '';
        const edgeProg = easeOutCubic(progress * 2.2 - idx * 0.14);
        const x1 = from.cx;
        const y1 = from.cy;
        const x2 = to.cx;
        const y2 = to.cy;
        const mx = (x1 + x2) / 2;
        const my = (y1 + y2) / 2;
        const dash = edge.style === 'dashed' ? 'stroke-dasharray="10 8"' : '';
        const packetT = ((progress * 2.6 + idx * 0.27) % 1);
        const px = x1 + (x2 - x1) * packetT;
        const py = y1 + (y2 - y1) * packetT;

        return `
          <g opacity="${edgeProg.toFixed(3)}">
            <line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${edge.style === 'dashed' ? p.warning : p.accent}" stroke-width="8" opacity="0.18"/>
            <line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${edge.style === 'dashed' ? p.warning : p.accent}" stroke-width="3.5" ${dash} opacity="0.85"/>
            ${edge.animated !== false && progress > 0.1 ? `<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="9" fill="${edge.style === 'dashed' ? p.warning : '#7DD3FC'}" opacity="0.98"/>` : ''}
            ${edge.label ? `<rect x="${mx - 76}" y="${my - 22}" width="152" height="32" rx="8" fill="${p.bgAlt}" stroke="${p.border}" stroke-width="1.5"/><text x="${mx}" y="${my}" font-family="JetBrains Mono, monospace" font-size="17" font-weight="600" fill="${p.text}" text-anchor="middle">${esc(edge.label.slice(0, 18))}</text>` : ''}
          </g>
        `;
      })
      .join('');

    const nodeSvg = nodes
      .map((node, idx) => {
        const pos = coords.get(node.id);
        if (!pos) return '';
        const isActive = idx === activeIdx;
        const op = idx <= activeIdx ? 1 : 0.42;
        const rc = ROLE_COLORS[node.role] || ROLE_COLORS.service;
        const depth = 12;
        return `
          <g opacity="${op}">
            <!-- 3D drop shadow & extruded bottom/side depth face -->
            <rect x="${pos.x + 6}" y="${pos.y + depth + 4}" width="${nodeW}" height="${nodeH}" rx="18" fill="#030712" opacity="0.72"/>
            <rect x="${pos.x}" y="${pos.y + depth}" width="${nodeW}" height="${nodeH}" rx="16" fill="${rc.stroke}" opacity="0.32"/>
            ${isActive ? `<rect x="${pos.x - 6}" y="${pos.y - 6}" width="${nodeW + 12}" height="${nodeH + 12}" rx="20" fill="none" stroke="${rc.stroke}" stroke-width="3.5" opacity="0.7"/>` : ''}
            <rect x="${pos.x}" y="${pos.y}" width="${nodeW}" height="${nodeH}" rx="16" fill="${rc.bg}" stroke="${rc.stroke}" stroke-width="${isActive ? 3.5 : 2.2}"/>
            <line x1="${pos.x + 16}" y1="${pos.y + 2}" x2="${pos.x + nodeW - 16}" y2="${pos.y + 2}" stroke="#FFFFFF" stroke-width="1.5" opacity="0.28"/>
            <text x="${pos.cx}" y="${pos.y + 36}" font-family="JetBrains Mono, monospace" font-size="16" font-weight="700" fill="${rc.stroke}" text-anchor="middle" letter-spacing="1.2">${rc.label}</text>
            <text x="${pos.cx}" y="${pos.y + 78}" font-family="Noto Sans, sans-serif" font-weight="800" font-size="${isVertical ? 30 : 28}" fill="${p.text}" text-anchor="middle">${esc(node.label.slice(0, 20))}</text>
            ${node.sublabel ? `<text x="${pos.cx}" y="${pos.y + 114}" font-family="Noto Sans, sans-serif" font-size="20" fill="${p.muted}" text-anchor="middle">${esc(node.sublabel.slice(0, 24))}</text>` : ''}
          </g>
        `;
      })
      .join('');

    const avatarX = width - padX - 54;
    const avatarY = contentBottom - 54;
    const activeNodePos = coords.get(nodes[activeIdx]?.id) || { cx: width / 2, cy: contentTop + contentH / 2 };

    bodyContent = `
      ${renderHeader()}
      <g transform="${sceneMotionTransform}">
        ${edgeSvg}
        ${nodeSvg}
      </g>
      ${renderCornerAvatar(avatarX, avatarY, activeNodePos.cx, activeNodePos.cy, p.accent, introAlpha)}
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
    const activeIdx = Math.min(steps.length - 1, Math.floor(clamp(progress) * steps.length));
    const centerX = width / 2;
    const centerY = contentTop + contentH / 2;
    const nodeW = isVertical ? Math.min(contentW - 40, 560) : Math.min(360, Math.floor((contentW - 90) / Math.min(steps.length, 2)));
    const nodeH = isVertical ? 148 : 170;

    const positions = steps.map((_, idx) => {
      if (isVertical) {
        const gap = Math.min(200, Math.floor(contentH / Math.max(steps.length, 1)));
        const startY = centerY - ((steps.length - 1) * gap) / 2;
        return { cx: centerX, cy: startY + idx * gap };
      }
      if (steps.length <= 3) {
        const span = contentW - nodeW - 40;
        const x = padX + nodeW / 2 + (steps.length === 1 ? span / 2 : (idx / (steps.length - 1)) * span);
        return { cx: x, cy: centerY };
      }
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const colGap = 72;
      const rowGap = 56;
      return {
        cx: centerX + (col === 0 ? -(nodeW / 2 + colGap / 2) : nodeW / 2 + colGap / 2),
        cy: centerY + (row === 0 ? -(nodeH / 2 + rowGap / 2) : nodeH / 2 + rowGap / 2),
      };
    });

    const connectorSvg = positions
      .slice(0, -1)
      .map((pos, idx) => {
        const nextPos = positions[idx + 1];
        const revealed = progress >= idx / steps.length;
        const accent = FEATURE_ACCENTS[idx % FEATURE_ACCENTS.length].stroke;
        return `<line x1="${pos.cx}" y1="${pos.cy}" x2="${nextPos.cx}" y2="${nextPos.cy}" stroke="${accent}" stroke-width="4" stroke-dasharray="10 8" opacity="${revealed ? '0.65' : '0.18'}"/>`;
      })
      .join('');

    const nodesSvg = steps
      .map((st, idx) => {
        const pos = positions[idx];
        const theme = FEATURE_ACCENTS[idx % FEATURE_ACCENTS.length];
        const isActive = idx === activeIdx;
        const isRevealed = idx <= activeIdx;
        const op = isRevealed ? 1 : 0.35;
        const titleLines = wrapText(`${st.number}. ${st.title}`, isVertical ? 28 : 22, 2);
        const detailLines = wrapText(st.detail, isVertical ? 36 : 26, 2);
        const x = pos.cx - nodeW / 2;
        const y = pos.cy - nodeH / 2;
        return `
          <g opacity="${op}">
            ${isActive ? `<rect x="${x - 6}" y="${y - 6}" width="${nodeW + 12}" height="${nodeH + 12}" rx="22" fill="none" stroke="${theme.stroke}" stroke-width="3" opacity="0.55"/>` : ''}
            <rect x="${x}" y="${y}" width="${nodeW}" height="${nodeH}" rx="18" fill="${theme.bg}" stroke="${theme.stroke}" stroke-width="${isActive ? 3.5 : 2}"/>
            ${renderFeatureIcon(idx, x + 38, y + 40, theme.stroke)}
            ${titleLines
              .map(
                (ln, li) =>
                  `<text x="${x + 70}" y="${y + 38 + li * 30}" font-family="Noto Sans, sans-serif" font-weight="800" font-size="${isVertical ? 28 : 24}" fill="${p.text}">${esc(ln)}</text>`
              )
              .join('')}
            ${detailLines
              .map(
                (ln, li) =>
                  `<text x="${x + 24}" y="${y + 104 + li * 26}" font-family="Noto Sans, sans-serif" font-size="${isVertical ? 23 : 20}" fill="${p.muted}">${esc(ln)}</text>`
              )
              .join('')}
          </g>
        `;
      })
      .join('');

    const activePos = positions[activeIdx] || { cx: centerX, cy: centerY };
    bodyContent = `
      ${renderHeader()}
      <g transform="${sceneMotionTransform}">
        ${connectorSvg}
        ${nodesSvg}
      </g>
      ${renderCornerAvatar(width - padX - 54, contentBottom - 54, activePos.cx, activePos.cy, FEATURE_ACCENTS[activeIdx % FEATURE_ACCENTS.length].stroke, introAlpha)}
    `;
  } else {
    // Large centred animated diagram replacing plain text cards
    const rawItems = scene.onScreenText?.length ? scene.onScreenText : wrapText(scene.narrationText, 48, 3);
    const items = rawItems.slice(0, 4);
    const activeIdx = Math.min(items.length - 1, Math.floor(clamp(progress) * items.length));
    const centerX = width / 2;
    const centerY = contentTop + contentH / 2 - (isVertical ? 20 : 10);
    const nodeW = isVertical ? Math.min(contentW - 32, 460) : Math.min(390, Math.floor((contentW - 96) / 2));
    const nodeH = isVertical ? 148 : 164;

    const positions = items.map((_, idx) => {
      if (items.length === 1) return { cx: centerX, cy: centerY };
      if (isVertical) {
        const stepY = Math.min(185, Math.floor((contentH - 80) / items.length));
        const startY = centerY - ((items.length - 1) * stepY) / 2;
        return { cx: centerX + (idx % 2 === 0 ? -40 : 40), cy: startY + idx * stepY };
      }
      if (items.length === 2) {
        return {
          cx: centerX + (idx === 0 ? -(nodeW / 2 + 44) : nodeW / 2 + 44),
          cy: centerY,
        };
      }
      if (items.length === 3) {
        const coords3 = [
          { cx: centerX, cy: centerY - 120 },
          { cx: centerX - (nodeW / 2 + 44), cy: centerY + 115 },
          { cx: centerX + (nodeW / 2 + 44), cy: centerY + 115 },
        ];
        return coords3[idx];
      }
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      return {
        cx: centerX + (col === 0 ? -(nodeW / 2 + 44) : nodeW / 2 + 44),
        cy: centerY + (row === 0 ? -(nodeH / 2 + 34) : nodeH / 2 + 34),
      };
    });

    const hubRadius = isVertical ? 54 : 60;
    const spokesSvg =
      items.length > 1
        ? positions
            .map((pos, idx) => {
              const theme = FEATURE_ACCENTS[idx % FEATURE_ACCENTS.length];
              const isActive = idx === activeIdx;
              const isRevealed = idx <= activeIdx;
              const packetT = (progress * 3 + idx * 0.25) % 1;
              const px = centerX + (pos.cx - centerX) * packetT;
              const py = centerY + (pos.cy - centerY) * packetT;
              return `
                <g opacity="${isRevealed ? '0.9' : '0.25'}">
                  <line x1="${centerX}" y1="${centerY}" x2="${pos.cx}" y2="${pos.cy}" stroke="${theme.stroke}" stroke-width="${isActive ? 4.5 : 2.5}" stroke-dasharray="${isActive ? '' : '8 6'}"/>
                  ${isActive ? `<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="8" fill="${theme.stroke}"/>` : ''}
                </g>
              `;
            })
            .join('')
        : '';

    const nodesSvg = items
      .map((item, idx) => {
        const pos = positions[idx];
        const theme = FEATURE_ACCENTS[idx % FEATURE_ACCENTS.length];
        const isActive = idx === activeIdx;
        const isRevealed = idx <= activeIdx;
        const op = isRevealed ? 1 : 0.35;
        const x = pos.cx - nodeW / 2;
        const y = pos.cy - nodeH / 2;
        const lines = wrapText(item, isVertical ? 26 : 24, 3);
        const fontSize = isVertical ? 30 : 28;
        const textStartY = pos.cy - ((lines.length - 1) * (fontSize + 6)) / 2 + 8;
        return `
          <g opacity="${op}">
            <rect x="${x + 5}" y="${y + 12}" width="${nodeW}" height="${nodeH}" rx="20" fill="#030712" opacity="0.72"/>
            <rect x="${x}" y="${y + 10}" width="${nodeW}" height="${nodeH}" rx="20" fill="${theme.stroke}" opacity="0.32"/>
            ${isActive ? `<rect x="${x - 7}" y="${y - 7}" width="${nodeW + 14}" height="${nodeH + 14}" rx="24" fill="none" stroke="${theme.stroke}" stroke-width="3.5" opacity="0.65"/>` : ''}
            <rect x="${x}" y="${y}" width="${nodeW}" height="${nodeH}" rx="20" fill="${theme.bg}" stroke="${theme.stroke}" stroke-width="${isActive ? 3.5 : 2}"/>
            <line x1="${x + 18}" y1="${y + 2}" x2="${x + nodeW - 18}" y2="${y + 2}" stroke="#FFFFFF" stroke-width="1.5" opacity="0.28"/>
            ${renderFeatureIcon(idx, x + 42, pos.cy, theme.stroke)}
            ${lines
              .map(
                (ln, li) =>
                  `<text x="${x + 76}" y="${textStartY + li * (fontSize + 6)}" font-family="Noto Sans, sans-serif" font-weight="700" font-size="${fontSize}" fill="${p.text}">${esc(ln)}</text>`
              )
              .join('')}
          </g>
        `;
      })
      .join('');

    const hubSvg =
      items.length > 2
        ? `<g>
            <circle cx="${centerX}" cy="${centerY}" r="${hubRadius + 8}" fill="${p.accent}" opacity="0.16"/>
            <circle cx="${centerX}" cy="${centerY}" r="${hubRadius}" fill="${p.surfaceElevated}" stroke="${p.accent}" stroke-width="3"/>
            <text x="${centerX}" y="${centerY + 8}" font-family="JetBrains Mono, monospace" font-weight="700" font-size="22" fill="${p.text}" text-anchor="middle">${String(sceneNumber).padStart(2, '0')}</text>
          </g>`
        : '';

    const activePos = positions[activeIdx] || { cx: centerX, cy: centerY };
    const activeAccent = FEATURE_ACCENTS[activeIdx % FEATURE_ACCENTS.length].stroke;

    bodyContent = `
      ${renderHeader()}
      <g transform="${sceneMotionTransform}">
        ${spokesSvg}
        ${nodesSvg}
        ${hubSvg}
      </g>
      ${renderCornerAvatar(width - padX - 54, contentBottom - 54, activePos.cx, activePos.cy, activeAccent, introAlpha)}
    `;
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <defs>
    <pattern id="cfGrid" width="${gridSize}" height="${gridSize}" patternUnits="userSpaceOnUse">
      <path d="M ${gridSize} 0 L 0 0 0 ${gridSize}" fill="none" stroke="${p.grid}" stroke-width="1"/>
    </pattern>
    <radialGradient id="cfGlow" cx="78%" cy="18%" r="65%">
      <stop offset="0%" stop-color="${p.accent}" stop-opacity="0.16"/>
      <stop offset="100%" stop-color="${p.bg}" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="cfAvatarGlow" cx="50%" cy="35%" r="60%">
      <stop offset="0%" stop-color="#38BDF8" stop-opacity="0.28"/>
      <stop offset="100%" stop-color="#0F172A" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="${width}" height="${height}" fill="${p.bg}"/>
  <rect width="${width}" height="${height}" fill="url(#cfGrid)"/>
  <rect width="${width}" height="${height}" fill="url(#cfGlow)"/>
  ${bodyContent}
</svg>`;
}
