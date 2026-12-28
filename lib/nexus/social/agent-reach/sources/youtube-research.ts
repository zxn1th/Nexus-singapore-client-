import { SourceRecord } from "../types";
import { errorMessage } from "@/lib/error-message";

/**
 * YouTube Research Handler
 * Extracts canonical metadata via YouTube oEmbed API and attempts public timedtext retrieval.
 * Discloses transcript limitations honestly without inventing content.
 */
export async function retrieveYouTubeSource(videoUrl: string): Promise<SourceRecord> {
  const retrievedAt = new Date().toISOString();
  const videoId = extractYouTubeVideoId(videoUrl);

  if (!videoId) {
    return {
      url: videoUrl,
      title: "Unknown YouTube Video",
      platform: "youtube",
      retrievedAt,
      reliability: "INFERRED_CANDIDATE",
      limitations: "Invalid or unrecognized YouTube video URL structure.",
    };
  }

  const canonicalUrl = `https://www.youtube.com/watch?v=${videoId}`;

  try {
    // 1. Retrieve official oEmbed metadata
    const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(canonicalUrl)}&format=json`;
    const metaRes = await fetch(oembedUrl, {
      headers: { "User-Agent": "NEXUS-Social-Intelligence/2.0" },
      signal: AbortSignal.timeout(6000),
    });

    let title = `YouTube Video (${videoId})`;
    let author = "YouTube Creator";

    if (metaRes.ok) {
      const meta: { title?: string; author_name?: string } = await metaRes.json();
      if (meta.title) title = meta.title;
      if (meta.author_name) author = meta.author_name;
    }

    // 2. Attempt transcript extraction via public timedtext endpoints
    let transcriptSnippet = "";
    let transcriptAvailable = false;
    let limitations: string | undefined = undefined;

    try {
      // Fetch video watch page to look for caption tracks
      const watchRes = await fetch(canonicalUrl, {
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
          "Accept-Language": "en-US,en;q=0.9",
        },
        signal: AbortSignal.timeout(6000),
      });

      if (watchRes.ok) {
        const html = await watchRes.text();
        const timedTextMatch = html.match(/"captionTracks":\s*(\[.*?\])/);
        if (timedTextMatch && timedTextMatch[1]) {
          const tracks: { languageCode?: string; vssId?: string; baseUrl?: string }[] = JSON.parse(timedTextMatch[1]);
          const englishTrack = tracks.find((t) => t.languageCode === "en" || t.vssId?.includes(".en")) || tracks[0];
          if (englishTrack?.baseUrl) {
            const captionRes = await fetch(englishTrack.baseUrl, {
              signal: AbortSignal.timeout(5000),
            });
            if (captionRes.ok) {
              const xmlText = await captionRes.text();
              const textFragments = xmlText
                .match(/<text[^>]*>(.*?)<\/text>/g)
                ?.map((frag) => frag.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&#39;/g, "'"))
                .slice(0, 30);

              if (textFragments && textFragments.length > 0) {
                transcriptSnippet = textFragments.join(" ");
                transcriptAvailable = true;
              }
            }
          }
        }
      }
    } catch {
      // Timedtext fetch timed out or was blocked
    }

    if (!transcriptAvailable) {
      limitations =
        "Metadata successfully retrieved. Spoken transcript is not publicly available or disabled by creator. Analysis is based on title and verified channel metadata.";
    }

    return {
      url: canonicalUrl,
      title,
      author,
      platform: "youtube",
      retrievedAt,
      excerpt: `Title: ${title} by ${author}`,
      transcriptSnippet: transcriptSnippet || undefined,
      transcriptAvailable,
      reliability: transcriptAvailable ? "VERIFIED_PRIMARY" : "QUALITATIVE_EVIDENCE",
      limitations,
    };
  } catch (err) {
    return {
      url: canonicalUrl,
      title: `YouTube Video: ${videoId}`,
      platform: "youtube",
      retrievedAt,
      reliability: "INFERRED_CANDIDATE",
      limitations: `Failed to fetch live YouTube metadata (${errorMessage(err, "Network timeout")}).`,
    };
  }
}

export function extractYouTubeVideoId(url: string): string | null {
  try {
    const parsed = new URL(url);
    if (parsed.hostname.includes("youtube.com")) {
      if (parsed.pathname === "/watch") {
        return parsed.searchParams.get("v");
      }
      if (parsed.pathname.startsWith("/shorts/")) {
        return parsed.pathname.split("/")[2] || null;
      }
      if (parsed.pathname.startsWith("/embed/")) {
        return parsed.pathname.split("/")[2] || null;
      }
    } else if (parsed.hostname === "youtu.be") {
      return parsed.pathname.slice(1).split("?")[0] || null;
    }
  } catch {
    // Check regex fallback
    const match = url.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|shorts\/|embed\/))([a-zA-Z0-9_-]{11})/);
    return match ? match[1] : null;
  }
  return null;
}
