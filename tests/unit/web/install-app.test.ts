import sharp from "../../../frontend/apps/web/node_modules/sharp";
import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { proxy } from "../../../frontend/apps/web/src/proxy";
import { appIconPath, appIconVersion } from "../../../frontend/apps/web/src/lib/branding/app-icon";
import {
  renderAppIcon,
  renderDefaultAppIcon,
} from "../../../frontend/apps/web/src/lib/branding/app-icon-image";
import { resolveAppShortName } from "../../../frontend/apps/web/src/lib/branding/document-title";
import {
  detectInstallMode,
  hideCard,
  isCardHidden,
  showsCardUnasked,
} from "../../../frontend/apps/web/src/features/install-app/install-platform";

const device = (userAgent: string, platform = "", maxTouchPoints = 5) => ({
  userAgent,
  platform,
  maxTouchPoints,
});
const IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1";
const ANDROID =
  "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36";
const MAC =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15";

describe("how a device can install the academy", () => {
  it("uses the browser's own install box wherever it is offered", () => {
    expect(detectInstallMode(device(ANDROID), true)).toBe("prompt");
    expect(detectInstallMode(device(MAC, "MacIntel", 0), true)).toBe("prompt");
  });

  it("shows the steps on iPhone and iPad, which have no install box", () => {
    expect(detectInstallMode(device(IPHONE), false)).toBe("ios-steps");
    expect(detectInstallMode(device(MAC, "MacIntel", 5), false)).toBe("ios-steps");
  });

  it("sends someone inside another app to their browser first", () => {
    expect(detectInstallMode(device(`${IPHONE} Instagram 400.0`), false)).toBe("ios-in-app");
    expect(
      detectInstallMode(device(ANDROID.replace("; K)", "; K; wv) [FB_IAB/FB4A]")), false),
    ).toBe("android-in-app");
  });

  it("offers nothing on a computer whose browser can't install", () => {
    expect(detectInstallMode(device(MAC, "MacIntel", 0), false)).toBeNull();
  });
});

describe("when the install card shows itself", () => {
  it("only on pages to browse, never in a lesson, quiz, practice or payment", () => {
    for (const page of ["/", "/courses", "/progress"]) {
      expect(showsCardUnasked("ios-steps", page)).toBe(true);
    }
    for (const page of ["/courses/1", "/attempts/1", "/assessments/1", "/practice"]) {
      expect(showsCardUnasked("ios-steps", page)).toBe(false);
    }
    expect(showsCardUnasked("android-steps", "/")).toBe(false);
    expect(showsCardUnasked(null, "/")).toBe(false);
  });

  it("stays away for 30 days after it is closed", () => {
    const kept = new Map<string, string>();
    const storage = {
      getItem: (key: string) => kept.get(key) ?? null,
      setItem: (key: string, value: string) => void kept.set(key, value),
    };
    const day = 24 * 60 * 60 * 1000;
    expect(isCardHidden(storage, 0)).toBe(false);
    hideCard(storage, 0);
    expect(isCardHidden(storage, 29 * day)).toBe(true);
    expect(isCardHidden(storage, 31 * day)).toBe(false);
  });

  it("never nags when the browser blocks storage", () => {
    const blocked = {
      getItem: () => {
        throw new Error("blocked");
      },
    };
    expect(isCardHidden(blocked)).toBe(true);
  });
});

describe("the academy's app icon", () => {
  const pixel = async (icon: Buffer, x: number, y: number) => {
    const { data, info } = await sharp(icon).raw().toBuffer({ resolveWithObject: true });
    const at = (y * info.width + x) * info.channels;
    return { rgb: [...data.subarray(at, at + 3)], info };
  };
  const svg = (shape: string, width = 100) =>
    Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${String(width)}" height="100">${shape}</svg>`,
    );

  it("fills a rounded tile's corners with its own colour", async () => {
    const icon = await renderAppIcon(
      svg('<rect width="100" height="100" rx="26" fill="#1d3266"/>'),
      192,
    );
    const { rgb, info } = await pixel(icon, 0, 0);
    expect([info.width, info.height, info.channels]).toEqual([192, 192, 3]);
    expect(rgb).toEqual([0x1d, 0x32, 0x66]);
  });

  it("puts a see-through logo of any shape on white, clear of the edges", async () => {
    const icon = await renderAppIcon(
      svg('<rect x="10" y="10" width="280" height="80" fill="#cc0000"/>', 300),
      512,
    );
    expect((await pixel(icon, 0, 0)).rgb).toEqual([255, 255, 255]);
    expect((await pixel(icon, 40, 256)).rgb).toEqual([255, 255, 255]);
    expect((await pixel(icon, 256, 256)).rgb).toEqual([204, 0, 0]);
  });

  it("falls back to the academy's main colour", async () => {
    expect((await pixel(await renderDefaultAppIcon(180, "#1b2a4a"), 0, 0)).rgb).toEqual([
      0x1b, 0x2a, 0x4a,
    ]);
    // Not a colour: never written into the picture.
    expect((await pixel(await renderDefaultAppIcon(180, '"/><script>'), 0, 0)).rgb).toEqual([
      0x22, 0x44, 0x66,
    ]);
  });

  it("keeps its address until a new picture is uploaded", () => {
    const link = (key: string, token: string) =>
      `https://storage.example/logo?key=${key}&token=${token}`;
    expect(appIconPath(192, link("a", "1"))).toBe(appIconPath(192, link("a", "2")));
    expect(appIconVersion(link("a", "1"))).not.toBe(appIconVersion(link("b", "1")));
    expect(appIconPath(192, null)).toBe("/app-icon/192?v=default");
  });
});

describe("the name under the icon", () => {
  it("is short enough for a home screen", () => {
    expect(resolveAppShortName({ tenantId: "t", publicName: "Bluebird Academy" })).toBe("Bluebird");
    expect(resolveAppShortName({})).toBe("Atlas");
  });
});

describe("the files a phone fetches", () => {
  it("lets the icon and app details be kept, but never a page or the background script", () => {
    const caching = (path: string) =>
      proxy(new NextRequest(`https://academy.example${path}`)).headers.get("cache-control");
    expect(caching("/app-icon/192?v=1")).toBeNull();
    expect(caching("/manifest.webmanifest")).toBeNull();
    expect(caching("/sw.js")).toBe("private, no-store");
    expect(caching("/courses")).toBe("private, no-store");
  });
});
