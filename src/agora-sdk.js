import rtcUrl from '../node_modules/agora-rtc-sdk-ng/AgoraRTC_N-production.js?url';
import rtmUrl from '../node_modules/agora-rtm-sdk/agora-rtm.js?url';
let sdkPromise;
function script(src) {
  return new Promise((resolve, reject) => {
    const element = document.createElement('script');
    element.src = src;
    element.onload = resolve;
    element.onerror = reject;
    document.head.append(element);
  });
}
export function loadSDKs() {
  return sdkPromise ??= (async () => {
    if (!window.AgoraRTC) await script(rtcUrl);
    if (!window.AgoraRTM) await script(rtmUrl);
    return { rtcSDK: window.AgoraRTC, rtmSDK: window.AgoraRTM };
  })().catch(error => { sdkPromise = null; throw error; });
}
