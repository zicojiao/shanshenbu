export function connectAgora({ rtcSDK, rtmSDK, session, getTokens, canvas, remote, onScore, onStatus }) {
  const { uid, channel } = session;
  let closed = false;
  let rtc, rtm, video, mic, capture, subscribed = false;
  let microphoneBusy = false;
  async function stopRTC() {
    for (const track of [mic, video]) { track?.stop(); track?.close(); }
    mic = video = null;
    capture?.getTracks().forEach(track => track.stop());
    await rtc?.leave().catch(() => {});
  }
  async function stopRTM() {
    if (subscribed) await rtm.unsubscribe(channel).catch(() => {});
    subscribed = false;
    await rtm?.logout().catch(() => {});
  }
  async function startRTC(tokens) {
    rtcSDK.setLogLevel(3);
    rtc = rtcSDK.createClient({ mode: 'rtc', codec: 'vp8' });
    rtc.on('user-published', async (user, type) => {
      try {
        await rtc.subscribe(user, type);
        if (closed) return;
        if (type === 'video') user.videoTrack?.play(remote, { fit: 'contain' });
        if (type === 'audio') user.audioTrack?.play();
      } catch { if (!closed) onStatus('rtc', false); }
    });
    rtc.on('token-privilege-will-expire', () =>
      getTokens().then(t => !closed && rtc.renewToken(t.rtc)).catch(() => onStatus('rtc', false)));
    await rtc.join(tokens.appId, channel, tokens.rtc, uid);
    if (closed) return stopRTC();
    capture = canvas.captureStream(15);
    video = rtcSDK.createCustomVideoTrack({ mediaStreamTrack: capture.getVideoTracks()[0], optimizationMode: 'motion' });
    await rtc.publish(video);
    if (closed) return stopRTC();
    onStatus('rtc', true);
  }
  async function startRTM(tokens) {
    rtm = new rtmSDK.RTM(tokens.appId, String(uid), { logLevel: 'error' });
    rtm.addEventListener('message', e => {
      if (closed || e.channelName !== channel || e.customType !== 'ssb.score') return;
      try {
        const score = JSON.parse(e.message).score;
        if (Number.isSafeInteger(score) && score >= 0) onScore(String(e.publisher), score);
      } catch { /* Ignore unrelated messages. */ }
    });
    rtm.addEventListener('tokenPrivilegeWillExpire', () =>
      getTokens().then(t => !closed && rtm.renewToken(t.rtm)).catch(() => onStatus('rtm', false)));
    await rtm.login({ token: tokens.rtm });
    if (closed) return stopRTM();
    await rtm.subscribe(channel, { withMessage: true, withPresence: true });
    subscribed = true;
    if (closed) return stopRTM();
    onStatus('rtm', true);
  }
  const ready = getTokens().then(tokens => {
    if (closed) return;
    return Promise.all([
      startRTC(tokens).catch(async () => { await stopRTC(); if (!closed) onStatus('rtc', false); }),
      startRTM(tokens).catch(async () => { await stopRTM(); if (!closed) onStatus('rtm', false); }),
    ]);
  }).catch(() => { if (!closed) { onStatus('rtc', false); onStatus('rtm', false); } });
  return {
    ready,
    publishScore(score) {
      if (subscribed && !closed) rtm.publish(channel, JSON.stringify({ score }), { customType: 'ssb.score' }).catch(() => {});
    },
    async toggleMic() {
      if (!video || closed || microphoneBusy) return !!mic;
      microphoneBusy = true;
      try {
        if (mic) { await rtc.unpublish(mic); mic.stop(); mic.close(); mic = null; }
        else {
          const track = await rtcSDK.createMicrophoneAudioTrack();
          try {
            if (closed) { track.close(); return false; }
            await rtc.publish(track);
            if (closed) { track.close(); return false; }
            mic = track;
          } catch (error) { track.close(); throw error; }
        }
        return !!mic;
      } finally { microphoneBusy = false; }
    },
    async close() {
      closed = true;
      await Promise.allSettled([stopRTC(), stopRTM()]);
    },
  };
}
