/** Runs inside the sandbox during a hidden trial, before the first simulated key.
 * It reads rendered controls, not a regex over HTML, so hidden submenus and
 * accessible names can coexist with a deliberately small title screen. */
export function checkTitleMenu() {
  const menu = document.querySelector<HTMLElement>('[data-amble-menu]');
  const visible = (el: Element) => el.getClientRects().length > 0 && getComputedStyle(el).visibility === 'visible' &&
    el.checkVisibility?.({ checkOpacity: true }) !== false;
  const fail = (message: string) => console.error('Title menu: ' + message);
  if (!menu) {
    // An unmarked page can start directly in play. A visible title with a
    // visible button on a newly designed page must still use the contract.
    if ([...document.querySelectorAll('h1')].some(visible) && [...document.querySelectorAll('button')].some(visible)) {
      fail('Mark the title container with data-amble-menu and its start button with data-amble-start.');
    }
    return;
  }
  if (!visible(menu)) return fail('Show the data-amble-menu container on load.');
  const titles = [...menu.querySelectorAll('h1')].filter(visible);
  const starts = [...menu.querySelectorAll<HTMLButtonElement>('button[data-amble-start]')].filter(visible);
  if (titles.length !== 1 || starts.length !== 1) return fail('Show one h1 and one button with data-amble-start.');
  const [title] = titles, [start] = starts;
  const plain = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();
  if (document.title && plain(title.innerText) !== plain(document.title)) fail('Use the exact game title once in h1.');
  if (start.disabled || start.tabIndex < 0 || !start.innerText.trim()) fail('Give the start button a visible name and enable keyboard focus.');
  const [h, b] = [title, start].map(el => el.getBoundingClientRect());
  if ([h, b].some(r => r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight)) fail('Keep the full title and start button inside the 480 × 360 stage.');
  if (h.left < b.right && b.left < h.right && h.top < b.bottom && b.top < h.bottom) fail('Separate the title and start button.');
  if (!start.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2))) fail('Keep the start button unobstructed and clickable.');
  if (menu.dataset.ambleMenu === 'custom') return;
  // Check a frame of play too. Only inspect concrete, visible controls. An
  // offscreen live region, a hidden pad, and a moving world label are not HUD.
  window.addEventListener('keydown', function entered(e) {
    if (e.code !== 'Enter') return;
    window.removeEventListener('keydown', entered, true);
    setTimeout(() => {
      if (menu.isConnected && visible(menu) && start.isConnected && visible(start) && start.hasAttribute('data-amble-start')) {
        fail('Enter must start play and dismiss the title.');
        return;
      }
      for (const el of document.querySelectorAll('kbd, button, [role="meter"], [role="progressbar"]')) {
        if (!visible(el)) continue;
        const r = el.getBoundingClientRect();
        if (r.width <= 2 || r.height <= 2 || r.bottom <= 0 || r.right <= 0 || r.top >= innerHeight || r.left >= innerWidth) continue;
        if (r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1) {
          console.error('Game UI: keep the entire ' + el.tagName.toLowerCase() + ' inside the 480 × 360 stage during play.');
          break;
        }
      }
    }, 650);
  }, true);
  if (start.innerText.trim().split(/\s+/).length > 3) fail('Limit the start action to three words.');
  if ([...document.querySelectorAll('button, a[href], input, select, [role="button"]')].some(el => el !== start && visible(el))) fail('Show one action. Hide gameplay controls until play starts.');
  const nodes = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let node: Node | null;
  while ((node = nodes.nextNode())) {
    const el = node.parentElement;
    if (!el || !node.textContent?.trim() || title.contains(el) || start.contains(el) || !visible(el)) continue;
    if (el.closest('script,style,svg,canvas,[role="status"],[aria-live]')) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    const r = range.getBoundingClientRect();
    if (r.width > 2 && r.height > 2 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth) {
      fail('Hide subtitles, promotional copy, HUD and key legends until play. Keep just the title and start action.');
      break;
    }
  }
}
