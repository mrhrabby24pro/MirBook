# Baseplate

A responsive desktop and mobile starter web application connected to Firebase Authentication and Cloud Firestore, ready to push to GitHub and deploy on Vercel.

## Features
- **Responsive Shell**: Desktop sidebar navigation and mobile thumb-zone bottom tab bar.
- **Firebase Authentication**: Google sign-in (`signInWithPopup`) with automatic `/users/{uid}` profile creation.
- **Cloud Firestore**: Real-time owner-scoped collection (`/users/{uid}/records`) with hardened security rules (`firestore.rules`) and schema blueprint (`firebase-blueprint.json`).
- **Online PWA**: Installable directly from Chrome on Android or desktop as a standalone online app.

## Local Development
```bash
npm install
npm run dev
```

## Deploying to Vercel via GitHub
1. Push this repository to GitHub.
2. Import the repository in [Vercel](https://vercel.com) (Framework Preset: **Vite**, Build Command: `npm run build`, Output Directory: `dist`).
3. Deploy. `vercel.json` handles SPA routing and PWA headers automatically.
4. Open **Firebase Console -> Authentication -> Settings -> Authorized domains** and add your Vercel domain (e.g. `your-app.vercel.app`) so Google Sign-In works in production.
