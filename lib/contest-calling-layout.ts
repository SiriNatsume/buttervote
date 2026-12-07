import {
  getContestCallingDisplayState,
  orderContestCallingDuelScores,
  type ContestCallingCandidate,
  type ContestCallingEventPayload,
  type ContestCallingScoreSnapshot,
} from "@/lib/contest-calling";
import type { Json } from "@/lib/types";

export type ContestCallingImageOptions = {
  contestTitle: string;
  sessionStatus: string;
  currentStep: number;
  totalSteps: number;
  event: ContestCallingEventPayload | null;
  sessionMetadata?: Json | null;
  candidates?: readonly Pick<ContestCallingCandidate, "id" | "name" | "image_path">[];
  backgroundDataUrl?: string | null;
};

const INK = "#593C2A";
const CONTENT_X = 442;
const CONTENT_WIDTH = 1144;

function xml(value: string) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}

function units(value: string) {
  return Array.from(value).reduce((sum, char) => sum + (/^[\x20-\x7e]$/.test(char) ? 0.68 : 1), 0);
}

function wrap(value: string, maxUnits: number, maxLines = 2) {
  const lines = [""];
  for (const char of Array.from(value.replace(/\s+/g, " ").trim())) {
    const last = lines.length - 1;
    if (units(lines[last] + char) > maxUnits) {
      if (lines.length === maxLines) {
        lines[last] = Array.from(lines[last]).slice(0, -1).join("") + "…";
        break;
      }
      lines.push(char);
    } else lines[last] += char;
  }
  return lines;
}

function text(x: number, y: number, value: string, size = 28, color = INK,
  weight = 500, anchor: "start" | "middle" | "end" = "start") {
  return `<text x="${x}" y="${y}" font-size="${size}" fill="${color}" font-weight="${weight}" text-anchor="${anchor}">${xml(value)}</text>`;
}

function lines(value: string, x: number, y: number, width: number, size: number,
  color = INK, anchor: "start" | "middle" = "start") {
  return wrap(value, width / size).map((line, index) =>
    text(x, y + index * (size + 7), line, size, color, 600, anchor)).join("");
}

function scoreText(score: number) {
  return new Intl.NumberFormat("en-US", { maximumFractionDigits: 6, useGrouping: false })
    .format(Number.isFinite(score) ? score : 0);
}

function portrait(x: number, y: number, width: number, height: number, name: string, image: string | null) {
  const id = `portrait-${x}-${y}`;
  return `<clipPath id="${id}"><rect x="${x}" y="${y}" width="${width}" height="${height}" rx="23" /></clipPath>
    <rect x="${x}" y="${y}" width="${width}" height="${height}" rx="23" fill="#F6EBD6" />
    ${image
      ? `<image href="${xml(image)}" x="${x}" y="${y}" width="${width}" height="${height}" preserveAspectRatio="xMidYMid slice" clip-path="url(#${id})" />`
      : text(x + width / 2, y + height / 2 + 18, Array.from(name).slice(0, 2).join(""), 48, "#AD875C", 600, "middle")}`;
}

type Palette = { accent: string; tint: string; stroke: string };

function duelCandidate(score: ContestCallingScoreSnapshot, x: number, palette: Palette, image: string | null) {
  const center = x + 190;
  const value = scoreText(score.score);
  const numberSize = Math.min(132, 260 / Math.max(1, units(value)));
  const nameSize = units(score.name) <= 332 / 42 ? 42 : 30;
  return `<g data-candidate-id="${xml(score.candidateId)}" data-current="${score.isCurrent}">
    <rect x="${x}" y="218" width="380" height="568" rx="32" fill="${score.isCurrent ? palette.tint : "#FFFEF9"}" fill-opacity=".96"
      stroke="${score.isCurrent ? palette.stroke : "#EBDEC4"}" stroke-width="${score.isCurrent ? 3 : 1.5}" />
    ${portrait(x + 24, 242, 332, 304, score.name, image)}
    ${lines(score.name, center, nameSize === 42 ? 609 : 590, 332, nameSize, INK, "middle")}
    ${text(center - 16, 746, value, numberSize, score.isCurrent ? palette.accent : INK, 700, "middle")}
    ${text(center + units(value) * numberSize / 2 - 4, 746, "分", 26, score.isCurrent ? palette.accent : INK)}
  </g>`;
}

