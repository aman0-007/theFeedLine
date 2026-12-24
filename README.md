# The FeedLine

Hacker News, set in type. The FeedLine is a calm, editorial reader for Hacker News, built as an installable Progressive Web App (PWA). It works on phones, tablets and desktops.

It's plain HTML, CSS and vanilla JavaScript (ES modules), with no framework, no build step and no dependencies.

## Features

- **Feeds:** Top, New, Best, Ask HN, Show HN and Jobs, with "More stories" pagination. Points, comment counts and rankings update live, with no reload needed.
- **Story pages:** the post text, poll results and a nested comment thread. Threads can be collapsed, and a link can point to a single comment.
- **Search:** the full Hacker News archive. Filter by type (stories, comments, Ask HN, Show HN, jobs), sort by relevance or date, and narrow to a time range.
- **Author profiles:** karma, join date, about text, and the author's submissions and comments.
- **My Interests:** pick topics and add your own keywords to get a personal feed ranked by relevance and activity.
- **Reading progress and reading time:** a progress bar on story pages, "Continue where you left off", stories marked read automatically when finished, and estimated reading times.
- **Saved and History:** bookmark stories and find recently opened ones again.
- **Themes:** Auto (follows your device), Light and Dark.
- **Installable and offline:** add it to your home screen, and it opens and shows previously loaded stories without a connection.

## Getting started

You need any static file server. The included script uses Python 3:

```sh
npm start
# → http://127.0.0.1:5173
```

Or run the server directly:

```sh
python3 -m http.server 5173 --bind 127.0.0.1
```

Open the URL in a browser. To try it as an app, use your browser's **Install** or **Add to Home Screen** option.

> Serve the app over `http://localhost` or HTTPS. Service workers (offline support) don't run on other origins or from `file://`.

## Data sources

All data comes straight from two public APIs. No API keys or backend are needed.

| API | Used for |
|---|---|
| [Hacker News API (Firebase)](https://github.com/HackerNews/API) | Feeds, individual stories, user profiles, live updates |
| [HN Search API (Algolia)](https://hn.algolia.com/api) | Search, full comment threads, user activity, My Interests candidates |

Requests have timeouts, retries, caching and a limit on how many run at once. They are cancelled when you navigate away from a page.

## Project structure

```
index.html            App shell
manifest.json         PWA manifest
sw.js                 Service worker (offline support)
favicon.ico
assets/
  fonts/              Newsreader (serif) and Inter (sans)
  icons/              Favicon, app icons (incl. maskable), Apple touch icon
css/
  tokens.css          Design tokens: colours, type scale, spacing
  base.css, layout.css
  components/         One stylesheet per component
js/
  main.js             Shell, routing, global events
  router.js           Hash router (#/top, #/item/123, …)
  pwa.js              Service worker registration, offline note, pull-to-refresh
  config.js           Feeds, navigation, constants
  services/
    firebase.js       Hacker News Firebase API client
    algolia.js        Algolia HN Search API client
    hn.js             Combines both clients for the views
    normalize.js      Maps API responses to the app's data model
    library.js        Saved, history, reading progress (localStorage)
    interests.js      Topic catalogue, matching and ranking
    http.js, cache.js
  components/         Reusable UI pieces (story card, comments, rail, …)
  views/              One module per page (feed, story, search, user, …)
  utils/              Escaping, HTML sanitising, formatting, text helpers
```

## Privacy

Saved stories, history, reading progress, interests and the theme choice are stored only in your browser (`localStorage`). Nothing is sent anywhere except requests to the two public APIs above.

## Deploying

The FeedLine is a static site: upload the folder to any static host (GitHub Pages, Netlify, Cloudflare Pages, etc.).

When you change files:

1. Bump `SHELL_VERSION` in `sw.js` so installed copies pick up the update. Leave `DATA_VERSION` alone unless cached API responses become unusable, because changing it deletes readers' offline stories.
2. If you add, rename or remove a file, update the `SHELL` list in `sw.js` so it stays available offline.

During development, tick **Update on reload** in DevTools → Application → Service workers. Otherwise you'll see each change one reload late.

## Disclaimer

The FeedLine is an independent reader and is not affiliated with Y Combinator or Hacker News. Stories and discussion belong to their authors.
