# Shanshenbu · 闪身步

[![Agora RTC](https://img.shields.io/badge/Agora-RTC-00B4E5)](https://www.agora.io/en/products/video-calling-streaming/?utm_source=shanshenbu-readme)
[![Agora Signaling](https://img.shields.io/badge/Agora-Signaling-00B4E5)](https://www.agora.io/en/products/signaling/?utm_source=shanshenbu-readme)

Shanshenbu is a 3D dodge game inspired by the Chinese sidestep meme. Play as iShowSpeed, dodge with the arrow keys, A/D or a horizontal swipe, and challenge a friend on the same obstacle course.

Orange pads approach at head height. Tap ↑ to perform the bear shake in place, or hold ↑ and press ← / → to change lanes and shake when the destination has a pad. On mobile, swipe up or diagonally up. Choose **Try the head dodge** on the home screen to practice any lane.

In a duel, [**Agora RTC**](https://www.agora.io/en/products/video-calling-streaming/?utm_source=shanshenbu-readme) streams each player's game view and powers optional voice chat. [**Agora Signaling (RTM)**](https://www.agora.io/en/products/signaling/?utm_source=shanshenbu-readme) sends live score updates so you can follow your opponent while they play.

[Play Shanshenbu](https://shanshenbu.app/) · [Build with Agora](https://sso2.agora.io/en/signup?utm_source=shanshenbu-readme) · [Explore Agora for multiplayer games](https://www.agora.io/en/use-cases/gaming/?utm_source=shanshenbu-readme)

![The Shanshenbu start screen with iShowSpeed, solo and duel modes, and the leaderboard](docs/images/shanshenbu-ishowspeed.png)

## 1. Run locally

Use Node.js 22.12 or later.

```sh
npm ci
npm run dev
```

Open [http://localhost:8931](http://localhost:8931). Solo play, leaderboards and basic duels work locally with the Worker's SQLite Durable Object.

The game ships with its looping soundtrack. Click or tap the game to start playback and use **Settings** to turn music or sound effects on or off.

## 2. Enable live duels with Agora

1. Create an [Agora account](https://sso2.agora.io/en/signup?utm_source=shanshenbu-readme) and select or create a project in [Agora Console](https://console.agora.io/?utm_source=shanshenbu-readme). In **Home → Manage credentials**, copy the **App ID** and **Primary certificate**. If you're using an existing project, check that Signaling is enabled under **RTC Services**. [Project setup](https://docs.agora.io/en/introduction/account?utm_source=shanshenbu-readme) · [Enable Signaling](https://docs.agora.io/en/realtime-media/rtm/enable-signaling?utm_source=shanshenbu-readme)
2. Run `cp .dev.vars.example .dev.vars`. Set `AGORA_APP_ID` to the App ID and `AGORA_APP_CERTIFICATE` to the Primary certificate, then restart `npm run dev`. Keep `.dev.vars` out of Git. The Worker uses the certificate to issue RTC and Signaling tokens to room participants.
3. In one browser window, choose **Duel**, enter a nickname when prompted, and select **Create room**. Open the invite link in a private window or a second browser, enter a different nickname, and join the room. Select **I'm ready** on both sides. During the match, check the opponent's game view and live score. Select **Enable mic** and allow microphone access to try voice chat.

See how the [game view, microphone and score messages are wired up](src/agora-duel.js), or use the SDK quickstarts in your own project. [RTC Web quickstart](https://docs.agora.io/en/realtime-media/rtc/get-started-sdk/web?utm_source=shanshenbu-readme) · [Signaling Web quickstart](https://docs.agora.io/en/realtime-media/rtm/quickstart/web?utm_source=shanshenbu-readme)

## Test

```sh
npm test
npm run build
npm run typecheck
```

With the local Worker running and Chrome installed, run `npm run test:mobile`, `node scripts/check-recovery.mjs` or `node scripts/check-duel.mjs`. Set `BASE` if the server uses a different address. The room tests create sample scores in the Worker’s local database.

## Deploy your own instance

The Wrangler configuration provisions an SQLite Durable Object for rooms and scores. Set `VITE_SITE_URL` in your build environment to your public site URL for canonical and share-preview metadata.

```sh
npm run deploy
npx wrangler secret put AGORA_APP_ID
npx wrangler secret put AGORA_APP_CERTIFICATE
```

## License

The project code uses the [MIT license](LICENSE). The iShowSpeed portrait and expression atlas use CC BY-SA 2.0. [Soundtrack and other asset notes](THIRD_PARTY_NOTICES.md)
