# Changelog

## 0.1.1 (2026-12-08)

- **Step-by-step solutions** on every card, saved with the deck so shared decks include them.
- **Ask Gemini**: copies the question and opens Gemini on the web (no login), then paste the solution back.
- **Auto-solve / Solve all** (optional): Ollama on your PC (free, offline) or your own free Gemini API key.
- Solutions are checked against the highlighted answer key: ✓ matches, or ⚠ disagrees (double-check).
- **Export deck**: share one deck (with solutions) as a `.reviewer.json` file.
- **Update check**: the app tells you when a new version is on GitHub and links the download.

## 0.1.0 (2026-12-08)

First release.

- Windows desktop app (Tauri) and Android APK (Capacitor) from one shared app.
- Offline PDF/ZIP import with highlighted-answer detection and automatic image cropping.
- Decks grouped per course/subject, with "Quiz all" per subject.
- Quiz and flashcard modes, bookmarks, card editor, Auto-Crop Studio.
- Backup export/import (`.reviewer.json`).

Known limits: two-column PDFs and Canvas quiz exports without highlights import as questions without answer keys; set them in the card editor.
