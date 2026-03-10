# VIDEARN Project Structure

This project is organized into several parts:

- **Root Folder**: The main application, which is a full-stack React + Express app. It also includes Capacitor configuration for building mobile apps.
- **`website/`**: A standalone copy of the frontend (React) part of the application.
- **`database_backend/`**: A standalone copy of the backend (Express + SQLite) part of the application.
- **`software/`**: Contains the Android application source code (custom WebView implementation).
- **`telegram-bot/`**: A standalone Telegram bot for checking balance and notifications.

## How to Run

### Main App (Root)
1. Run `npm install`
2. Run `npm run dev`

### Website (Frontend Only)
1. Go to `website/`
2. Run `npm install`
3. Run `npm run dev`

### Backend (API Only)
1. Go to `database_backend/`
2. Run `npm install`
3. Run `npm run dev`

### Telegram Bot
1. Go to `telegram-bot/`
2. Run `npm install`
3. Set `TELEGRAM_BOT_TOKEN` in your environment
4. Run `npm start` (or `tsx bot.ts`)
