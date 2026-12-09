/**
 * Video links that the academy can play in a page: YouTube and Vimeo, as the
 * author pastes them from the browser or a share button. One parser for lesson
 * videos and course promo videos, so a link that works in one works in both.
 */

export type EmbeddableVideoProvider = "youtube" | "vimeo";

export type VideoEmbed = {
  provider: EmbeddableVideoProvider;
  /** The player address to put in an iframe. */
  src: string;
};

const YOUTUBE_ID = /^[\w-]{6,20}$/;

function parseHttpUrl(url: string): URL | null {
  let parsed: URL;
  try {
    parsed = new URL(url.trim());
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
  return parsed;
}

/**
 * The YouTube video in a watch, share, Shorts, live or embed link, or null.
 * Covers youtube.com, m.youtube.com, music.youtube.com, youtu.be and
 * youtube-nocookie.com.
 */
export function youtubeVideoId(url: string): string | null {
  const parsed = parseHttpUrl(url);
  if (!parsed) return null;
  const host = parsed.hostname.toLowerCase().replace(/^(?:www|m|music)\./, "");

  let id: string | null = null;
  if (host === "youtu.be") {
    id = parsed.pathname.slice(1).split("/")[0] ?? null;
  } else if (host === "youtube.com" || host === "youtube-nocookie.com") {
    id =
      parsed.searchParams.get("v") ??
      /^\/(?:embed|shorts|live|v)\/([\w-]+)/.exec(parsed.pathname)?.[1] ??
      null;
  }
  return id && YOUTUBE_ID.test(id) ? id : null;
}

/** The Vimeo video in a vimeo.com or player.vimeo.com link, or null. */
export function vimeoVideoId(url: string): string | null {
  const parsed = parseHttpUrl(url);
  if (!parsed) return null;
  const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
  if (host !== "vimeo.com" && host !== "player.vimeo.com") return null;
  return /\/(?:video\/)?(\d{5,12})(?:$|\/)/.exec(parsed.pathname)?.[1] ?? null;
}

/**
 * The player for a pasted video link, or null when it isn't a YouTube or
 * Vimeo video. The site's security policy frames www.youtube.com and
 * player.vimeo.com only. rel=0 keeps YouTube's "more videos" to the same
 * channel instead of other creators.
 */
export function videoEmbedSrc(url: string | null | undefined): VideoEmbed | null {
  if (!url) return null;
  const youtube = youtubeVideoId(url);
  if (youtube) {
    return { provider: "youtube", src: `https://www.youtube.com/embed/${youtube}?rel=0` };
  }
  const vimeo = vimeoVideoId(url);
  if (vimeo) {
    return { provider: "vimeo", src: `https://player.vimeo.com/video/${vimeo}` };
  }
  return null;
}
