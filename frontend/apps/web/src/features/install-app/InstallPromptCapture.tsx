import { INSTALL_PROMPT_EVENT } from "./install-prompt";

const script = `
window.addEventListener("beforeinstallprompt", function (event) {
  event.preventDefault();
  window.__atlasInstallPrompt = event;
  window.dispatchEvent(new Event("${INSTALL_PROMPT_EVENT}"));
});
window.addEventListener("appinstalled", function () {
  window.__atlasInstallPrompt = null;
  window.__atlasInstalled = true;
  window.dispatchEvent(new Event("${INSTALL_PROMPT_EVENT}"));
});
`;

/**
 * Keeps the browser's one-time install offer for the Install button. It can
 * arrive before the app has loaded, or on the page before sign-in.
 */
export function InstallPromptCapture({ nonce }: { nonce?: string }) {
  return <script nonce={nonce} dangerouslySetInnerHTML={{ __html: script }} />;
}
