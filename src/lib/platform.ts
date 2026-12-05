/**
 * Browser/platform detection for install instructions only (never for features or security:
 * capabilities are checked directly where they are used).
 */
export type InstallPlatform =
  /** Instagram, Facebook, TikTok… in-app browsers: cannot install, must open in a real browser. */
  | 'in-app'
  | 'ios-safari'
  /** Chrome, Edge, Firefox… on iPhone/iPad (iOS 16.4+ can add to the home screen too). */
  | 'ios-other'
  | 'android-chrome'
  | 'android-samsung'
  | 'android-firefox'
  | 'mac-safari'
  | 'desktop-firefox'
  | 'desktop-chromium'

export function installPlatform(ua: string, maxTouchPoints = 0): InstallPlatform {
  if (
    /FBAN|FBAV|FB_IAB|Instagram|Line\/|MicroMessenger|TikTok|musical_ly|Snapchat|WhatsApp/.test(ua)
  )
    return 'in-app'
  // iPadOS asks for the desktop site and reports itself as a Mac with touch.
  const ios = /iPad|iPhone|iPod/.test(ua) || (ua.includes('Macintosh') && maxTouchPoints > 1)
  if (ios) return /CriOS|FxiOS|EdgiOS|OPiOS|GSA\//.test(ua) ? 'ios-other' : 'ios-safari'
  if (/Android/.test(ua)) {
    if (/; wv\)/.test(ua)) return 'in-app'
    if (/SamsungBrowser/.test(ua)) return 'android-samsung'
    if (/Firefox/.test(ua)) return 'android-firefox'
    return 'android-chrome'
  }
  if (/Firefox/.test(ua)) return 'desktop-firefox'
  if (ua.includes('Macintosh') && /Safari/.test(ua) && !/Chrome|Chromium|Edg\//.test(ua))
    return 'mac-safari'
  return 'desktop-chromium'
}

/** Running as the installed app (home screen / dock / app window). */
export function isStandalone(): boolean {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  )
}
