# Security

Security fixes are made to the latest version on the `main` branch, which is what the [live site](https://aman0-007.github.io/theFeedLine/) runs.

## Reporting a problem

Please don't post the details of a vulnerability in public. [Open an issue](https://github.com/aman0-007/theFeedLine/issues/new) saying only that you have found a security problem, and the maintainer will arrange a private way to share the details.

## What matters most here

The FeedLine has no backend, accounts or API keys. It displays HTML written by Hacker News users, so the most useful reports are about getting past the sanitizer (`js/utils/sanitize.js`) or the escaping (`js/utils/html.js`).

Problems with Hacker News itself or its APIs should go to their operators.
