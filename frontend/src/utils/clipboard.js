// Copy text to the clipboard. Resolves true on success, false otherwise.
//
// navigator.clipboard only exists in a secure context (HTTPS or localhost), so a
// self-hosted install reached over plain http (LAN, Tailscale) doesn't have it.
// There we fall back to a hidden textarea + execCommand('copy'). Call this from a
// click handler: browsers only allow copying in response to a user gesture.
export async function copyText(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch { /* try the fallback */ }

  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    // Off-screen but selectable; 16px stops iOS from zooming in on focus.
    ta.style.cssText = 'position:fixed;top:0;left:-9999px;opacity:0;font-size:16px;';
    // Inside the open dialog, if any: its focus trap takes the focus, and with it
    // the selection, back from anything outside, and nothing would be copied.
    const focused = document.activeElement;
    (focused?.closest('[role="dialog"], [role="alertdialog"]') ?? document.body).appendChild(ta);
    ta.focus({ preventScroll: true });
    ta.select();
    ta.setSelectionRange(0, text.length); // iOS ignores select() alone
    const ok = document.activeElement === ta && document.execCommand('copy');
    ta.remove();
    focused?.focus?.({ preventScroll: true });
    return ok;
  } catch {
    return false;
  }
}
