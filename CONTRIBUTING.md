# Contributing

Thanks for helping with The FeedLine.

## Reporting a bug or suggesting an idea

[Open an issue](https://github.com/aman0-007/theFeedLine/issues/new/choose). For a bug, include the steps to reproduce it, your browser and device, and whether you use the installed app. For security problems, see [SECURITY.md](SECURITY.md).

## Making a change

1. Fork the repository and create a branch.
2. Run `npm start` and open http://127.0.0.1:5173. There is nothing to install or build.
3. In DevTools, open Application → Service workers and tick **Update on reload**, so you see your changes straight away.
4. Make the change and check it by hand (see below).
5. Open a pull request that says what changed and why.

## Guidelines

- Use plain HTML, CSS and JavaScript modules. Please don't add dependencies or a build step.
- Views get their data from `js/services/hn.js`. They don't call the APIs directly.
- Build markup with the `html` template tag, which escapes values. HTML from the APIs must go through `sanitizeHtml`.
- Use the design tokens in `css/tokens.css` for colors, type and spacing.
- If you add, rename or remove a file the app loads, update the `SHELL` list in `sw.js`.

## What to check

There are no automated tests yet, so please try your change:

- on a phone-sized screen and a desktop one
- in the light and dark themes
- with the keyboard only
- offline, if it affects loading or saving

By contributing, you agree that your work is released under the [MIT License](LICENSE).
