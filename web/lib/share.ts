export interface SharePayload {
  title: string;
  text: string;
  url: string;
}

/**
 * Copies text to the clipboard. `navigator.clipboard` only exists in secure contexts and can be
 * denied, so there is a legacy fallback; returns false when nothing worked instead of throwing.
 */
export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fall through to the legacy path */
  }

  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

/**
 * Opens the OS share sheet when the device really has one (phones and tablets: coarse pointer).
 * On desktop the native dialog is a poor experience, so the caller shows its own sheet instead.
 *
 * Returns "shared" (done), "cancelled" (the user closed the dialog: do nothing) or "unavailable"
 * (show the fallback sheet).
 */
export async function nativeShare(data: SharePayload): Promise<"shared" | "cancelled" | "unavailable"> {
  if (typeof navigator === "undefined" || typeof navigator.share !== "function") return "unavailable";
  if (!window.matchMedia("(pointer: coarse)").matches) return "unavailable";
  if (navigator.canShare && !navigator.canShare(data)) return "unavailable";

  try {
    await navigator.share(data);
    return "shared";
  } catch (err) {
    return err instanceof DOMException && err.name === "AbortError" ? "cancelled" : "unavailable";
  }
}

/** wa.me link that opens WhatsApp with the message already written. */
export function whatsappLink(data: SharePayload): string {
  return `https://wa.me/?text=${encodeURIComponent(`${data.text}\n${data.url}`)}`;
}
