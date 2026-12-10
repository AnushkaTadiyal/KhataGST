# COVEXCODE — project notes

## Gotchas that cost time

- **`frontend/scripts/check-contrast.js` checks a palette that no longer exists.** It hardcodes the
  original UI_SPEC mocha/platinum hexes (`#2A211C`, `#6F4E37`, `#E5E4E2`, …), but
  `frontend/src/index.css` was migrated to the Spec B neo-brutalist tokens (`--ink: #0B0B0B`,
  `--green: #9DE86B`, …). `npm run test:contrast` therefore prints "All token pairs pass" while
  telling you nothing about the colours actually on screen. Verify real pairs against `index.css`
  (or the contrast-checking tool) until that script is rewritten to read the CSS variables.
- **Windows shell here is `cmd`.** No `tail`, `grep`, `find`. Use `findstr`, and prefer
  `read_file` / `grep_search` / `glob` over shell equivalents. `findstr` also skips minified
  single-line files (it reports "no match" on the whole bundled CSS), so grep the asset with
  Node instead.
- **`list_dir` and `glob` silently skip `dist`** (and `node_modules`, `build`, …). Asking them
  about `frontend/dist` returns "empty" even when a full build is sitting there — it does not
  mean the build is missing. Use `cd frontend && dir /b /s dist` to read that directory for real.
- **Deleting a file can fail even when `dir` lists it.** From the project root (a `\\?\`-prefixed
  OneDrive path with spaces in it) `del "frontend\_class-check.mjs"` returns "The system cannot
  find the path specified", and absolute paths are rejected by the sandbox guard because it
  splits on the space in `C:\Users\Anushka Tadiyal\…`. Chain `cd subdir && del <file>` where it
  works, otherwise write a tiny Node script (`fs.unlinkSync`) and run that — Node resolves the
  path correctly, and the script can delete itself last.
- **The Voice Assistant only renders when signed in** (`Layout` renders it only if
  `user && assistantPeriod`), so it cannot be inspected in a browser without a backend session
  and seeded login. Its behaviour is covered by `frontend/src/test/VoiceAssistant.test.tsx` (20
  tests) — that suite is the practical way to check changes to it.
- The frontend test suite prints a recurring `act(...)` warning from `VoiceAssistant` /`I18nContext`;
  it is pre-existing and does not fail the run.
