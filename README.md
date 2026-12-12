# from zach.

A TV app for your sister's Fire TV that shows the shows, movies and books you recommend, with your handwritten-style notes and voice notes. You send picks from a private page on your phone, and she reacts from the couch.

```
your phone (web/send)  ──►  Supabase (database + voice notes)  ──►  her TV (Fire TV app → web/tv)
                       ◄──  her reactions  ◄──
```

- `web/tv/` is the TV app itself, a plain web page built for the remote.
- `web/send/` is your "Send to sis" page. Add it to your phone's home screen.
- `android/` is a tiny Fire TV app that opens the TV page full screen and can launch Netflix, Hulu and others.
- `supabase/schema.sql` sets up the database.
- `.github/workflows/` hosts the web pages on GitHub Pages and builds the Fire TV app for you.

Try them before setting anything up: open `web/tv/index.html?demo=1` and `web/send/index.html?demo=1` from a local server (`python3 -m http.server` inside `web/`). The TV page works with arrow keys, Enter and Esc.

## Setup (about 30 minutes, once)

You need three free accounts: GitHub, Supabase and TMDB.

### 1. Supabase (database)

1. Sign up at supabase.com and create a new project (any name, free plan, region close to her).
2. Open **SQL Editor**, click **New query**, paste all of `supabase/schema.sql`, and click **Run**. The result shows your **TV key**, a password the TV uses to read your picks. Copy it for step 3.
3. Go to **Authentication > Users > Add user > Create new user**. Use your email and a password, and tick **Auto confirm**. This is your login for the send page.
4. Go to **Authentication > Sign In / Providers** and turn off **Allow new users to sign up**, so you're the only one who can send.
5. Go to **Project Settings > API** and copy the **Project URL** and the **anon public** key.

### 2. TMDB (show and movie search, posters, where to stream)

1. Sign up at themoviedb.org.
2. Go to **Settings > API**, request a developer key for personal use, and copy the **API Read Access Token** (the long one). The shorter API key works too.

Book search uses Open Library, which needs no key.

### 3. GitHub (hosting and building the TV app)

1. Create a new **public** repo, for example `couchnotes`, and upload everything in this folder to it (or push it with git).
2. Go to **Settings > Pages** and set **Source** to **GitHub Actions**.
3. Go to **Settings > Secrets and variables > Actions** and add these **secrets**:
   - `SUPABASE_URL`: the Project URL
   - `SUPABASE_ANON_KEY`: the anon public key
   - `TMDB_API_KEY`: the TMDB token
   - `TV_KEY`: the TV key from step 1
4. Still there, on the **Variables** tab, optionally add `SISTER_NAME` with her name. The TV says "Hey (name)" and the send page says "Send to (name)". Without it, both say "sis".
5. Go to **Actions**, open **Deploy web app**, click **Run workflow**. Then do the same for **Build Fire TV app**. Each takes a few minutes.

### 4. Check it works

- On your phone, open `https://YOUR-GITHUB-NAME.github.io/couchnotes/send/`, sign in, and send a test pick. On iPhone, tap Share > **Add to Home Screen** so it opens like an app.
- On your laptop, open `https://YOUR-GITHUB-NAME.github.io/couchnotes/tv/?k=YOUR-TV-KEY`. Your pick should be there. Use the arrow keys and Enter.

## Installing on her TV (about 10 minutes)

Her Insignia TV runs Fire TV, which allows installing apps from outside the app store.

1. On the TV, go to **Settings > My Fire TV > About** and click the TV's name 7 times until it says you're a developer.
2. Search for and install the free **Downloader** app (by AFTVnews).
3. Go to **Settings > My Fire TV > Developer options > Install unknown apps** and turn it on for **Downloader**.
4. Open Downloader, enter this address, and install when asked:
   `https://github.com/YOUR-GITHUB-NAME/couchnotes/releases/latest/download/FromZachTV.apk`
5. Choose **Done**, then let Downloader delete the install file.
6. Find **From Zach** under Apps. Press the menu button on the remote and choose **Move** to put it on the home row.

To keep it a surprise, send a few picks before you install it.

## Letterboxd auto-picks (optional)

Anything you rate 3.5 stars or higher on Letterboxd can land on her TV automatically, using your public Letterboxd RSS feed.

1. Open `supabase/letterboxd.sql`, replace `YOUR_LETTERBOXD_USERNAME` near the bottom with your username, paste it into Supabase > SQL Editor, and click **Run**. It does a first sync right away and then checks every hour.
2. The send page gets a **Letterboxd** section with a **Sync now** button. Removing a Letterboxd pick there hides it for good.
3. To change the cutoff or stop your reviews from showing as notes, edit and re-run the settings lines at the bottom of that file (`lb_min_rating`, `lb_include_reviews`).

The feed only includes your most recent logs, so older films won't come in, but everything from here on will. Reviews flagged as spoilers and "Watched on..." entries come through without a note.

## Day to day

- Open the send page, pick Show, Movie or Book, search, add a note, optionally record a voice note (up to a minute), and tap **Send to her TV**. The TV checks for new picks every few minutes and whenever she opens the app.
- Her reactions (Watched it, Obsessed, Not for me, or Reading it and Loved it for books) show up under **Her reactions**.
- The trash button on a sent pick removes it from her TV.

## Updating

- Design or behavior changes go in `web/`. Push to `main` and the site redeploys. The TV picks up the change the next time the app opens. No reinstall needed.
- The Fire TV app only needs reinstalling if you change `android/`. Each GitHub build signs it with a new key, so uninstall the old one first. To avoid that, make a keystore once (`keytool -genkeypair -keystore debug.keystore -alias androiddebugkey -storepass android -keypass android -keyalg RSA -validity 10000 -dname "CN=Android Debug"`) and save it base64-encoded as the `ANDROID_DEBUG_KEYSTORE_B64` secret.

## If something's off

- **TV says "This TV isn't paired yet"**: the `TV_KEY` secret doesn't match the key in Supabase. Fix one of them, then rerun **Build Fire TV app** and reinstall.
- **TV or send page says "Almost ready"**: a Supabase secret is missing or wrong. Fix it and rerun **Deploy web app**.
- **"Show and movie search needs a TMDB key"**: add `TMDB_API_KEY` and redeploy.
- **The Watch button says to open the app from the home screen**: that streaming app isn't installed on the TV, or its package name differs. The list is in `android/app/src/main/java/com/fromzach/tv/MainActivity.java` (`APPS`) and in the manifest's `<queries>`.
- **Voice notes**: recording needs microphone permission in your phone's browser. iPhone records `.m4a`, which the TV plays fine.

## Privacy

Only your login can add, change or delete picks, or see reactions. The TV can read picks and add reactions only with the TV key. The key is built into the TV app, which is downloadable from your public repo, so treat picks and notes as private-ish, not secret. Voice notes are stored at random, unguessable links.
