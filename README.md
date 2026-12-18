# Photo app — HEIC → JPG + Google Drive

A web app (PWA) for iPhone and Android. Open the link and tap **Add to Home Screen**. No app store needed.

## Plan

1. **Pick:** a file button opens the gallery and allows several photos at once. On iPhone, HEIC originals are passed in as they are.
2. **Convert:** each photo is drawn on a canvas and saved as JPG.
   - Quality is set with a 1–100 slider.
   - An optional max size (2560 / 1920 / 1280 px) keeps files small for Vinted.
   - Size is always capped at 16.7 MP, the limit for iPhone canvases.
   - Location data (EXIF/GPS) is removed.
3. **HEIC:** iPhone Safari reads HEIC itself. Android and desktop Chrome cannot, so the heic2any library is loaded from a CDN only when it is needed.
4. **Save:** "Save / Share" opens the phone's share sheet (Save to Photos, Files…). Browsers without a share sheet download the files.
5. **Drive:**
   - Sign-in uses a full-page Google redirect, with no popup, so it also works from the home-screen app.
   - Uploads go into a folder called **Vinted Fotos**, which the app creates in your Drive.
   - The `drive.file` scope only lets the app see files it made itself, never the rest of your Drive.
6. **Overwrite originals (PC Chrome/Edge only):**
   - **Choose photos** lets you pick several files. Nothing converts until you press **Convert**, so you can change quality and size first.
   - **Save / Share** then overwrites each picked `.jpg` in place, keeping its name. Files that wouldn't get smaller are left alone.
   - Google Drive keeps the old version of each file for 30 days.
   - On a phone, or for HEIC/PNG files, Save / Share opens the share sheet instead.
7. **PC:** Google Drive for desktop syncs **Vinted Fotos**. Make it "available offline", then pick it in the relister's options as the photo folder.

Files:
- `index.html`: the page
- `app.js`: what you see and do on the page
- `lib.js`: pure logic, tested in `tests/photo-app.test.js`

## One-time Google setup (you do this, about 5 minutes)

1. Go to <https://console.cloud.google.com/>, sign in with the Google account whose Drive you want to use, and **create a project** (e.g. "Photo app").
2. **APIs & Services → Library → Google Drive API → Enable.**
3. **APIs & Services → OAuth consent screen** (Google Auth Platform):
   - Choose User type **External**, give the app any name and your email as support email.
   - Leave the app in **Testing**. Under **Audience → Test users**, add your Google account.
4. **APIs & Services → Credentials → Create credentials → OAuth client ID:**
   - Application type: **Web application**.
   - **Authorized JavaScript origins** and **Authorized redirect URIs**: add both
     - `http://localhost:8080` and `http://localhost:8080/`
     - later, your hosting address, e.g. `https://<user>.github.io` and `https://<user>.github.io/<repo>/photo-app/`
5. Copy the **Client ID** (`….apps.googleusercontent.com`) into `CLIENT_ID` at the top of `app.js`.

In Testing mode, Google shows an "unverified app" warning at sign-in. Click **Continue**: it's your own app.

## Run locally

```powershell
python -m http.server 8080 --directory photo-app
```

Then open <http://localhost:8080>.

## Live site

<https://linsi2105.github.io/photo-app/>: GitHub Pages from the public repo `linsi2105/photo-app`, which holds only this folder. After changing the app here, publish it with:

```powershell
git subtree push --prefix photo-app photo main
```

## Use it on your phone

The phone needs an **https** address, because a PC on your Wi-Fi only works over http. Host the folder on GitHub Pages, Netlify or Cloudflare Pages. Add that address to the OAuth client as in step 4, then open it in Safari and choose **Share → Add to Home Screen**.
