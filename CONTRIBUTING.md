# Modifying Phone Pen

This repository is published read-only.

- The maintainer updates it when and how they choose.
- Issues are disabled. Pull requests are not accepted and will be closed without review.
- Please do not ask for push access; it is not given.

If you want to change Phone Pen - different behaviour, another look, a fix of your own - **fork the repository** and work in your fork:

```sh
git clone https://github.com/<your-account>/phone-pen-learnharness-plugin.git "<plugins>/phone-pen"
cd "<plugins>/phone-pen"
npm ci
npm run build      # writes dist/ only
```

Then refresh the plugin list in LearnHarness and enable Phone Pen; restart LearnHarness after changing already-loaded code. The type-only SDK is included in `.sdk/`, so nothing else is needed to build, typecheck (`npm run typecheck`) or test (`npm test`).

Your fork is yours: keep the `phone-pen` plugin id to have LearnHarness treat your build as the same plugin, or change `id` in `manifest.json` (and the plugin folder name) to ship it as a separate plugin. Remove the original repository topic if you do not want your fork discovered by the LearnHarness community catalog.
