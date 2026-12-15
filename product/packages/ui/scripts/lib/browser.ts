// Screenshot, keyboard and layout tests use the Chromium headless shell for playwright-core 1.63.0
// (Chromium 153.0.8010.12, revision 1243). Run the browser install script to match CI. HUMANCTL_CHROME
// selects an alternate browser, which can change screenshot results.
import { chromium, type Browser } from 'playwright-core';

export const DEVICES = {
  /** iPhone 17 Pro Max, the home screen app. */
  phone: { width: 440, height: 956, deviceScaleFactor: 3, isMobile: true, hasTouch: true },
  /** 14-inch MacBook Pro. */
  laptop: { width: 1512, height: 797, deviceScaleFactor: 2, isMobile: false, hasTouch: false },
  /** A window between a phone and the laptop panel width; only states that list it in devices are shot here. */
  tablet: { width: 800, height: 1000, deviceScaleFactor: 2, isMobile: false, hasTouch: false },
} as const;

export type DeviceName = keyof typeof DEVICES;

/** The devices a state is shot at when it names none. */
export const DEFAULT_DEVICES: readonly DeviceName[] = ['phone', 'laptop'];

export const isDevice = (d: string): d is DeviceName => d in DEVICES;

export function launch(): Promise<Browser> {
  const executablePath = process.env.HUMANCTL_CHROME;
  return chromium.launch({
    ...(executablePath ? { executablePath } : {}),
    // Text and color drawn the same way on every machine: no hinting, grayscale antialiasing, sRGB.
    args: ['--font-render-hinting=none', '--disable-lcd-text', '--force-color-profile=srgb'],
  });
}
