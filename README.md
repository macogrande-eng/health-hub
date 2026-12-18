# Health Hub

A static web app (PWA) for personal health tracking. **This repo is public: it holds code only, never health data, tokens or keys.**

- Data lives in a private repo (`health-assistant`). The app reads and writes its CSV files through the GitHub API, one commit per save.
- Each device keeps its own fine-grained GitHub token (Contents read and write on `health-assistant` only), from a setup link
  `https://macogrande-eng.github.io/health-hub/#t=<token>&e=<expiry YYYY-MM-DD>&g=<Gemini key>` (the Gemini part is optional) or typed in Settings. Treat the link like a password.
- Saves made offline wait on the device and are sent in order. If another device saved first, the app reloads the file and redoes the change.
- Warning rules come from the data repo's `config/thresholds.json` and `config/targets.json`, the same ones its weekly report uses.
- Personal wording and rules come from the data repo's `config/app.json`. Nothing personal belongs in this repo.
- Times and dates are Arizona time.

The source of truth for this code is the `app/` folder of the private repo; `publish-app.bat` copies it here.
When app files change, bump the cache name in `sw.js`.
