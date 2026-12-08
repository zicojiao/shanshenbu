import { createFileRoute } from '@tanstack/react-router'
import { createClientOnlyFn } from '@tanstack/react-start'
import { useEffect } from 'react'
import { CircleHelp, Hand, Settings, UserRound, Pencil, Play, UsersRound, Trophy, MoveLeft, MoveRight, X, ChevronRight, Pause, Share2 } from 'lucide-react'
import { roomCodePattern } from '../room-code.js'
import { gameMetadata, searchCopy } from '../seo.js'
import { copy } from '../language.js'
import css from '../../game.css?url'

const loadScene = createClientOnlyFn(() => import('../game.js'))

export const Route = createFileRoute('/')({
  head: ({ match }) => {
    const head = gameMetadata(match.search.lang ?? 'en')
    return { ...head, links: [...head.links, { rel: 'stylesheet', href: css }] }
  },
  component: Game,
})

function ShareButton({ kind, label, children }: { kind: string, label: string, children: string }) {
  return <button type="button" className="share-button" data-share={kind}>
    <Share2 aria-hidden="true" /><span data-text={label}>{children}</span>
  </button>
}

function HelpButton({ label }: { label: string }) {
  return <button type="button" className="help-button" aria-haspopup="dialog" aria-controls="help-dialog"
    aria-label={label} data-label="helpTitle"
    onClick={() => document.querySelector<HTMLDialogElement>('#help-dialog')?.showModal()}>
    <CircleHelp aria-hidden="true" />
  </button>
}

function SettingsButton({ label }: { label: string }) {
  return <button type="button" className="settings-button" aria-haspopup="dialog" aria-controls="settings-dialog"
    aria-label={label} data-label="settings"
    onClick={() => document.querySelector<HTMLDialogElement>('#settings-dialog')?.showModal()}>
    <Settings aria-hidden="true" />
  </button>
}

