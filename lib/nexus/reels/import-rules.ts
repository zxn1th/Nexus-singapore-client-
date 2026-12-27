/**
 * Rules for turning a folder of reels into library items. Pure functions, used
 * by the Second Brain upload page (in the browser) and by the tests.
 *
 * A folder like NEXUS-Series/Day01/{NEXUS-Day01-9x16.mp4, nexus-day01.mp4, caption.txt}
 * becomes one item: the vertical video, episode 1, with the Instagram caption.
 */

export interface PickedFile {
  /** Path inside the chosen folder, with "/" separators (e.g. "NEXUS-Series/Day01/a.mp4"). */
  path: string;
  size: number;
}

export interface ImportPlanItem {
  videoPath: string;
  size: number;
  title: string;
  series: string | null;
  episode: number | null;
  captionPath: string | null;
  holdMarkerPath: string | null;
}

const VIDEO = /\.(mp4|mov)$/i;
const LANDSCAPE = /16x9|landscape|horizontal/i;
const VERTICAL = /9x16|vertical|portrait/i;
const EPISODE = /(?:^|[^a-z])(?:day|ep|episode|part)[\s_-]*0*(\d{1,3})(?!\d)/i;
const HOLD_FILE = /^on[\s_-]*hold(\.txt|\.md)?$/i;
const CAPTION_FILE = /^caption\.txt$/i;
const HOLD_LINE = /^\s*on[\s_-]*hold\b/i;

function dirOf(path: string): string {
  const i = path.lastIndexOf("/");
  return i === -1 ? "" : path.slice(0, i);
}

function baseOf(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1);
}

export function episodeFrom(path: string): number | null {
  const parts = path.split("/").reverse();
  for (const part of parts) {
    const m = part.match(EPISODE);
    if (m) return Number(m[1]);
  }
  return null;
}

function titleFrom(path: string, episode: number | null): string {
  if (episode !== null) return `Day ${episode}`;
  return baseOf(path)
    .replace(VIDEO, "")
    .replace(/^reel[\s_-]*\d+[\s_-]*/i, "")
    .replace(/[_-]+/g, " ")
    .trim() || baseOf(path);
}

/**
 * Chooses the videos to import: in each folder, the vertical (9x16) versions
 * if there are any, otherwise every video except landscape ones. Each video is
 * paired with the folder's caption.txt and ON-HOLD marker, if present.
 */
export function planImport(files: PickedFile[]): ImportPlanItem[] {
  const byDir = new Map<string, PickedFile[]>();
  for (const f of files) {
    const dir = dirOf(f.path);
    byDir.set(dir, [...(byDir.get(dir) || []), f]);
  }
  const items: ImportPlanItem[] = [];
  for (const dirFiles of byDir.values()) {
    const videos = dirFiles.filter((f) => VIDEO.test(f.path) && !LANDSCAPE.test(baseOf(f.path)));
    const vertical = videos.filter((f) => VERTICAL.test(baseOf(f.path)));
    const chosen = vertical.length > 0 ? vertical : videos;
    const caption = dirFiles.find((f) => CAPTION_FILE.test(baseOf(f.path)));
    const hold = dirFiles.find((f) => HOLD_FILE.test(baseOf(f.path)));
    // A caption.txt or ON-HOLD marker describes the folder's video only when there is just one.
    const single = chosen.length === 1;
    for (const video of chosen) {
      const episode = episodeFrom(video.path);
      const parts = video.path.split("/");
      items.push({
        videoPath: video.path,
        size: video.size,
        title: titleFrom(video.path, episode),
        series: episode !== null ? (parts.length >= 3 ? parts[0] : "Series") : null,
        episode,
        captionPath: single && caption ? caption.path : null,
        holdMarkerPath: single && hold ? hold.path : null,
      });
    }
  }
  return items.sort(
    (a, b) =>
      (a.episode ?? Number.MAX_SAFE_INTEGER) - (b.episode ?? Number.MAX_SAFE_INTEGER) || a.videoPath.localeCompare(b.videoPath)
  );
}

const SECTION_HEADER = /^[A-Z][A-Z ]{4,}[A-Z]$/;

/**
 * Reads a caption.txt. Uses the block under a "CAPTION ..." heading when there
 * is one (stopping at the next all-caps heading such as "YOUTUBE SHORTS TITLE"),
 * otherwise the whole text. A first line starting "ON HOLD" marks the video held.
 */
export function parseCaptionFile(text: string): { caption: string | null; onHold: boolean } {
  const lines = String(text || "").replace(/\r\n?/g, "\n").split("\n");
  const first = lines.findIndex((l) => l.trim() !== "");
  const onHold = first !== -1 && HOLD_LINE.test(lines[first]);
  const start = lines.findIndex((l) => /^CAPTION\b/.test(l.trim()));
  let body: string[];
  if (start === -1) {
    body = onHold ? lines.slice(first + 1) : lines;
  } else {
    body = [];
    for (const line of lines.slice(start + 1)) {
      if (SECTION_HEADER.test(line.trim())) break;
      body.push(line);
    }
  }
  const caption = body.join("\n").trim().slice(0, 2200);
  return { caption: caption || null, onHold };
}
