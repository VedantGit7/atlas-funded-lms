import { isHttpUrl } from "@atlas/contracts/core/text/safe-text";
import { videoEmbedSrc, vimeoVideoId, youtubeVideoId } from "./video-links";

type LessonVideoEmbedProps = {
  provider: string;
  url: string;
  title?: string;
  className?: string;
};

export function inferVideoProviderFromUrl(url: string): "youtube" | "vimeo" | "bunny" | null {
  const trimmed = url.trim();
  if (!trimmed) return null;

  try {
    const hostname = new URL(trimmed).hostname;
    if (
      /(^|\.)youtube\.com$/i.test(hostname) ||
      /(^|\.)youtu\.be$/i.test(hostname) ||
      /(^|\.)youtube-nocookie\.com$/i.test(hostname)
    ) {
      return "youtube";
    }
    if (/(^|\.)vimeo\.com$/i.test(hostname)) {
      return "vimeo";
    }
    if (/(^|\.)bunnycdn\.com$/i.test(hostname) || /(^|\.)b-cdn\.net$/i.test(hostname)) {
      return "bunny";
    }
  } catch {
    return null;
  }

  return null;
}

export function canEmbedLessonVideo(provider: string, url: string): boolean {
  const trimmed = url.trim();
  if (!provider || !trimmed) return false;
  if (provider === "youtube") return Boolean(youtubeVideoId(trimmed));
  if (provider === "vimeo") return Boolean(vimeoVideoId(trimmed));
  if (provider === "bunny") return isHttpUrl(trimmed);
  return false;
}

export function LessonVideoEmbed({
  provider,
  url,
  title = "Lesson video",
  className = "aspect-video w-full rounded-lg border border-[var(--admin-border)]",
}: LessonVideoEmbedProps) {
  // The author typed this URL and learners click it: only an http(s) link is
  // ever rendered (the API refuses anything else too).
  const safeUrl = url.trim();
  if (!isHttpUrl(safeUrl)) return null;

  if (provider === "youtube" || provider === "vimeo") {
    const embed = videoEmbedSrc(safeUrl);
    if (!embed || embed.provider !== provider) return null;

    return (
      <iframe
        title={title}
        className={className}
        src={embed.src}
        loading="lazy"
        referrerPolicy="strict-origin-when-cross-origin"
        allow={
          provider === "youtube"
            ? "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
            : "autoplay; fullscreen; picture-in-picture"
        }
        allowFullScreen
      />
    );
  }

  if (provider === "bunny") {
    return (
      <p className="rounded-lg border border-[var(--admin-border)] p-4 text-sm text-[var(--admin-on-surface-variant)]">
        Bunny video:{" "}
        <a
          href={safeUrl}
          target="_blank"
          rel="noreferrer"
          className="font-medium text-[var(--admin-primary)] underline-offset-2 hover:underline"
        >
          Open video
        </a>
      </p>
    );
  }

  return null;
}
