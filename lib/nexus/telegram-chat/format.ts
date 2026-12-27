/**
 * Turns a NEXUS answer (light Markdown) into Telegram HTML: bold, headings and bullets kept,
 * everything else escaped, links left as plain URLs (Telegram makes them clickable).
 */

export const TELEGRAM_MAX = 3900; // Telegram allows 4096 characters per message

export function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export function toTelegramHtml(markdown: string): string {
  const lines = String(markdown || "")
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((raw) => {
      let line = escapeHtml(raw);
      const heading = /^\s{0,3}#{1,6}\s+(.*)$/.exec(line);
      if (heading) return `<b>${heading[1].replace(/\*\*/g, "")}</b>`;
      line = line.replace(/^\s*[-*]\s+/, "• ");
      // [label](url) -> label: url, so the URL stays visible and clickable.
      line = line.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, "$1: $2");
      line = line.replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>");
      line = line.replace(/`([^`]+)`/g, "<code>$1</code>");
      return line;
    });
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

/** Splits long text at paragraph or line breaks so each part fits one Telegram message. */
export function splitForTelegram(text: string, max = TELEGRAM_MAX): string[] {
  const parts: string[] = [];
  let rest = text.trim();
  while (rest.length > max) {
    let cut = rest.lastIndexOf("\n\n", max);
    if (cut < max / 2) cut = rest.lastIndexOf("\n", max);
    if (cut < max / 2) cut = rest.lastIndexOf(" ", max);
    if (cut < max / 2) cut = max;
    parts.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) parts.push(rest);
  return parts.length ? parts : [""];
}

/** Removes any tags so a split never leaves an unclosed <b> or <code>. */
export function balanceTags(part: string): string {
  const open = (part.match(/<b>/g) || []).length;
  const close = (part.match(/<\/b>/g) || []).length;
  const openCode = (part.match(/<code>/g) || []).length;
  const closeCode = (part.match(/<\/code>/g) || []).length;
  if (open === close && openCode === closeCode) return part;
  return part.replace(/<\/?(b|code)>/g, "");
}
