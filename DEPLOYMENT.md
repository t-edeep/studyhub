# PS5 Remote Play — GitHub Pages + Windows PC + iPad Setup Guide

This project lets you play your **PS5** (or PS4) in **Safari on your iPad** through a website hosted on **GitHub Pages**, using your **Windows PC** on the same home network as the local PS5 WebRTC bridge.

## How It Works

```text
iPad Safari (https://<your-username>.github.io/remote-play-larp/)
   │
   ├── HTTPS API & SignalR Controls ──► Cloudflare HTTPS Quick Tunnel ──► Windows PC Backend (Port 5196)
   │                                                                           │
   └── Ultra-Low-Latency WebRTC Video/Audio (Direct Home Wi-Fi UDP) ◄──────────┤
                                                                               ▼
                                                                      PS5 Console (LAN / Wi-Fi)
```

- **GitHub Pages** hosts the web app / iPad PWA (`https://nv24170.github.io/remote-play-larp/`).
- **Windows PC** runs `Start-PS5-RemotePlay.bat` (uses a built-in local SQLite database — **no Docker, no PostgreSQL, and no cloud database signup required**).
- **Cloudflare Quick Tunnel** (started automatically by `Start-PS5-RemotePlay.bat`, free with no account needed) gives your PC an instant `https://xxxx.trycloudflare.com` address so iPad Safari on `https://*.github.io` never blocks Mixed Content.
- **Direct LAN WebRTC** streams PS5 60 FPS video & audio directly over your home Wi-Fi between your PC and iPad for ultra-low latency.

---

## Step 1: Publish the Website to GitHub Pages (One-Time Setup)

1. Double-click **`Push-To-GitHub.bat`** in this folder (a GitHub sign-in window will pop up if you aren't signed in yet).
2. Open your repository on GitHub: `https://github.com/NV24170/remote-play-larp/settings/pages`
3. Under **Build and deployment → Source**, select **GitHub Actions**.
4. Wait ~1 minute for the **Deploy PS5 Remote Play Web to GitHub Pages** workflow in the **Actions** tab to turn green.
5. Your site is now live at:
   `https://nv24170.github.io/remote-play-larp/`

---

## Step 2: Prepare Your PS5 (One-Time Setup)

1. Turn on your **PS5** and make sure it is on the **same home network** (Ethernet or 5 GHz Wi-Fi) as your Windows PC.
2. On your PS5, go to **Settings → System → Remote Play** and turn **Enable Remote Play** **ON**.
3. (Optional, for waking PS5 from Rest Mode): Go to **Settings → System → Power Saving → Features Available in Rest Mode** and enable **Stay Connected to the Internet** and **Enable Turning On PS5 from Network**.

---

## Step 3: Start the PC Bridge & Play on Your iPad

1. On your Windows PC, double-click **`Start-PS5-RemotePlay.bat`** (if Windows Firewall asks for permission, click **Allow access** on Private networks).
2. Wait a few seconds until the window says **`READY! KEEP THIS WINDOW OPEN WHILE PLAYING YOUR PS5`**.
3. It will show a link like:
   `https://nv24170.github.io/remote-play-larp/#/login?backend=https://xxxx.trycloudflare.com`
4. Open that link in **Safari on your iPad** (or open `https://nv24170.github.io/remote-play-larp/`, paste the `https://xxxx.trycloudflare.com` URL into **PC Backend Connection**, and tap **Save & Test**).
5. **Create a local account** on the Register page (stored locally in your PC's SQLite database) and log in.
6. Tap **Add Device**:
   - Select your discovered **PS5** (or type your PS5's IP address).
   - Check **Needs Registration (First-time pairing)**.
   - Click **Get Account ID** (sign into PSN once and paste the redirect URL if prompted) or enter your 8-byte Base64 PSN Account ID.
   - On your PS5, go to **Settings → System → Remote Play → Link Device** to see the **8-digit PIN**, enter that PIN in the dialog, and tap **Bind**.
7. Tap **Connect** on your PS5 card, rotate your iPad to **Landscape**, and play!
   - Tap **Controls** (top-right) anytime to customize touch joystick size, button size, scale, and opacity.
   - Tap **Share → Add to Home Screen** in iPad Safari for full-screen standalone PWA mode.
