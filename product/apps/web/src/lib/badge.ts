// The Badging API shows the last Needs you count on the installed app icon, excluding hidden and
// snoozed posts. No background task updates it. Safari on iOS and macOS requires notification permission,
// so the first nonzero count prompts once per device in a nine-second toast (hub:badge-asked).
import { track } from './analytics';
import { showToast } from './toast';

const ASKED = 'hub:badge-asked';

let last = -1;

const standalone = (): boolean => {
  try {
    return window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
  } catch {
    return false;
  }
};

const canAsk = (): boolean => typeof navigator.setAppBadge === 'function' && typeof Notification === 'function' && Notification.permission === 'default' && standalone();

async function ask(): Promise<void> {
  let result: NotificationPermission = 'denied';
  try {
    result = await Notification.requestPermission();
  } catch {
    // The browser refused to ask: as denied.
  }
  track('badge_permission', { result });
  if (result === 'granted') {
    const n = last;
    last = -1;
    setBadge(n);
    showToast('The app icon now shows the count', 2600);
  } else showToast('Not turned on', 2600);
}

/** The count on the icon; the first count in the installed app asks once to be allowed to show it. */
export function setBadge(n: number): void {
  if (n === last) return;
  last = n;
  try {
    if (typeof navigator.setAppBadge === 'function') {
      if (n) navigator.setAppBadge(n).catch(() => undefined);
      else navigator.clearAppBadge().catch(() => undefined);
    }
  } catch {
    // No Badging API here.
  }
  if (!n || !canAsk()) return;
  let asked = true;
  try {
    asked = Boolean(localStorage.getItem(ASKED));
    localStorage.setItem(ASKED, '1');
  } catch {
    // Skip the prompt if storage is unavailable.
  }
  if (!asked) showToast('Show needs-you on the app icon?', 9000, { label: 'Turn on', onPress: () => void ask() });
}