/** Pure layout shared by PNG export and visual regression fixtures. */
export function buildContestCallingSvg(
  params: ContestCallingImageOptions,
  images: ReadonlyMap<string, string | null> = new Map(),
) {
  const display = getContestCallingDisplayState(params);
  const completed = params.sessionStatus === "completed";
  const event = completed ? null : display.currentEvent;
  const scores = display.scores.map((score) => ({ ...score, isCurrent: !completed && score.isCurrent }));
  const love = display.phaseProgress?.phase === "love_bonus" || event?.phase === "love_bonus";
  const palette: Palette = love
    ? { accent: "#BA4265", tint: "#FFF1F3", stroke: "#E5A4B7" }
    : { accent: "#3C7B56", tint: "#F0F7EC", stroke: "#9CBC92" };
  const progressStep = display.phaseProgress?.phaseStep ?? params.currentStep;
  const progressTotal = display.phaseProgress?.phaseTotal ?? params.totalSteps;
  const phaseLabel = completed ? "唱票完成" : `${love ? "真爱票" : "普通票"} ${progressStep} / ${progressTotal}`;
  const badgeWidth = Math.max(262, Math.min(420, units(phaseLabel) * 26 + 48));
  const titleWidth = CONTENT_WIDTH - badgeWidth - 38;
  const titleSize = units(params.contestTitle) * 48 <= titleWidth ? 48 : 34;
  const ratio = completed ? 1 : progressTotal > 0 ? Math.max(0, Math.min(1, progressStep / progressTotal)) : 0;
  let body: string;

  if (scores.length === 2) {
    const ordered = orderContestCallingDuelScores(scores, params.sessionMetadata);
    const currentIndex = ordered.findIndex((score) => score.isCurrent);
    const delta = event ? `+${scoreText(event.deltaScore)}` : "";
    const deltaSize = Math.min(116, 180 / Math.max(1, units(delta)));
    body = ordered.map((score, index) => duelCandidate(score, index ? 1206 : CONTENT_X,
      palette, images.get(score.candidateId) ?? null)).join("") +
      text(1014, 304, "VS", 28, "#B09874", 600, "middle");
    if (event) body += `${text(1014, 410, love ? "本张额外加分" : "本张加分", 27, palette.accent, 600, "middle")}
      <circle cx="1014" cy="511" r="89" fill="${palette.tint}" />
      ${text(1014, 551, delta, deltaSize, palette.accent, 700, "middle")}
      ${currentIndex >= 0 ? `<path d="${currentIndex === 0 ? "M1050 650H978M994 635L978 650L994 665" : "M978 650H1050M1034 635L1050 650L1034 665"}"
        fill="none" stroke="${palette.accent}" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" />` : ""}`;
    else if (completed) body += text(1014, 515, "唱票完成", 30, palette.accent, 600, "middle");
  } else {
    body = `<rect x="442" y="218" width="1144" height="280" rx="32" fill="#FFFEF9" stroke="#EBDEC4" stroke-width="1.5" />`;
    if (event) {
      const delta = `+${scoreText(event.deltaScore)} 分`;
      body += portrait(470, 247, 224, 224, event.candidateSnapshot.name, images.get(event.candidateId) ?? null) +
        lines(event.candidateSnapshot.name, 735, 295, 810, 36) +
        text(735, 446, delta, Math.min(76, 780 / Math.max(1, units(delta))), palette.accent, 700);
    } else body += text(1014, 380, completed ? "唱票完成" : display.loveReady ? "真爱票准备中" : "等待开始唱票", 38, palette.accent, 600, "middle");
    body += text(442, 548, display.loveReady ? "普通票累计分" : "当前榜单", 28, INK, 600);
    body += scores.slice(0, 4).map((score, index) => {
      const y = 568 + index * 61;
      return `<rect x="442" y="${y}" width="1144" height="51" rx="20" fill="${score.isCurrent ? palette.tint : "#FFFEF9"}" />` +
        text(465, y + 35, `#${score.position}`, 24, "#AD875C", 600) +
        text(540, y + 35, wrap(score.name, 26, 1)[0], 25, INK, 600) +
        text(1558, y + 35, `${scoreText(score.score)} 分`, 26, palette.accent, 600, "end");
    }).join("");
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="1672" height="941" viewBox="0 0 1672 941">
    <title>${xml(params.contestTitle)} · ${xml(phaseLabel)}</title>
    <style>text { font-family: 'Noto Sans SC', 'Microsoft YaHei', sans-serif; }</style>
    ${params.backgroundDataUrl
      ? `<image href="${xml(params.backgroundDataUrl)}" width="1672" height="941" preserveAspectRatio="xMidYMid slice" />`
      : '<rect width="1672" height="941" fill="#FFF9EC" />'}
    ${lines(params.contestTitle, CONTENT_X, titleSize === 48 ? 149 : 120, titleWidth, titleSize)}
    <rect x="${1586 - badgeWidth}" y="105" width="${badgeWidth}" height="53" rx="26.5" fill="${palette.tint}" />
    ${text(1586 - badgeWidth / 2, 141, phaseLabel, Math.min(26, (badgeWidth - 36) / Math.max(1, units(phaseLabel))), palette.accent, 600, "middle")}
    ${body}
    <rect x="442" y="839" width="1144" height="9" rx="4.5" fill="#E9DEC7" />
    ${ratio > 0 ? `<rect x="442" y="839" width="${1144 * ratio}" height="9" rx="4.5" fill="${palette.accent}" />` : ""}
  </svg>`;
}
