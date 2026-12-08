import { validRoomCode } from './room-code.js';
import { COURSE_VERSION } from './arcade-run.js';
import { connectAgora } from './agora-duel.js';

import { setupBoardScroll } from './board-scroll.js';
import { loadSDKs } from './agora-sdk.js';

async function api(action, body, session, keepalive = false, signal) {
  const res = await fetch('/api/' + action + (action === 'board' && body?.name ? '?' + new URLSearchParams({ name: body.name }) : ''), {
    method: action === 'board' ? 'GET' : 'POST',
    headers: { 'Content-Type': 'application/json', ...(session && { Authorization: 'Bearer ' + session.ticket }) },
    body: action === 'board' ? undefined : JSON.stringify(body), keepalive, signal,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'serverError');
  return data;
}

export function setupSocial({ t, start, home, canvas, liveTrack, endRound, onRanking }) {
  const el = id => document.getElementById(id);
  const dialog = el('social-dialog');
  const name = el('nickname');
  const nameDialog = el('name-dialog');
  const rankName = el('rank-name');
  let nextMode, personal, nextScore;
  let previewRevision = 0;
  setupBoardScroll(el('board-window'), el('board-reel'), el('board-scroll'), t);
  try { name.value = localStorage.getItem('ssb.name') || ''; } catch {}
  function nickname() {
    const value = name.value.trim().normalize('NFC');
    try { localStorage.setItem('ssb.name', value); } catch {}
    return value;
  }
  let session, transport, timer, startTimer, peer, self, mode, ready, started;
  let rtc, rtm, mic, localScore, remoteScore, remaining, resultKey, errorKey, pendingFinish;
  let departingRoom;
  let soloRequest, queuedSolo;
  let roomRequest;
  const roomAttempts = new Map();
  let soloStatus;
  let lastSnapshotAt = 0;
  let watchTimer;
  let lastVideo;
  let lastVideoFrame;
  let lastVideoAt = -Infinity;
  function watching() {
    return !!(session?.channel && pendingFinish && !resultKey);
  }
  let inputs = [];
  let generation = 0;
  function refresh() {
    name.placeholder = t('addName');
    el('board-goal').textContent = nextScore == null ? '' : t('nextGoal', nextScore.toLocaleString());
    el('name-submit').textContent = t(nextMode === 'invite' ? 'joinRoom' : nextMode === 'create' ? 'createRoom' : nextMode === 'duel' ? 'duel' : 'rankedPlay');
    el('personal-rank').hidden = !personal;
    if (personal) {
      el('personal-place').textContent = t('personalPlace', personal.rank);
      el('personal-name').textContent = personal.name;
      el('personal-best').textContent = t('bestOnMenu', personal.score.toLocaleString());
    }
    el('social-title').textContent = t(mode === 'board' ? 'board' : mode === 'invite' && !session ? 'joinRoom' : 'duel');
    el('social-error').textContent = errorKey ? t(errorKey) || t('serverError') : '';
    const roomStatus = el('room-request-status');
    roomStatus.hidden = !roomRequest;
    roomStatus.textContent = roomRequest ? t(roomRequest.action === 'create' ? 'creatingRoom' : 'joiningRoom') : '';
    if (session?.channel && !started) renderLobby();
    el('opponent-name').textContent = peer?.name || t('peer');
    el('opponent-score').textContent = (peer?.done ? peer.score : remoteScore || 0).toLocaleString();
    if (watching()) {
      const track = peer?.track;
      el('watch-waves').textContent = track ? t('watchingWaves', track.waves) : '';
      el('watch-own').textContent = t('watchingScore', (localScore || 0).toLocaleString());
      const lanes = el('track-fallback').firstElementChild;
      lanes.style.setProperty('--lane', (50 + (track?.lane || 0) * 100 / 3) + '%');
      lanes.querySelectorAll('span').forEach((lane, index) => {
        lane.dataset.danger = String(!!(track?.danger & (1 << index)));
        lane.dataset.headPad = String(!!(track?.headDanger & (1 << index)));
      });
    }
    updateWatch();
    renderSoloStatus();
    if (started && resultKey) endRound();
    el('mic').hidden = !rtc;
    el('mic').textContent = t(mic ? 'micOn' : 'micOff');
    el('connection-status').textContent = [
      rtc === false && t('mediaUnavailable'), rtm === false && t('signalUnavailable'),
      rtc == null && t('connecting'),
    ].filter(Boolean).join(' · ');
    const settled = !!(self?.done && peer?.done && ['won', 'lost', 'tie'].includes(resultKey));
    const verdict = el('duel-verdict');
    verdict.hidden = !settled;
    if (settled) {
      verdict.dataset.outcome = resultKey;
      el('verdict-title').textContent = t(resultKey);
      el('verdict-self').textContent = self.name + ' (' + t('you') + ')';
      el('verdict-peer').textContent = peer.name;
      el('verdict-self-score').textContent = self.score.toLocaleString();
      el('verdict-peer-score').textContent = peer.score.toLocaleString();
    }
    el('match-result').hidden = !resultKey || settled;
    el('match-result').textContent = resultKey ? t(resultKey) : '';
    el('panel-result').hidden = !resultKey || settled;
    el('panel-result').textContent = el('match-result').textContent;
  }
  function updateWatch() {
    if (!watching()) {
      clearInterval(watchTimer);
      watchTimer = undefined;
      return;
    }
    watchTimer ??= setInterval(updateWatch, 350);
    const now = performance.now();
    const video = el('remote-view').querySelector('video');
    const frame = video?.getVideoPlaybackQuality?.().totalVideoFrames ?? video?.currentTime;
    if (video !== lastVideo || frame !== lastVideoFrame) {
      lastVideoAt = video?.readyState >= 2 && frame > 0 ? now : -Infinity;
      lastVideo = video;
      lastVideoFrame = frame;
    }
    const playingVideo = String(!!video && now - lastVideoAt < 1800);
    if (el('opponent').dataset.video !== playingVideo) el('opponent').dataset.video = playingVideo;
    const status = errorKey || now - lastSnapshotAt > 3000 ? 'reconnecting'
      : !self?.done && session.confirmingFinish ? 'scoreDelayed'
      : peer?.done ? 'verifying' : peer?.lagging ? 'peerReconnecting' : null;
    const text = status ? t(status) : '';
    if (el('watch-status').textContent !== text) el('watch-status').textContent = text;
  }

  function renderSoloStatus() {
    for (const id of ['solo-status', 'result-solo-status']) {
      const output = el(id);
      output.hidden = !soloStatus;
      output.textContent = soloStatus ? t(soloStatus) : '';
    }
    for (const id of ['solo-guest', 'result-solo-guest']) el(id).hidden = soloStatus !== 'soloStartFailed';
    for (const id of ['start', 'continue', 'retry-solo']) {
      el(id).setAttribute('aria-disabled', String(!!(soloRequest || queuedSolo)));
    }
  }

  function renderLobby() {
    const me = self || { uid: session.uid, name: session.playerName, role: session.role };
    for (const role of ['host', 'challenger']) {
      const player = me.role === role ? me : peer;
      el(role + '-name').textContent = player ? player.name + (player === me ? ' (' + t('you') + ')' : '') : t('emptySeat');
      const status = el(role + '-status');
      status.textContent = player ? t(player.left ? 'hasLeft' : player.ready ? 'isReady' : 'joined') : '';
      status.dataset.ready = String(!!player?.ready && !player.left);
    }
    const together = peer && !peer.left;
    const closed = errorKey === 'expiredRoom' || (peer?.left && (peer.role === 'host' || remaining != null));
    el('invite-tools').hidden = !!closed;
    el('invite-tools').querySelector('[data-share]').hidden = !!together;
    el('ready').hidden = !together || closed || me.ready || remaining != null;
    el('ready').disabled = !!ready;
    el('ready').textContent = t(ready ? 'pendingReady' : 'ready');
    const hint = closed ? '' : remaining != null ? t('starting') + ' ' + Math.max(0, Math.ceil(remaining / 1000))
      : t(together ? 'waitingReady' : 'waitingPeer');
    if (el('room-state').textContent !== hint) el('room-state').textContent = hint;
  }
  function showError(error) {
    errorKey = error.message || 'serverError';
    refresh();
  }
  function close() {
    generation++;
    soloRequest?.abort();
    soloRequest = soloStatus = queuedSolo = undefined;
    roomRequest?.controller.abort();
    roomRequest = undefined;
    clearInterval(watchTimer);
    watchTimer = lastVideo = lastVideoFrame = undefined;
    lastVideoAt = -Infinity;
    lastSnapshotAt = performance.now();
    clearTimeout(timer);
    clearTimeout(startTimer);
    startTimer = null;
    const exiting = session || departingRoom;
    departingRoom = null;
    el('leaving-status').hidden = true;
    el('retry-leave').hidden = true;
    el('close-social').disabled = false;
    if (exiting) Promise.resolve(pendingFinish).catch(() => {}).then(() => api('leave', {}, exiting, true)).catch(() => {});
    transport?.close();
    transport = session = peer = self = remaining = resultKey = errorKey = pendingFinish = null;
    inputs = [];
    started = ready = mic = false;
    rtc = rtm = undefined;
    localScore = remoteScore = 0;
    el('opponent').hidden = true;
    el('remote-view').replaceChildren();
    personal = null;
    nameDialog.close();
    dialog.close();
    refresh();
  }
  function open(which) {
    close();
    mode = which;
    el('room-form').hidden = which === 'board';
    el('create-room').hidden = which === 'invite';
    el('join-room').classList.toggle('primary', which === 'invite');
    el('waiting').hidden = true;
    el('ranking').hidden = which !== 'board';
    el('copy-status').textContent = '';
    el('ranking').replaceChildren();
    el('create-room').disabled = el('join-room').disabled = false;
    el('room-code').value = '';
    refresh();
    dialog.showModal();
  }
  function scoreRow(row) {
    const li = document.createElement('li');
    const points = document.createElement('b');
    points.textContent = row.score.toLocaleString();
    const player = document.createElement('span');
    player.className = 'score-name';
    player.textContent = row.name;
    li.append(player, points);
    return li;
  }

  async function previewBoard(best) {
    const revision = ++previewRevision;
    const panel = el('scoreboard-preview');
    panel.hidden = false;
    try {
      const rows = await api('board');
      if (revision !== previewRevision) return;
      const list = document.createElement('ol');
      list.append(...rows.map(scoreRow));
      el('board-reel').replaceChildren(list);
      nextScore = rows.slice().reverse().find(row => row.score > best)?.score;
      refresh();
    } catch {
      // Keep the leaderboard button available for a manual retry.
    }
  }
  async function showBoard(player, submission) {
    open('board');
    const version = generation;
    try {
      if (submission) {
        try { await submission; } catch { throw new Error('savedFail'); }
      }
      const board = await api('board', { name: player });
      if (version !== generation) return;
      const rows = player ? board.rows : board;
      personal = board.personal;
      if (!rows.length) errorKey = 'emptyBoard';
      for (const row of rows) {
        const li = scoreRow(row);
        if (row.name === personal?.name) li.className = 'my-score';
        el('ranking').append(li);
      }
      refresh();
    } catch (error) { if (version === generation) showError(error); }
  }
  const shareDialog = el('share-dialog');
  const shareMessage = el('share-message');
  async function share(kind) {
    const url = new URL(location.pathname, location.origin);
    url.searchParams.set('lang', document.documentElement.lang);
    let text = t('gameChallenge');
    if (kind === 'room') {
      if (!session?.channel) return;
      url.searchParams.set('room', session.code);
      text = t('roomChallenge', session.code);
    } else if (kind === 'score') {
      text = t('scoreChallenge', el('final-score').textContent);
    } else if (kind === 'board') {
      url.searchParams.set('view', 'leaderboard');
      text = personal ? t('rankChallenge', personal.rank, personal.score.toLocaleString()) : t('boardChallenge');
    }
    const data = { title: t('title'), text, url: url.href };
    if (navigator.share) {
      try { await navigator.share(data); return; }
      catch (error) { if (error.name === 'AbortError') return; }
    }
    shareMessage.value = text + '\n' + url.href;
    el('share-status').textContent = '';
    shareDialog.showModal();
  }
  for (const button of document.querySelectorAll('[data-share]')) {
    button.onclick = () => share(button.dataset.share);
  }
  el('copy-share').onclick = async () => {
    try {
      await navigator.clipboard.writeText(shareMessage.value);
      el('share-status').textContent = t('messageCopied');
    } catch {
      shareMessage.focus();
      shareMessage.select();
      el('share-status').textContent = t('manualShare');
    }
  };
  el('close-share').onclick = () => shareDialog.close();
  el('board').onclick = () => showBoard(nickname());

  function promptName(which) {
    nextMode = which;
    rankName.value = name.value;
    rankName.setCustomValidity('');
    el('guest-play').hidden = which !== 'solo';
    refresh();
    nameDialog.showModal();
    rankName.focus();
  }
  el('duel').onclick = () => nickname() ? open('duel') : promptName('duel');
  name.onchange = nickname;
  rankName.oninput = () => rankName.setCustomValidity('');
  el('name-form').onsubmit = event => {
    event.preventDefault();
    const value = rankName.value.trim().normalize('NFC');
    if (!value || /[\u0000-\u001f\u007f]/u.test(value)) {
      rankName.setCustomValidity(t('invalidName'));
      rankName.reportValidity();
      return;
    }
    name.value = value;
    nickname();
    nameDialog.close();
    if (nextMode === 'create') join('create');
    else if (nextMode === 'invite') join('join');
    else if (nextMode === 'duel') open('duel');
    else solo();
  };
  for (const id of ['guest-play', 'solo-guest', 'result-solo-guest']) {
    el(id).onclick = () => { close(); start(); };
  }
  el('name-back').onclick = () => nameDialog.close();
  function clearInvitation() {
    const url = new URL(location.href);
    if (!url.searchParams.has('room')) return;
    url.searchParams.delete('room');
    history.replaceState(history.state, '', url);
  }
  async function dismissLobby(retry = false) {
    if (el('close-social').disabled) return;
    if (mode === 'invite') clearInvitation();
    if (departingRoom && !retry) { close(); return; }
    const current = departingRoom || session;
    if (!current?.channel || started) { close(); return; }

    // Detach first: an in-flight poll or SDK load can no longer start the match.
    departingRoom = current;
    session = null;
    clearTimeout(timer);
    clearTimeout(startTimer);
    transport?.close();
    transport = null;
    el('close-social').disabled = true;
    el('waiting').hidden = true;
    el('leaving-status').hidden = false;
    el('retry-leave').hidden = true;
    errorKey = null;
    refresh();
    try {
      await Promise.all([
        api('leave', {}, current, true, AbortSignal.timeout(8000)),
        new Promise(resolve => setTimeout(resolve, 500)),
      ]);
    } catch (error) {
      if (departingRoom !== current) return;
      if (error.message !== 'expiredRoom') {
        el('leaving-status').hidden = true;
        el('retry-leave').hidden = false;
        el('close-social').disabled = false;
        showError(new Error('leaveFailed'));
        return;
      }
    }
    if (departingRoom !== current) return;
    departingRoom = null;
    close();
  }
  el('close-social').onclick = () => dismissLobby();
  el('retry-leave').onclick = () => dismissLobby(true);
  dialog.oncancel = e => { e.preventDefault(); dismissLobby(); };
  el('leave-room').onclick = () => { close(); home(); };

  async function network(current) {
    try {
      const sdks = await loadSDKs();
      if (session !== current) return;
      transport = connectAgora({
        ...sdks, session: current, getTokens: () => api('tokens', {}, current), canvas, remote: el('remote-view'),
        onScore: (uid, score) => {
          if (current === session && uid === String(peer?.uid)) { remoteScore = Math.max(remoteScore, score); refresh(); }
        },
        onStatus: (kind, connected) => {
          if (current !== session) return;
          if (kind === 'rtc') rtc = connected; else rtm = connected;
          refresh();
        },
      });
    } catch { if (session === current) { rtc = rtm = false; refresh(); } }
  }
  function applySnapshot(current, snapshot) {
    if (current.interrupted || snapshot.asOf < current.lastSnapshot) return;
    current.lastSnapshot = snapshot.asOf;
    lastSnapshotAt = performance.now();
    errorKey = null;
    peer = snapshot.players.find(p => p.uid !== current.uid);
    self = snapshot.players.find(p => p.uid === current.uid);
    if (!peer || peer.left || peer.uid !== ready || self?.ready) ready = false;
    if (peer) remoteScore = Math.max(remoteScore, peer.score);
    remaining = snapshot.startsIn;
    const duelEnded = peer?.left && !peer.done && (peer.role === 'host' || remaining != null);
    if (duelEnded) {
      clearTimeout(startTimer);
      current.interrupted = true;
      resultKey = peer.scoreUnconfirmed ? 'opponentScoreUnconfirmed' : 'opponentLeft';
      if (dialog.open) errorKey = resultKey;
    } else if (!started && remaining != null) {
      clearTimeout(startTimer);
      const startsAt = snapshot.asOf + remaining + current.clockOffset;
      remaining = startsAt - performance.now();
      startTimer = setTimeout(() => {
        if (current !== session) return;
        started = true;
        el('help-dialog').close();
        el('share-dialog').close();
        dialog.close();
        el('opponent').hidden = false;
        start(current.seed, startsAt, current.courseVersion ?? 1);
      }, Math.max(0, remaining));
    }
    if (self?.done && (current.ranking === undefined || peer?.done)) {
      current.ranking = snapshot.ranking ?? null;
      if (resultKey === 'scoreUnconfirmed') resultKey = null;
      onRanking();
    }
    if (self?.done && peer?.done) {
      resultKey = self.score === peer.score ? 'tie' : self.score > peer.score ? 'won' : 'lost';
    }
    refresh();
  }

  async function sync(current) {
    if (session !== current) return;
    try {
      const track = started && !pendingFinish ? liveTrack() : undefined;
      const sent = performance.now();
      const snapshot = await api('sync', { ready: !!ready, opponentUid: ready || null, score: localScore, track },
        current, false, AbortSignal.timeout(4500));
      if (session !== current || current.finishFailed) return;
      // Estimate server time from the least delayed round trip, including lobby polls.
      const received = performance.now();
      const rtt = received - sent;
      if (rtt < (current.bestRtt ?? Infinity)) {
        current.bestRtt = rtt;
        current.clockOffset = (sent + received) / 2 - snapshot.asOf;
      }
      applySnapshot(current, snapshot);
      if (current.interrupted || (self?.done && (peer?.done || peer?.left))) return;
    } catch (error) {
      if (current !== session) return;
      showError(error);
      if (error.message === 'expiredRoom') {
        clearTimeout(startTimer);
        current.interrupted = true;
        resultKey = 'expiredRoom';
        refresh();
        return;
      }
    }
    if (current !== session || current.finishFailed || current.interrupted) return;
    if (current.finishConfirmationUntil && !self?.done && performance.now() >= current.finishConfirmationUntil) {
      try {
        const snapshot = await api('leave', { scoreUnconfirmed: true }, current, true, AbortSignal.timeout(4500));
        if (current !== session) return;
        if (snapshot.players?.some(player => player.uid === current.uid && player.done)) {
          applySnapshot(current, snapshot);
          if (!peer?.done && !current.interrupted) timer = setTimeout(() => sync(current), 400);
          return;
        }
      } catch {
        // Stopping heartbeats also lets the other player leave if the server is unreachable.
      }
      if (current === session) {
        current.finishFailed = true;
        resultKey = 'scoreUnconfirmed';
        onRanking();
        refresh();
      }
      return;
    }
    timer = setTimeout(() => sync(current), started && !errorKey ? 400 : 800);
  }

  async function join(action) {
    if (roomRequest) return;
    const version = generation;
    const player = nickname();
    const code = action === 'join' ? el('room-code').value.trim().toUpperCase() : '';
    const attempt = JSON.stringify([action, player, code]);
    const admission = roomAttempts.get(attempt) || crypto.randomUUID();
    roomAttempts.set(attempt, admission);
    const controller = new AbortController();
    const timeout = AbortSignal.timeout(6500);
    roomRequest = { action, controller };
    errorKey = null;
    el('create-room').disabled = el('join-room').disabled = true;
    refresh();
    try {
      const signal = AbortSignal.any([controller.signal, timeout]);
      const current = await api(action, { courseVersion: COURSE_VERSION, name: player, code, admission }, null, false, signal);
      roomAttempts.delete(attempt);
      if (version !== generation) { await api('leave', {}, current); return; }
      current.playerName = player;
      current.role = action === 'create' ? 'host' : 'challenger';
      session = current;
      if (action === 'join') clearInvitation();
      errorKey = null;
      el('room-form').hidden = true;
      el('waiting').hidden = false;
      el('invite-code').textContent = current.code;
      const link = new URL(location.pathname, location.origin);
      link.searchParams.set('lang', document.documentElement.lang);
      link.searchParams.set('room', current.code);
      el('invite-link').value = link.href;
      refresh();
      network(current);
      sync(current);
    } catch (error) {
      if (version === generation) showError(timeout.aborted ? new Error('roomRequestTimeout') : error);
    } finally {
      if (version === generation) {
        roomRequest = undefined;
        el('create-room').disabled = el('join-room').disabled = false;
        refresh();
      }
    }
  }
  el('create-room').onclick = () => nickname() ? join('create') : promptName('create');
  el('join-form').onsubmit = event => {
    event.preventDefault();
    if (!el('join-room').disabled) nickname() ? join('join') : promptName('invite');
  };
  el('ready').onclick = () => { ready = peer?.uid; refresh(); };
  el('copy-invite').onclick = async () => {
    const current = session;
    const link = el('invite-link');
    try {
      await navigator.clipboard.writeText(link.value);
      if (current === session) el('copy-status').textContent = t('copied');
    } catch {
      if (current !== session) return;
      link.focus();
      link.select();
      el('copy-status').textContent = t('manualCopy');
    }
  };
  el('mic').onclick = async () => {
    try { mic = await transport.toggleMic(); refresh(); }
    catch { el('connection-status').textContent = t('micError'); }
  };
  window.addEventListener('pagehide', close);
  window.addEventListener('pageshow', event => { if (event.persisted) location.reload(); });

  function startQueuedSolo() {
    if (!queuedSolo || document.hidden || document.querySelector('#help-dialog[open], #settings-dialog[open], #share-dialog[open]')) return;
    const current = queuedSolo;
    queuedSolo = soloStatus = undefined;
    renderSoloStatus();
    start(current.seed, undefined, current.courseVersion ?? 1);
  }
  for (const id of ['help-dialog', 'settings-dialog', 'share-dialog']) {
    el(id).addEventListener('close', startQueuedSolo);
  }
  document.addEventListener('visibilitychange', startQueuedSolo);

  async function solo() {
    if (soloRequest || queuedSolo) return;
    close();
    const player = nickname();
    if (!player) { promptName('solo'); return; }
    const version = generation;
    const request = new AbortController();
    soloRequest = request;
    soloStatus = 'soloStarting';
    renderSoloStatus();
    try {
      const signal = AbortSignal.any([request.signal, AbortSignal.timeout(6000)]);
      const current = await api('solo', { name: player, courseVersion: COURSE_VERSION }, null, false, signal);
      if (generation !== version) { await api('leave', {}, current); return; }
      current.playerName = player;
      session = current;
      queuedSolo = current;
      soloStatus = 'soloReady';
    } catch {
      if (generation === version) soloStatus = 'soloStartFailed';
    } finally {
      if (soloRequest === request) {
        soloRequest = undefined;
        startQueuedSolo();
        renderSoloStatus();
      }
    }
  }

  return {
    get interrupted() { return !!session?.interrupted; },
    get watching() { return watching(); },
    get duel() { return !!session?.channel; },
    refresh,
    close,
    solo,
    previewBoard,
    openInvitation({ allowDuel = true } = {}) {
      const url = new URL(location.href);
      if (!url.searchParams.has('room')) {
        if (url.searchParams.get('view') === 'leaderboard') {
          url.searchParams.delete('view');
          history.replaceState(history.state, '', url);
          showBoard(nickname());
        }
        return;
      }
      if (!allowDuel) return;
      const code = url.searchParams.get('room').trim().toUpperCase();
      open('invite');
      if (!validRoomCode.test(code)) { showError(new Error('missingRoom')); return; }
      el('room-code').value = code;
    },
    get ranked() { return !!session; },
    get roundRanking() {
      if (session?.finishFailed || resultKey === 'scoreUnconfirmed') return null;
      return session?.ranking;
    },
    showResults() {
      const player = session?.playerName;
      const submission = self?.done ? undefined : pendingFinish;
      home();
      return showBoard(player, submission);
    },
    input(tick, direction) { if (session) inputs.push([tick, direction]); },
    progress(score) { localScore = score; transport?.publishScore(score); },
    async finish(ticks) {
      if (!session) return;
      const current = session;
      const body = { inputs, ticks };
      const submit = () => api('finish', body, current, false, AbortSignal.timeout(8000));
      pendingFinish = submit().catch(error => {
        if (['invalidRun', 'expiredRoom'].includes(error.message)) throw error;
        current.confirmingFinish = true;
        return submit();
      });
      refresh();
      try {
        const snapshot = await pendingFinish;
        if (current !== session) return;
        if (snapshot.players) applySnapshot(current, snapshot);
        else {
          current.ranking = snapshot.ranking ?? null;
          onRanking();
        }
      } catch (error) {
        if (current !== session || self?.done || current.interrupted) return;
        if (current.channel && !['invalidRun', 'expiredRoom'].includes(error.message)) {
          current.confirmingFinish = true;
          current.finishConfirmationUntil = performance.now() + 20000;
          refresh();
          return;
        }
        current.finishFailed = true;
        resultKey = ['invalidRun', 'expiredRoom'].includes(error.message) ? error.message : 'savedFail';
        current.interrupted = resultKey === 'expiredRoom';
        onRanking();
        clearTimeout(timer);
        refresh();
        if (current.channel) api('leave', {}, current, true).catch(() => {});
      }
    },
  };
}
