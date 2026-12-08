# Offline Reviewer

An offline school reviewer for **Windows** and **Android**. Import your quizzes and exams (PDF or ZIP), and the app turns them into quiz and flashcard decks, grouped by course/subject. Everything stays on your device; no internet or account needed.

## Features

- **Import PDF / ZIP**: reads multiple-choice questions and picks up the correct answer from highlighted choices.
- **Auto-crop images**: crops diagrams, matrices and formulas out of pages, or from your own photos, into cards.
- **Per-subject decks**: decks are grouped by course (detected from the file name, editable). Quiz one deck or a whole subject at once.
- **Study modes**: quiz with scoring, flashcards, shuffle, bookmarks, and per-card right/wrong stats.
- **Solutions**: each card can hold a step-by-step solution. **Ask Gemini** copies the question and opens Gemini on the web (no login). Optional **Auto-solve / Solve all** uses Ollama on your PC or your own free Gemini API key, and checks each solution against the answer key.
- **Share decks**: export one deck with its solutions; classmates import it on Windows or Android.
- **Update check**: the app tells you when a new release is out.
- **Backup**: export and import your decks as a `.reviewer.json` file.

## Download

Get the latest build from [Releases](https://github.com/Dekubi/Offline-Reviewer-App/releases):

- Windows: `Offline-Reviewer-<version>-windows-x64-setup.exe`
- Android: `Offline-Reviewer-<version>-android.apk` (debug-signed; allow "install unknown apps")

## Build from source

Requires Node.js, Rust (MSVC) for Windows, and JDK 17 + Android SDK for Android.

```sh
npm install
npm test               # unit tests
npm run dev            # browser preview at http://127.0.0.1:1420
npm run desktop:build  # Windows installer -> src-tauri/target/release/bundle/nsis/
npm run android:apk    # Android APK -> android/app/build/outputs/apk/debug/
```

## Project layout

| Path | What it is |
| --- | --- |
| `src/` | Shared React + TypeScript app (UI, storage, importer) |
| `src/lib/` | PDF/ZIP importer, quiz parser, auto-crop engine (+ tests) |
| `src/db/` | Offline IndexedDB storage |
| `src-tauri/` | Windows desktop wrapper (Tauri v2) |
| `android/` | Android wrapper (Capacitor 6) |

## Privacy

Your study files are never uploaded. Do not commit school PDFs or quizzes to this repo; `.gitignore` excludes `*.pdf`, `*.zip` and `*.reviewer.json`.

## License

GPL-3.0. See [LICENSE](LICENSE).