function Game() {
  const { lang = 'en' } = Route.useSearch()
  const labels = copy[lang]

  useEffect(() => { void loadScene() }, [])
  return (
    <main id="stage" data-screen="loading">
      <noscript>{searchCopy[lang].noScript}</noscript>
      <span id="scene-label">
        <span data-text="speedScene">{labels.speedScene}</span>
      </span>
      <canvas id="view" role="img" aria-labelledby="scene-label"></canvas>
      <header className="hud">
        <label className="player-tag">
          <UserRound aria-hidden="true" />
          <span className="player-name"><span data-text="nickname">{labels.nickname}</span>
            <input id="nickname" maxLength={24} autoComplete="nickname" placeholder={labels.addName} />
          </span>
          <Pencil className="edit-name" aria-hidden="true" />
        </label>
        <div className="counters" id="counters" hidden>
          <div className="counter"><span data-text="score">{labels.score}</span><output id="score" data-label="score">0</output></div>
          <div className="counter"><span data-text="best">{labels.best}</span><output id="best" data-label="best">0</output></div>
          <div className="counter combo" id="combo-box" hidden><span data-text="combo">{labels.combo}</span><output id="combo" data-label="combo">0</output></div>
        </div>
        <div className="toolbar">
          <HelpButton label={labels.helpTitle} />
          <button id="pause" data-text="pause" hidden>{labels.pause}</button>
          <SettingsButton label={labels.settings} />
        </div>
        <aside id="opponent" hidden>
          <p className="watch-only watch-heading" data-text="spectating">{labels.spectating}</p>
          <div className="opponent-line"><span id="opponent-name"></span><strong id="opponent-score"></strong></div><div id="remote-view"></div>
          <div className="watch-only" id="track-fallback">
            <div className="watch-lanes" aria-hidden="true">
              {[-1, 0, 1].map(lane => <span key={lane}></span>)}
              <img src="/ishowspeed-avatar.webp" alt="" width="48" height="48" />
            </div>
          </div>
          <div className="watch-only watch-detail"><span id="watch-waves"></span><span id="watch-own"></span></div>
          <small id="watch-status" role="status" className="watch-only"></small>
          <small id="connection-status"></small>
          <button id="mic" hidden></button><button id="leave-room" data-text="leaveRoom">{labels.leaveRoom}</button>
        </aside>
      </header>
      <section className="title" id="title" aria-labelledby="game-title">
        <div className="menu-content">
          <h1 id="game-title">
            <span aria-hidden="true" className="title-trail" data-text="title">{labels.title}</span>
            <span data-text="title">{labels.title}</span>
          </h1>
          <p id="loading" className="menu-status" role="status">{labels.loading}</p>
          <button id="retry-scene" type="button" data-text="retry" hidden>{labels.retry}</button>
          <p id="menu-best" className="menu-status" hidden></p>
          <p id="instructions" data-text="instructions" hidden>{labels.instructions}</p>
          <div id="title-actions" hidden>
            <div className="mode-links">
              <button id="start" className="launch"><Play aria-hidden="true" fill="currentColor" /><span data-text="start">{labels.start}</span></button>
              <button id="duel" className="launch"><UsersRound aria-hidden="true" /><span data-text="duel">{labels.duel}</span></button>
            </div>
            <p id="solo-status" className="menu-status" role="status" hidden></p>
            <button id="solo-guest" type="button" data-text="guestPlay" hidden>{labels.guestPlay}</button>
            <button id="practice-start" data-text="gatePractice" hidden>{labels.gatePractice}</button>
            <ShareButton kind="game" label="shareGame">{labels.shareGame}</ShareButton>
          </div>
        </div>
        <aside id="scoreboard-preview" aria-labelledby="board-heading" hidden>
          <div className="board-head">
            <button id="board"><Trophy /><span id="board-heading" data-text="board">{labels.board}</span><ChevronRight /></button>
            <button id="board-scroll" data-label="pauseScroll" aria-label={labels.pauseScroll} data-paused="false" aria-controls="board-window" hidden><Pause /><Play /></button>
          </div>
          <div id="board-window" className="board-window" tabIndex={0} role="region" aria-labelledby="board-heading"><div id="board-reel"></div></div>
          <p id="board-goal"></p>
        </aside>
      </section>
      <dialog id="name-dialog" className="card" aria-labelledby="name-title" aria-describedby="name-hint">
        <form id="name-form">
          <div className="dialog-heading">
            <h2 id="name-title" data-text="nameTitle">{labels.nameTitle}</h2>
            <button type="button" className="dismiss" id="name-back" data-label="back" aria-label={labels.back}><X /></button>
          </div>
          <p id="name-hint" data-text="nameHint">{labels.nameHint}</p>
          <label className="name-field"><span data-text="nickname">{labels.nickname}</span>
            <input id="rank-name" maxLength={24} autoComplete="nickname" required />
          </label>
          <div className="actions">
            <button type="submit" className="primary" id="name-submit">{labels.rankedPlay}</button>
            <button type="button" id="guest-play" data-text="guestPlay">{labels.guestPlay}</button>
          </div>
        </form>
      </dialog>
      <dialog id="social-dialog" className="card" aria-labelledby="social-title">
        <div className="dialog-heading">
          <h2 id="social-title" tabIndex={-1} autoFocus></h2>
          <button id="close-social" className="dismiss" data-label="back" aria-label={labels.back}><X /></button>
        </div>
        <p id="leaving-status" role="status" data-text="leavingRoom" hidden>{labels.leavingRoom}</p>
        <button id="retry-leave" data-text="retryLeave" hidden>{labels.retryLeave}</button>
        <p id="room-request-status" role="status" hidden></p>
        <section id="room-form">
          <p data-text="duelRules">{labels.duelRules}</p>
          <button id="create-room" className="primary" data-text="createRoom">{labels.createRoom}</button>
          <form id="join-form">
            <label htmlFor="room-code" data-text="roomCode">{labels.roomCode}</label>
            <div className="join-row">
              <input id="room-code" minLength={4} maxLength={6} pattern={roomCodePattern} required placeholder="K7M4" spellCheck={false} autoCapitalize="characters" autoComplete="off" />
              <button type="submit" id="join-room" data-text="joinRoom">{labels.joinRoom}</button>
            </div>
          </form>
        </section>
        <section id="waiting" hidden>
          <div className="room-number"><span data-text="roomCode">{labels.roomCode}</span><strong id="invite-code"></strong></div>
          <div id="invite-tools">
            <label htmlFor="invite-link" data-text="inviteLink">{labels.inviteLink}</label>
            <div className="invite-row">
              <input id="invite-link" readOnly />
              <button id="copy-invite" data-text="copyLink">{labels.copyLink}</button>
            </div>
            <ShareButton kind="room" label="inviteFriend">{labels.inviteFriend}</ShareButton>
            <small id="copy-status" role="status"></small>
          </div>
          <ul className="room-roster">
            {(['host', 'challenger'] as const).map(role => <li key={role}>
              <div><small data-text={role}>{labels[role]}</small><strong id={role + '-name'}></strong></div>
              <span id={role + '-status'}></span>
            </li>)}
          </ul>
          <HelpButton label={labels.helpTitle} />
          <p id="room-state" role="status"></p>
          <button id="ready" className="primary" data-text="ready" hidden>{labels.ready}</button>
        </section>
        <div id="personal-rank" hidden>
          <strong id="personal-place"></strong><span id="personal-name"></span><b id="personal-best"></b>
        </div>
        <ol id="ranking" hidden></ol>
        <ShareButton kind="board" label="shareBoard">{labels.shareBoard}</ShareButton>
        <p id="social-error" role="status"></p>
      </dialog>

      <div id="round-recap" role="status" hidden>
        <span data-text="finalScore">{labels.finalScore}</span>
        <strong id="recap-score">0</strong>
      </div>
      <p id="match-result" role="status" hidden></p>
      <div id="reward" role="status" aria-atomic="true" hidden>
        <strong data-text="perfectTitle">{labels.perfectTitle}</strong>
        <div><span id="reward-streak"></span><b id="reward-points"></b></div>
      </div>
      <p id="message" role="status" hidden></p>
      <div id="swipe-guide" hidden>
        <span className="swipe-motion" aria-hidden="true"><MoveLeft /><Hand /><MoveRight /></span>
        <span data-text="swipeGuide">{labels.swipeGuide}</span>
      </div>
      <div className="controls" id="controls" data-label="dodgeControls" aria-label={labels.dodgeControls} hidden>
        <button id="left" className="step" data-label="dodgeLeft" aria-label={labels.dodgeLeft}><MoveLeft aria-hidden="true" /> <b data-text="left">{labels.left}</b></button>
        <div id="head-controls" hidden>
          {([[-2, '↖', 'upLeft'], [0, '↑', 'inPlace'], [2, '↗', 'upRight']] as const).map(([input, arrow, label]) => (
            <button key={input} data-move={input} data-label={label} aria-label={labels[label]}>{arrow}</button>
          ))}
        </div>
        <button id="right" className="step" data-label="dodgeRight" aria-label={labels.dodgeRight}><b data-text="right">{labels.right}</b> <MoveRight aria-hidden="true" /></button>
      </div>
      <section id="practice" hidden aria-label={labels.gatePractice} data-label="gatePractice">
        <div className="practice-nav">
          <button id="practice-home" data-text="home">{labels.home}</button>
          <div className="practice-options">
            <label><span data-text="floorOpening">{labels.floorOpening}</span>
              <select id="practice-opening" defaultValue="all">
                <option value="all" data-text="allLanes">{labels.allLanes}</option>
                <option value="-1" data-text="laneLeft">{labels.laneLeft}</option>
                <option value="0" data-text="laneCenter">{labels.laneCenter}</option>
                <option value="1" data-text="laneRight">{labels.laneRight}</option>
              </select>
            </label>
            <div role="group" data-label="headPads" aria-label={labels.headPads}>
              <span data-text="headPads">{labels.headPads}</span>
              {(['laneLeft', 'laneCenter', 'laneRight'] as const).map((key, i) => (
                <button key={key} data-pad-lane={i - 1} aria-pressed="true" data-text={key}>{labels[key]}</button>
              ))}
            </div>
          </div>
        </div>
        <div className="practice-panel">
          <p id="gate-status" role="status"></p>
          <div className="practice-actions">
            {([['←', -1, false, 'left'], ['↑ + ←', -1, true, 'upLeft'], ['↑', 0, true, 'inPlace'],
              ['↑ + →', 1, true, 'upRight'], ['→', 1, false, 'right']] as const).map(([keys, dir, up, label]) => (
              <button key={keys} data-direction={String(dir)} data-up={String(up)}>
                <kbd>{keys}</kbd><span data-text={label}>{labels[label]}</span>
              </button>
            ))}
          </div>
        </div>
      </section>
      <dialog className="card" id="overlay" aria-labelledby="panel-title">
        <div className="dialog-heading">
          <h2 id="panel-title" tabIndex={-1} autoFocus>{labels.paused}</h2>
          <div className="dialog-tools">
            <HelpButton label={labels.helpTitle} />
            <SettingsButton label={labels.settings} />
          </div>
        </div>
        <section id="duel-verdict" hidden aria-labelledby="verdict-title">
          <div className="verdict-head">
            <span className="victory-art" aria-hidden="true"><img src="/ishowspeed-avatar.webp" alt="" width="48" height="48" /><Trophy /></span>
            <strong id="verdict-title" role="status"></strong>
          </div>
          <dl className="duel-scores">
            <div><dt id="verdict-self"></dt><dd id="verdict-self-score"></dd></div>
            <div><dt id="verdict-peer"></dt><dd id="verdict-peer-score"></dd></div>
          </dl>
        </section>
        <div id="run-results" hidden>
          <dl className="score-total"><dt data-text="finalScore">{labels.finalScore}</dt><dd id="final-score">0</dd></dl>
          <div className="result-standing" role="status" aria-atomic="true">
            <span id="result-rank"></span>
            <strong id="result-record" hidden></strong>
          </div>
          <dl className="run-stats">
            <div><dt data-text="wavesCleared">{labels.wavesCleared}</dt><dd id="waves-cleared">0</dd></div>
            <div><dt data-text="perfectDodges">{labels.perfectDodges}</dt><dd id="perfect-dodges">0</dd></div>
            <div><dt data-text="bestCombo">{labels.bestCombo}</dt><dd id="best-combo">0</dd></div>
          </dl>
          <ShareButton kind="score" label="shareScore">{labels.shareScore}</ShareButton>
        </div>
        <p id="panel-result" role="status" hidden></p>
        <p id="result-solo-status" role="status" hidden></p>
        <button id="result-solo-guest" type="button" data-text="guestPlay" hidden>{labels.guestPlay}</button>
        <div className="actions">
          <button id="continue" className="primary">{labels.resume}</button>
          <button id="retry-solo" data-text="retry" hidden>{labels.retry}</button>
          <button id="home" data-text="home">{labels.home}</button>
        </div>
        <div id="result-confetti" aria-hidden="true"></div>
      </dialog>
      <dialog id="settings-dialog" className="card" aria-labelledby="settings-title">
        <div className="dialog-heading">
          <h2 id="settings-title" tabIndex={-1} autoFocus data-text="settings">{labels.settings}</h2>
          <form method="dialog"><button className="dismiss" data-label="closeSettings" aria-label={labels.closeSettings}><X aria-hidden="true" /></button></form>
        </div>
        <div className="settings-options">
          <fieldset className="setting-options">
            <legend data-text="language">{labels.language}</legend>
            <div className="segmented-options">
              <label lang="zh-CN"><input type="radio" name="language" value="zh-CN" defaultChecked={lang === 'zh-CN'} /><span>简体中文</span></label>
              <label lang="en"><input type="radio" name="language" value="en" defaultChecked={lang === 'en'} /><span>English</span></label>
            </div>
          </fieldset>
          <div className="audio-settings">
            <label className="setting-switch"><span data-text="music">{labels.music}</span><input id="music-enabled" type="checkbox" role="switch" defaultChecked /></label>
            <label className="setting-switch"><span data-text="effects">{labels.effects}</span><input id="effects-enabled" type="checkbox" role="switch" defaultChecked /></label>
          </div>
        </div>
      </dialog>
      <dialog id="help-dialog" className="card" aria-labelledby="help-title">
        <div className="dialog-heading">
          <h2 id="help-title" tabIndex={-1} autoFocus data-text="helpTitle">{labels.helpTitle}</h2>
          <form method="dialog"><button className="dismiss" data-label="back" aria-label={labels.back}><X aria-hidden="true" /></button></form>
        </div>
        <section><h3 data-text="helpSolo">{labels.helpSolo}</h3>
          <p data-text="helpMove">{labels.helpMove}</p><p data-text="helpPoints">{labels.helpPoints}</p></section>
        <section><h3 data-text="helpPerfect">{labels.helpPerfect}</h3>
          <p data-text="helpNear">{labels.helpNear}</p><p data-text="helpCombo">{labels.helpCombo}</p></section>
        <section><h3 data-text="helpDuel">{labels.helpDuel}</h3>
          <p data-text="helpRoom">{labels.helpRoom}</p><p data-text="helpWin">{labels.helpWin}</p></section>
        <p className="portrait-credit">
          <span data-text="portraitCredit">{labels.portraitCredit}</span>{' '}
          <a href="https://commons.wikimedia.org/wiki/File:IShowSpeed_at_Chinatown_(Portrait)_01.jpg" target="_blank" rel="noreferrer">Chin Yu Chu</a>{' · '}
          <a href="https://creativecommons.org/licenses/by-sa/2.0/" target="_blank" rel="noreferrer">CC BY-SA 2.0</a>
        </p>
      </dialog>
      <dialog id="share-dialog" className="card" aria-labelledby="share-title">
        <div className="dialog-heading">
          <h2 id="share-title" tabIndex={-1} autoFocus data-text="shareFriends">{labels.shareFriends}</h2>
          <button id="close-share" className="dismiss" data-label="back" aria-label={labels.back}><X /></button>
        </div>
        <textarea id="share-message" rows={4} readOnly data-label="shareMessage" aria-label={labels.shareMessage} />
        <button id="copy-share" className="primary" data-text="copyMessage">{labels.copyMessage}</button>
        <p id="share-status" role="status"></p>
      </dialog>
    </main>
  )
}
