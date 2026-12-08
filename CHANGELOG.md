# Changelog

## 0.1.2 (2026-12-08)

- **Share deck** opens the phone's share sheet (Messenger, Drive, …) on Android; backups too. On PC it saves a file.
- **Paste solution from Gemini**: after Ask Gemini, one tap saves the copied solution (with a paste box fallback).
- **Get a free key** button and a one-time tip to set up your own free Gemini key for Auto-solve.
- Importing shared deck files from chat apps no longer greys them out in the file picker.
- **Fixed:** cards with two or more choices marked correct. A highlight bleeding into the next line no longer counts; if a card still has several marked, none is marked so you can set it.
- **Fixed:** questions merged into the previous one when the PDF put the next question number at the end of an answer line (recovers missing questions and their answer keys).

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
