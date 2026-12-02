# Personal Feed Mobile

The mobile client of **Personal Feed**, a showcase of a limited, per-visitor daily media feed.
A visitor picks a few tech topics, gets today's feed of articles, videos and podcast
episodes (at most 10 of each), reaches a clear "That's all for today", and can ask an AI
chat about what is in the feed. The last feed and the last conversation stay readable
offline.

Built with Expo SDK 58, React Native 0.88, Expo Router and React 19. The API lives in
[`personal-feed-showcase-be`](https://github.com/Evgen-Oliynik/personal-feed-showcase-be);
the web client is [`personal-feed-showcase-fe`](https://github.com/Evgen-Oliynik/personal-feed-showcase-fe).

## Architecture

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                              PHONE  (Expo app)                              │
│                                                                             │
│  ┌──────────────────┐  ┌───────────────────────────┐  ┌───────────────────┐ │
│  │  Feed tab        │  │  Chat tab                 │  │  Topics tab       │ │
│  │  src/app/        │  │  src/app/chat.tsx         │  │  src/app/         │ │
│  │  index.tsx       │  │  streamed answer, [n]     │  │  topics.tsx       │ │
│  │  type tabs,      │  │  citations, history,      │  │  pick ≤ 10, Save  │ │
│  │  cards, refresh  │  │  New chat                 │  │                   │ │
│  └──────────────────┘  └───────────────────────────┘  └───────────────────┘ │
│           │                       │                            │            │
│   lib/api.ts             lib/chat.ts (expo/fetch)        lib/api.ts         │
│   lib/feed-cache.ts      lib/chat-store.ts               lib/topics-store.ts│
│           │                       │                            │            │
│  AsyncStorage:  "pfs.topics" · "pfs.feed" · "pfs.chat"                      │
└───────────│───────────────────────│────────────────────────────│────────────┘
            ▼                       ▼                            ▼
   GET /feed/today?topics=…   POST /chat (SSE)          GET /topics/suggestions
            └───────────────────────┴────────────────────────────┘
                                    │
                                    ▼
                    ┌──────────────────────────────┐
                    │   Personal Feed API  :4000   │
                    └──────────────────────────────┘
```

Screens (`src/app/`) never call the network or storage themselves: they go through
`src/lib/`, which talks to the API and to AsyncStorage. Every request URL is built by
`apiUrl()` in `src/lib/config.ts` from `EXPO_PUBLIC_API_URL`. The repos share no code:
`lib/api.ts` and `lib/chat.ts` keep their own copy of the API's types, and
`lib/topics-store.ts` mirrors the API's topic-name rule.

## Tabs

Native tabs (`expo-router/native-tabs`): **Feed · Chat · Topics**. Tabs stay mounted; Feed
and Chat re-read the stored topics whenever they gain focus, so a Save on Topics reloads the
feed and applies to the next chat question. On launch with no stored topics, the app opens on Topics.

| Tab | Route | What it shows |
|-----|-------|---------------|
| Feed | `/` (`index.tsx`) | "Today's feed", the feed date, the active topics, tabs **All · Read n/10 · Watch n/10 · Listen n/10**, item cards and "That's all for today" at the end. Pull to refresh. Skeleton cards while loading. With no topics: "Pick a few topics to start your feed" and a **Choose topics** button |
| Chat | `/chat` | "Ask about today's feed": questions and streamed answers, a **New chat** button (asks to confirm, then clears the conversation) |
| Topics | `/topics` | Your topics (tap to remove), the "n/10 selected" counter, suggestions from the API (pull to refresh), a field to add your own topic, and **Save**, which stores the selection and opens the Feed |

Each card shows a type badge (Read / Watch / Listen), source, topic, relative date, duration
for videos and episodes, title, a two-line summary and a 72px thumbnail; tapping it opens
the original in the in-app browser (`expo-web-browser`).

## Chat

- **Grounded.** Answers come only from the visitor's feed and cite items as `[n]`; when the
  feed does not cover the question, the muted notice "This is not in the collected
  materials" shows.
- **Streamed.** `lib/chat.ts` posts with `expo/fetch`, whose response body is a stream on
  iOS and Android, and parses the API's Server-Sent Events (`sources`, `delta`, `done`,
  `error`) as they arrive.
- **Conversational.** Each request carries the last 6 finished question/answer pairs,
  restored ones included; rate-limited and offline turns are left out.
- **Cited sources only.** Under an answer, "Sources" lists only the items it cites, in
  citation order; `[n]` markers and the list open the item in the in-app browser.
- **Limits.** A question is at most 500 characters (longer shows "n/500 characters" and
  disables Send); with no topics, Send is disabled and "Pick topics first" shows.
- **Errors** show "The assistant is unavailable right now".

### Rate limit

The API allows `CHAT_RATE_LIMIT` (default 5) `POST /chat` requests per IP every
`CHAT_RATE_WINDOW_SEC` (default 60) seconds. Over it, the API answers `429` with a
`Retry-After` header; the turn shows the muted "You've reached request limit, try later",
and Send stays disabled for `Retry-After` seconds (60 when the header is missing or not a
whole number), then works again.

## Offline

Everything the app stores lives in AsyncStorage, on the device only:

| Key | Holds | Written |
|-----|-------|---------|
| `pfs.topics` | The saved topics, as a JSON array | On **Save** in Topics |
| `pfs.feed` | `{ feed, topics, savedAt }`: the last feed fetched, the topics it was for, and when | After every successful feed request |
| `pfs.chat` | `{ turns, savedAt }`: the last conversation (question, answer, cited sources, status of each turn) | After every turn that got an answer from the server, including errors and rate limits; removed by **New chat** |

An unreadable value counts as nothing stored.

- **Feed.** On launch the cached feed shows at once while the fresh one loads. When a
  request gets no answer, the last cached feed shows (whatever topics it was for) under the
  banner "Offline. Last update HH:mm" (an earlier day adds the date, `MMM d, HH:mm`); with
  nothing cached, "You're offline" and **Retry**. When the API answers with an error at
  launch, the cached feed stays under "Couldn't update. Last update …"; otherwise the feed on
  screen stays, or "Couldn't load the feed" and **Retry** show.
- **Chat.** The saved conversation is restored on launch. A question sent without a
  connection shows "You're offline", is not saved, shows the offline banner with the time of
  the last save (or of the failure, when nothing is saved yet), and disables Send until NetInfo reports a connection again.
- **Topics** are read from storage, so the Feed and Chat know them offline; the suggestions
  need the API.

## Tech Stack

| Layer | Technology |
|-------|------------|
| Framework | Expo SDK 58, React Native 0.88 |
| Navigation | Expo Router (file-based routes, native tabs) |
| UI | React 19, React Compiler, light and dark mode from the system setting |
| Language | TypeScript 6 |
| Storage | `@react-native-async-storage/async-storage` |
| Connectivity | `@react-native-community/netinfo` |
| Streaming | `expo/fetch` |
| Images · links | `expo-image` · `expo-web-browser` |
| Animation | `react-native-reanimated` (skeleton shimmer) |
| Tests | Jest (`jest-expo`) + React Native Testing Library |
| Lint | ESLint 9 via `expo lint` (`eslint-config-expo`) |

## Project Structure

```
personal-feed-showcase-mobile/
├── src/
│   ├── app/                    # Routes (Expo Router): every file here is a screen
│   │   ├── _layout.tsx         # Tabs, theme, first-launch redirect to Topics
│   │   ├── index.tsx           # Feed tab
│   │   ├── chat.tsx            # Chat tab
│   │   └── topics.tsx          # Topics tab
│   ├── components/
│   │   ├── app-tabs.tsx        # Native tabs Feed · Chat · Topics (app-tabs.web.tsx on web)
│   │   ├── feed-card.tsx       # Feed item card and its skeleton
│   │   ├── offline-banner.tsx  # "Offline. Last update …" / "Couldn't update. …"
│   │   ├── skeleton.tsx        # Animated loading placeholder
│   │   └── themed-text.tsx · themed-view.tsx · external-link.tsx
│   ├── lib/
│   │   ├── config.ts           # apiUrl() from EXPO_PUBLIC_API_URL
│   │   ├── api.ts              # GET /topics/suggestions, GET /feed/today; ApiError, NetworkError
│   │   ├── chat.ts             # POST /chat, SSE parsing, history, Retry-After
│   │   ├── topics-store.ts     # "pfs.topics", isValidTopicName
│   │   ├── feed-cache.ts       # "pfs.feed"
│   │   ├── chat-store.ts       # "pfs.chat"
│   │   └── format.ts           # Relative dates, durations
│   ├── constants/theme.ts      # Colors, spacing
│   └── hooks/                  # Color scheme and theme
│
├── assets/                     # Icons and splash image
├── app.json                    # Expo config
├── jest.setup.ts               # AsyncStorage and NetInfo mocks
└── .env.example
```

`*.test.ts(x)` files sit in `src/lib/` next to the code they test, and in `src/components/`
for screens (never in `src/app/`, where every file becomes a route).

## Getting Started

Requires Node.js and npm, the API running (see its README; `npm run start:dev`, port 4000),
and a simulator, an emulator or a phone.

```bash
npm ci
cp .env.example .env    # EXPO_PUBLIC_API_URL is required
npx expo start          # then press i (iOS simulator), a (Android emulator), or scan the QR code
```

`EXPO_PUBLIC_API_URL` is the API's base URL, e.g. `http://localhost:4000`. Without it, every
request fails with `EXPO_PUBLIC_API_URL is not set`. On a **physical device**, `localhost` is
the phone itself: use your computer's LAN IP instead, e.g. `http://192.168.1.20:4000`, with
the phone on the same network.

### Android emulator

- **The API address.** In the emulator, `localhost` is the emulator itself. Use
  `EXPO_PUBLIC_API_URL=http://10.0.2.2:4000`, the emulator's alias for your computer.
  `EXPO_PUBLIC_*` values are inlined into the bundle, so after editing `.env` restart with a
  cleared cache: `npx expo start --android -c`.
- **Android 17 (API 37) and newer block the local network.** An app needs the
  `ACCESS_LOCAL_NETWORK` permission to reach a private address such as `10.0.2.2` or a LAN IP.
  Expo Go declares it but does not hold it by default. Without it, every request fails before
  it leaves the emulator, and the app shows only "Couldn't load suggestions" and an empty feed.
  `adb shell` is not restricted this way, so a request from the shell still succeeds. Grant
  the permission:

  ```bash
  adb shell pm grant host.exp.exponent android.permission.ACCESS_LOCAL_NETWORK
  ```

  Grant it again after reinstalling Expo Go or wiping the emulator's data. To avoid the local
  network altogether, forward the port over loopback instead:
  `adb reverse tcp:4000 tcp:4000` with `EXPO_PUBLIC_API_URL=http://localhost:4000`.
- **Keep the chat free.** Start the API with `FAKE_EXTERNALS=1 npm run start:dev`, so the
  chat answers from a fake model and spends no OpenAI tokens.

## Scripts

### Development

| Command | Description |
|---------|-------------|
| `npm start` | `expo start`: the dev server and its QR code |
| `npm run ios` | Start and open the iOS simulator |
| `npm run android` | Start and open the Android emulator |
| `npm run web` | Start for the web (the API's CORS allows only `FRONTEND_ORIGIN`, so it does not reach the API by default) |

### Quality

| Command | Description |
|---------|-------------|
| `npm run typecheck` | `tsc --noEmit` |
| `npm run lint` | `expo lint` (ESLint) |

### Tests

| Command | Description |
|---------|-------------|
| `npm test` | Unit and component tests (Jest, `fetch`, AsyncStorage and NetInfo mocked) |

There are no device or simulator tests; checking the app on a phone is manual.

## Environment

| Variable | Required | Description |
|----------|----------|-------------|
| `EXPO_PUBLIC_API_URL` | yes | Base URL of the API, e.g. `http://localhost:4000`, or the computer's LAN IP on a physical device; inlined into the bundle. `apiUrl` throws `EXPO_PUBLIC_API_URL is not set` without it |

## Notes

- **Expo changes every SDK.** `AGENTS.md` points to the versioned Expo docs; install
  packages with `npx expo install` so versions match SDK 58.
- **Topic names** follow the API's rule: lowercase `a-z`, `0-9`, spaces and `. + # -`, 1–40
  characters, starting with a letter or digit; stored names that break it are dropped on read.
- **Uninstalling the app** clears the topics, the cached feed and the conversation; there is
  no cross-device sync.
- **Not included:** accounts, push notifications, in-app playback (cards link out).
