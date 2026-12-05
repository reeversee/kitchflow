import { describe, expect, it } from 'vitest'
import { installPlatform } from './platform'

const UA = {
  iphoneSafari:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
  iphoneChrome:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/126.0.6478.54 Mobile/15E148 Safari/604.1',
  iphoneInstagram:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 337.0.3.23.54',
  ipadDesktopMode:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15',
  androidChrome:
    'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
  androidSamsung:
    'Mozilla/5.0 (Linux; Android 14; SM-S911B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/25.0 Chrome/121.0.0.0 Mobile Safari/537.36',
  androidFirefox: 'Mozilla/5.0 (Android 14; Mobile; rv:127.0) Gecko/127.0 Firefox/127.0',
  androidWebView:
    'Mozilla/5.0 (Linux; Android 14; Pixel 7; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/126.0.0.0 Mobile Safari/537.36',
  windowsEdge:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36 Edg/126.0.0.0',
  windowsFirefox:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:127.0) Gecko/20100101 Firefox/127.0',
  macChrome:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
}

describe('installPlatform', () => {
  it('tells iPhone browsers apart (Safari vs others vs in-app)', () => {
    expect(installPlatform(UA.iphoneSafari)).toBe('ios-safari')
    expect(installPlatform(UA.iphoneChrome)).toBe('ios-other')
    expect(installPlatform(UA.iphoneInstagram)).toBe('in-app')
  })

  it('an iPad asking for the desktop site is still iPadOS', () => {
    expect(installPlatform(UA.ipadDesktopMode, 5)).toBe('ios-safari')
    expect(installPlatform(UA.ipadDesktopMode, 0)).toBe('mac-safari')
  })

  it('Android browsers and embedded web views', () => {
    expect(installPlatform(UA.androidChrome)).toBe('android-chrome')
    expect(installPlatform(UA.androidSamsung)).toBe('android-samsung')
    expect(installPlatform(UA.androidFirefox)).toBe('android-firefox')
    expect(installPlatform(UA.androidWebView)).toBe('in-app')
  })

  it('desktop', () => {
    expect(installPlatform(UA.windowsEdge)).toBe('desktop-chromium')
    expect(installPlatform(UA.macChrome)).toBe('desktop-chromium')
    expect(installPlatform(UA.windowsFirefox)).toBe('desktop-firefox')
  })
})
