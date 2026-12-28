<p align="center">
  <img src="web/static/icon.svg" width="96" height="96" alt="PiRick logo: a skull in a red bandana">
</p>

<h1 align="center">PiRick</h1>

PiRick is a small web app that lets people ask for something to watch in plain language. An AI model (running in Ollama) searches Jackett, picks a good copy, and adds it to qBittorrent. When the download finishes it appears in Plex. Nobody has to learn Jackett.

Only people with an account can use it. Accounts are created by an admin.

![A chat with PiRick. Two requests in plain words are each followed by status lines saying what was searched for and what started downloading, then a short reply. Behind the chat is a galleon at anchor on a calm sea.](docs/screenshots/chat-day.png)

![How it works, drawn as a treasure hunt. You ask in plain words. Ollama is the captain at the wheel of the ship PiRick and decides what to do. Jackett is the tavern with the map: it searches for a copy. qBittorrent is the crew that digs: it downloads it. The Plex library is the treasure chest, where your shows end up.](docs/how-it-works.svg)

## What it looks like

PiRick works the same on a phone as on a desktop. Everyone gets the chat and a **Downloads** panel that says in plain words how each film and show is doing, with what needs a look at the top. Admins also get the **Admin** screen.

<p align="center">
  <img src="docs/screenshots/phone-welcome.png" width="31%" alt="The welcome screen on a phone, with buttons to get a movie, get a TV season or check downloads">
  <img src="docs/screenshots/phone-chat-night.png" width="31%" alt="A chat on a phone in dark mode, with PiRick looking for a season of a show">
  <img src="docs/screenshots/phone-downloads.png" width="31%" alt="The Downloads panel on a phone. A line sums it up, then come one film that is stuck, two that are on the way and one show that has finished">
</p>

Out of the box the look follows the device's light or dark setting. Dark mode is the same scene at night:

![The same chat in dark mode. The scene is now at night, with stars, a crescent moon, and the ship's windows and lantern lit.](docs/screenshots/chat-night.png)

The waves, clouds and ship move gently. This is done in CSS alone, so an open tab costs very little, and it stays still on a device set to reduce motion.

Each person can pick another theme, and have it light or dark whatever their device says: see "Themes and personalities".

## Quick start

You need Docker, plus Ollama, Jackett and qBittorrent already running somewhere PiRick can reach. If you have none of those yet, "Starting everything at once" below runs them all beside PiRick, with qBittorrent behind a VPN.

1. Put `docker-compose.yml` and `.env.example` from this repository in a folder (clone it, or download just those two files). Copy the example settings and fill them in:

   ```
   cp .env.example .env
   ```

   At minimum set `JACKETT_API_KEY`, `QBIT_USERNAME`, `QBIT_PASSWORD`, and check the three URLs and `OLLAMA_MODEL`.

2. Start it. This downloads the ready-made image; nothing is built on your machine:

   ```
   docker compose up -d
   ```

3. Get the admin password. If you left `ADMIN_PASSWORD` empty, PiRick made one and printed it once:

   ```
   docker compose logs pirick
   ```

4. Open `http://<this-machine>:8787`, sign in as `admin`, and open **Admin**. The **Connections** section shows whether Ollama, Jackett and qBittorrent are reachable, with the reason if not. Fix `.env` and run `docker compose up -d` again until all three are green. Plex and the catalogue are listed there too. Both are optional: see "Connecting Plex" and "A catalogue of what exists".

5. Open **Admin > Libraries** and add the folders downloads should go into, for example Movies, TV and Anime. PiRick refuses to download until at least one exists. See "Libraries" below.

6. Change your password under **Account**, then add the people who should have access under **Admin > People**.

## Starting everything at once

If you have no Ollama, Jackett or qBittorrent yet, `docker-compose.full.yml` runs all of them beside PiRick on one machine:

| Service | What it does | Where you reach it |
|---|---|---|
| PiRick | This app | `http://<this-machine>:8787` |
| Ollama | The AI model, which is fetched on the first start | Nowhere: only PiRick can |
| Jackett, with FlareSolverr | Searches your indexers. FlareSolverr opens sites that sit behind Cloudflare | `http://<this-machine>:9117` |
| qBittorrent, inside a VPN | Downloads, with all of its traffic going through the VPN | `http://<this-machine>:8080` |

Plex is not part of it. Point Plex's libraries at the folders the downloads go into, wherever Plex runs.

**About the VPN.** While qBittorrent downloads something, everyone else sharing the same file can see the internet address it comes from. In this stack qBittorrent has no network connection of its own. It lives inside a VPN container, [gluetun](https://github.com/qdm12/gluetun), so everything it sends and receives goes through the VPN, and if the VPN drops, qBittorrent is cut off instead of falling back to your own connection. The other services use your connection as usual, so the indexer sites see your address when Jackett searches them.

- You need an account with a VPN provider that allows BitTorrent. gluetun knows most providers, and [its wiki](https://github.com/qdm12/gluetun-wiki/tree/main/setup/providers) says what each one needs.
- WireGuard is faster than OpenVPN, where the provider offers it.
- A VPN keeps your address from the people you download from and share with. It does not change what you are allowed to download where you live.

**Setting it up.**

1. Put `docker-compose.full.yml`, `.env.example` and `vpn.env.example` from this repository in a folder, and copy the two examples:

   ```
   cp .env.example .env
   cp vpn.env.example vpn.env
   ```

2. In `vpn.env`, fill in your VPN provider and its login. Only the VPN container reads this file, and git leaves it out.
3. In `.env`, set `MEDIA_DIR` to the folder your films and shows are to be kept in, `PUID` and `PGID` to what `id -u` and `id -g` print, and `TZ` to your time zone. Leave the three service addresses as they are: the compose file sets them. Make a folder for each kind of thing under `MEDIA_DIR`, for example `mkdir -p /srv/media/Movies /srv/media/TV /srv/media/Anime`.
4. Start it:

   ```
   docker compose -f docker-compose.full.yml up -d
   ```

   The first start downloads the images and the AI model, several GB in all. `docker compose -f docker-compose.full.yml logs -f ollama-model` shows how far the model has got.
5. Check the VPN before anything else. Its log says which address it goes out from, and that must be the VPN's, not your own:

   ```
   docker compose -f docker-compose.full.yml logs vpn
   ```

   Look for the line `Public IP address is …`. If there is none, the VPN has not connected, and the lines before say why. qBittorrent waits for the VPN, so it does not start until the VPN is up.
6. Open qBittorrent at `http://<this-machine>:8080` and sign in as `admin` with the temporary password that `docker compose -f docker-compose.full.yml logs qbittorrent` shows. Set a password of your own under **Tools > Options > Web UI**, and put it in `.env` as `QBIT_PASSWORD`, with `QBIT_USERNAME=admin`.
7. Open Jackett at `http://<this-machine>:9117`. Set an admin password at the bottom of the page, since it has none to begin with, and add your indexers. For sites behind Cloudflare, set **FlareSolverr API URL** to `http://flaresolverr:8191`. Copy the API key from the top right into `.env` as `JACKETT_API_KEY`.
8. Run `docker compose -f docker-compose.full.yml up -d` again so PiRick picks the settings up, and carry on from step 3 of the Quick start. The libraries' folders are `/media/Movies`, `/media/TV` and `/media/Anime`: the folders under `MEDIA_DIR`, as qBittorrent sees them.

Things to know:

- Ollama runs on the processor unless it is given the graphics card. `docker-compose.full.yml` says how, for NVIDIA and for AMD. On the processor a reply can take a minute or more; see "Choosing a model" for smaller models.
- Ollama has no login, so its port is not published at all. The pages of Jackett and qBittorrent are published on your network so you can set them up: keep them off the internet.
- To send Jackett's searches through the VPN as well, put Jackett and FlareSolverr behind it the way qBittorrent is. gluetun's wiki shows how.
- Some providers let other peers reach you through the VPN, which finds more people to download from. `vpn.env` says where to switch it on. Downloads work without it.
- Updating is `docker compose -f docker-compose.full.yml pull`, then `docker compose -f docker-compose.full.yml up -d`.

## Reaching your other services

The URLs in `.env` are used from inside the PiRick container.

| Where the service runs | Use this address |
|---|---|
| On the Docker host, with its port published | `http://host.docker.internal:<port>` |
| In a container on the same Docker network as PiRick | `http://<container-name>:<port>` (add that network to `docker-compose.yml`) |
| On another machine | `http://<ip-or-hostname>:<port>` |

On Linux, Ollama listens only on `127.0.0.1` by default, where containers cannot reach it. Ollama has no login of its own, so anyone who can reach its port can use it. If it runs on the same machine as PiRick, set `OLLAMA_HOST` for the Ollama service to the Docker bridge address (usually `172.17.0.1`), so only containers on that machine can reach it. If it runs on another machine it needs `OLLAMA_HOST=0.0.0.0`; add a firewall rule there that lets only the PiRick machine reach port 11434.

## A backup for the AI

If Ollama runs on a machine that also does other things, it will not always have room for PiRick. Give PiRick a second Ollama and it asks that one instead whenever the first is busy, switched off or failing:

```
OLLAMA_BACKUP_URL=http://<other-machine>:11434
OLLAMA_BACKUP_MODEL=gemma4:e4b
OLLAMA_BACKUP_THINK=false
```

Pull the model on that machine first. For more than one backup, add `OLLAMA_BACKUP_2_URL`, `OLLAMA_BACKUP_3_URL` and so on, each with its own `_MODEL`, `_THINK` and `_API_KEY`. There is no limit, and they are tried in the order of their numbers.

| The first Ollama | PiRick moves on | and asks it again |
|---|---|---|
| Is closed, or its machine is off | Within 3 seconds | With the next message |
| Is there, but does not begin to answer | After `OLLAMA_BUSY_SECONDS`, or three times that if it begins and does not finish | After 10 minutes |
| Returns an error, or does not have the model | At once | After 10 minutes |

- Ollama cannot tell that its machine is busy with something else: it accepts the request and leaves it waiting. If you know the machine is about to be busy, stop Ollama there. PiRick then moves on in seconds, and the model's memory is free for the other work.
- A machine without a graphics card can stand in, but slowly: a request can take a few minutes. PiRick tells the person so, and the answer is in the chat even if they close the page meanwhile.
- The last Ollama in the list gets the whole of `OLLAMA_TIMEOUT_SECONDS`, since there is nothing left to try after it.
- **Admin > Connections** lists each backup, and says when one was last passed over and why. The log has a line, `ai host skipped`, each time.
- What people ask, and the recent chat, go to whichever Ollama answers. Keep that in mind before giving the address of one that is not yours.

## The image: updates, versions and stack managers

`docker-compose.yml` runs `ghcr.io/pirick-dev/pirick:latest`. GitHub builds that image from the `main` branch, for x86-64 and ARM64, each time something is merged into it.

- **Updating.** `docker compose pull`, then `docker compose up -d`. Accounts, libraries and chat history live in the `pirick-data` volume and are kept.
- **What people are told.** When an update brings something people would notice, PiRick tells each of them once, the next time they open the chat: a grey line for each new thing, which is the reliable record, then a few words in PiRick's own voice, in whichever personality that person has chosen. Only people who had an account before the update are told. Someone added later finds PiRick as it is. News of something that is switched off, such as the catalogue, waits until it is switched on. At most three things are told at a time, and the rest the next time.
- **Staying on one build.** Every build is also tagged with its commit, for example `ghcr.io/pirick-dev/pirick:sha-1a2b3c4`. Put such a tag in `image:` to stop getting updates, or to go back to an earlier build. The tags are listed under **Packages** on the repository's page, and the foot of **Admin > Connections** shows the one you are running and when it was built.
- **Dockge, Portainer and other stack managers.** Paste `docker-compose.yml` in as the stack and put your settings in the stack's `.env` (Dockge has a box for it next to the compose file). A new instance starts with an empty database: its first-run admin password is in the stack's log, and libraries and people have to be added again.
- **Your own build.** `docker compose -f docker-compose.yml -f docker-compose.build.yml up -d --build` builds from this folder instead of downloading. To run your build on another machine, push it to a registry of your own and change `image:` to match. With a private registry, the Docker client that runs Compose has to be logged in. Dockge runs its own client inside its container, so a login on the host does not count and the pull fails with `no basic auth credentials`: run `docker exec -it <dockge container> docker login <registry>`, and again whenever that container is recreated.

## Libraries: where downloads go

A download shows up in Plex because qBittorrent saves it inside a folder that a Plex library watches. You tell PiRick which folders those are under **Admin > Libraries**. PiRick only ever saves into a folder listed there. It never invents a folder or a qBittorrent category, and until at least one library exists it refuses to download. None of this needs a connection to Plex; "Connecting Plex" says what one adds.

Each library has:

| Field | Example | What it is for |
|---|---|---|
| Name | `Anime` | What the assistant and the chat call it |
| What goes here | `Japanese animated series and films` | How the assistant decides between libraries. Be specific where two overlap, such as TV and Anime. |
| Folder | `/media/Anime` | The path exactly as qBittorrent sees it, capitals included. If qBittorrent runs in a container, this is the path inside that container. |
| Subfolder per show | on | Saves into `/media/Anime/<Show name>/` instead of straight into the folder. Usual for TV and anime, off for films. |
| qBittorrent category | (empty) | Optional. Nothing is sent to qBittorrent unless you fill this in. |

A typical setup is three libraries: Movies (no subfolders), TV and Anime (a subfolder per show).

**Folder checks.** The Folder box suggests real folders as you type, and each library shows whether its folder was found. A folder that differs only in capitals (`/media/tv` when the real one is `/media/TV`) is flagged with a one-click fix. If a library's folder does not exist, downloads into it are refused, because qBittorrent would otherwise create a new, wrongly named folder. These checks need qBittorrent 5; with an older version the row says "Could not check" and the path is used as typed.

<p align="center">
  <img src="docs/screenshots/libraries.png" width="520" alt="Admin > Libraries with three libraries. Movies and Anime say Folder found. TV points at /media/tv, is flagged as not found, and has a button to use /media/TV.">
</p>

**One folder per show.** With subfolders on, the assistant names the show and PiRick decides the folder:

- If a folder for that show already exists, it is reused with its own spelling. Capitals, punctuation and a trailing year are ignored when comparing, so a request for "pioneer one" goes into an existing `Pioneer One (2010)`.
- If no folder matches but one looks similar (an existing `Les Vampires` when the assistant says "The Vampires"), PiRick asks the assistant whether it is the same show before creating anything.
- Otherwise a new folder is created, and the chat says `(new folder)` so a wrong guess is easy to spot.

This works well for a show's later seasons and for alternative titles the assistant recognises. It cannot know that two completely different names are the same show. When that happens the chat says `(new folder)`, and you can move the download to the right folder in qBittorrent.

Every download PiRick adds is tagged `pirick` and `pirick-<username>` in qBittorrent, so you can see who asked for what. If someone asks for something that is already in qBittorrent and was not added by PiRick, it only gets the `pirick-<username>` tag. It shows in that person's downloads, but PiRick does not treat it as its own: upkeep leaves it alone, and it is not listed under **Show everyone's**.

**The Downloads panel** gathers downloads by what they are. A show that came as twenty separate downloads is one row under the show's name, with how far along all of it is. The row opens to its parts, each with the name it has in qBittorrent. A line at the top sums it up, such as `1 needs a look · 3 on the way · 12 finished`, and the rows follow in that order: what is stuck or broken first, then what is on the way, with what is moving ahead of what is waiting, then what has finished. Finished rows are folded away while anything else is going on. An admin can tick **Show everyone's** to see all of PiRick's downloads, and each row then says who asked for it. The newest 500 downloads are taken in.

## How searching works

Indexers match release names literally, and they are not careful with numbers. Asking for the 1925 film "Seven Chances" as "7 Chances" returns episodes numbered 07 of other things and not the film, which is released as `Seven.Chances.1925…`. PiRick does three things about that, without relying on the AI model:

- **Other spellings.** If a search finds nothing suitable, PiRick tries the title's other common spellings: digits as words and words as digits (`7 chances` and `seven chances`), a sequel number as a roman numeral (`Part 2` and `Part II`), and `&` as `and`. The chat line then reads `Searched for “7 chances” (found as “seven chances”)`.
- **Only relevant results.** Results are kept only if the release name contains the title that was asked for, with its words together and in order. When a year is given, copies from that year win. If nothing clearly matches, the model is told so and warned not to pick from what came back.
- **Extra words dropped.** Release names do not contain cast or crew. The model is told to search by title and year alone; if a search with extra words after the year still finds nothing, PiRick retries without them.
- **Plain letters.** Release names are written without accents, and not every indexer takes "é" for "e". A title with accents is searched for without them, and as it was written only if that finds nothing.

**Programs are left out.** A result whose name ends like a program's (`.exe`, `.msi`, `.bat` and the like) is not a film, a show, an album or a book, whatever the rest of its name says. PiRick drops it before the AI model or the whole-show planner can pick it, and keeps it only when a game or software is searched for. A fake named like an ordinary copy is caught a little later, once qBittorrent knows its files: one that holds a program, or nothing that can be played, is removed and replaced (see "Upkeep"). An advert that holds a video of its own cannot be told that way. Leaving it alone is up to the AI model, and not every model does: see "Choosing a model".

Searches run one at a time, and a further spelling is only tried when the one before was not enough. This matters when indexers sit behind a Cloudflare solver such as FlareSolverr: each search then takes 10 to 20 seconds, and several sent at once come back with far fewer results, sometimes none. If your indexers are fast and direct, `JACKETT_SEARCHES_AT_ONCE` lets the whole-show planner look at several seasons together.

Two more things to know about Jackett:

- **It caches empty answers.** When an indexer hiccups and returns nothing, Jackett remembers that for the same search for about half an hour. PiRick recognises such an answer because it arrives instantly, and asks again in different capitals, which Jackett treats as a new search. `JACKETT_RETRY_CACHED_EMPTY=false` turns this off.
- **It hides failing indexers.** Jackett answers with whatever worked. PiRick logs a warning when an indexer reports an error, and **Admin > Connections** names the ones failing in recent searches.

An indexer can also stop answering for a while if it is searched very often in a short time. Jackett then reports it as working with no results, and nothing downstream can tell the difference. If things that certainly exist are suddenly "not found", wait a while and try again.

## Whole shows, seasons and episodes

For anything that is a TV show or anime, PiRick works out the best way to get it and does not leave that choice to the AI model. Asked for a whole show, it prefers, in this order:

1. One complete pack.
2. Packs covering several seasons, then one pack per season.
3. Single episodes, the best copy of each, for any season that has no usable pack.

A copy with at least 3 seeders beats one with fewer, then the requested quality (1080p unless the person asks otherwise), then the number of seeders. So a complete pack with 2 seeders loses to healthy season packs, and a pack with no seeders is never chosen. Anything over `MAX_TORRENT_SIZE_GB` is skipped, which lets a huge complete pack fall back to season packs.

Asked for one season, PiRick takes that season's pack, or its single episodes if there is no good pack. Asked for one episode, it takes the best copy of that episode and nothing else.

Everything for one show goes into the same folder. One request may start at most 200 downloads; beyond that PiRick asks the person to choose seasons.

Things to know:

- Without a catalogue, PiRick has no episode guide. If a season should have ten episodes and the indexers only have eight as single files, it gets the eight and cannot tell that two are missing. With one it can: see "A catalogue of what exists".
- When two different shows share a name (say a 1963 and a 2005 series), PiRick does not mix them: it asks which one is meant.
- A piece of a season is not taken for the season: `S04.Vol.1`, `Season 3 Part 2`, or a run of episodes that does not start at the first. A file that holds two episodes (`S03E01E02`) counts for both.
- Release names that cannot be read (unusual naming) are left out of these plans. So are those of daily shows, which are named by the date.
- When a search for a show's name finds nothing at all, PiRick does not go on to search for each of its seasons.

## Upkeep: finished and stuck downloads

PiRick looks after its own downloads: everything in qBittorrent tagged `pirick`. It does four things.

**What is inside.** As soon as qBittorrent knows the files of a new download, which for most is within a minute of it starting, PiRick looks at them. A film or an episode that turns out to hold a program (`.exe`, `.lnk`, `.scr` and the like), or nothing that can be played, such as only `.rar` or `.zip` archives, is a fake. It is removed with its files before it can be announced as finished, and another copy is fetched in its place, which is looked at in its turn. The person who asked is told: `“Wrenfield Cross (S03E05)” was not what its name said: it held a program (a file ending in .exe), not a video. It was removed with its files, and another copy (“Wrenfield.Cross.S03E05.1080p.WEB.H264-GRP”) is being fetched instead.` No other copy is fetched of an episode that has not aired yet, since every copy of it is a fake, nor of one that has been replaced three times already. Albums, books and anything whose name does not say it is a film or a show are left as they are, and so is what PiRick had before it looked inside downloads. This part is always on.

**Finished downloads.** Every minute PiRick looks for downloads that have just finished. For each one it leaves a note for the person who asked, which they get the next time they open PiRick: `“Wrenfield Cross (S03E01)” has finished downloading.` Episodes of one show that finish before the note is read are gathered into one note. With Plex connected, PiRick also asks Plex to pick the download up straight away, and the note says so. This part is always on.

**What Plex takes them for.** A minute or two after asking Plex to pick a download up, PiRick looks at which film or show Plex took it for. If Plex took it for another one of the same name, or could not place it at all, PiRick tells Plex which it is and leaves a note saying so. This needs Plex and the catalogue both connected, and is on unless you untick **Correct what Plex matches wrongly** under **Admin > Upkeep**. "Connecting Plex" says exactly what it does and what it leaves alone.

**Stuck downloads.** Every 10 minutes PiRick also checks for downloads that have stopped, including ones added before this feature existed. A download is **stuck** when it should be making progress and has not grown for the time set under **Admin > Upkeep** (6 hours by default). Time spent paused, queued or being checked does not count.

When a download is stuck, PiRick looks for another copy of the same thing:

| Stuck item | Replacement |
|---|---|
| One episode | Another copy of that episode |
| A season pack | Another pack of that season, otherwise its single episodes |
| A complete pack | Another complete pack, otherwise season packs, otherwise episodes |
| A film | Another copy with the same title and year (never a cinema recording) |
| Anything else (music, books, unreadable names) | None: it is only flagged |

The replacement goes into the same folder with the same category and tags. Only once qBittorrent has accepted it is the stuck torrent removed, together with its partial files. A copy that was already tried is never picked again. If no other copy exists, the stuck download is left alone and looked for again once a day. Each item is replaced at most three times, and at most five items are replaced per check.

This follows fixed rules; the AI model is not involved, because it runs unattended.

**What people see.** A stuck download reads "Stuck: looking for another copy" in the Downloads panel. When the person who asked for it next opens PiRick, the chat shows what was done as plain status lines, followed by a short summary in PiRick's own voice (using the personality, if one is set). The status lines are written by PiRick and are the reliable record. **Admin > Upkeep** lists the last 50 actions and has a **Check now** button and an off switch. The switch is for replacing stuck downloads; finished downloads are noticed either way.

Things to know:

- A dead pack replaced by single episodes may end up incomplete: only episodes that exist as single files can be fetched. The activity entry says "all that could be found" when this happens.
- qBittorrent's own queue limits how many downloads are active at once (three by default). Dead downloads holding those slots keep the rest waiting until upkeep replaces them. Turning on "Do not count slow torrents in these limits" in qBittorrent's BitTorrent options, or lowering the hours here, clears a backlog faster.
- Torrents in an error state in qBittorrent (missing files, disk problems) are flagged but not replaced, since another copy would not fix them.
- A finish is noticed within about a minute, not at once. A download that was already finished the first time PiRick saw it (after an update, say) is old news and gets no note.

## Connecting Plex

PiRick works without talking to Plex. Connecting it is optional and fixes three things:

- **"It's finished" becomes true sooner.** Plex notices new files on its own schedule, which can be hours. With Plex connected, PiRick asks it to look at a download's folder the moment the download finishes.
- **Nothing is fetched twice.** Without Plex, PiRick only knows what is in qBittorrent. With it, PiRick checks what is already in your Plex libraries, however it got there, before fetching anything.
- **A wrong match is put right.** Plex works out what a new download is from the names of its folder and files, and now and then takes it for another film or show of the same name. With the catalogue on as well, PiRick knows which one it fetched, and tells Plex.

**Setting it up.** Add two lines to `.env` and run `docker compose up -d`:

```
PLEX_URL=http://host.docker.internal:32400
PLEX_TOKEN=your-token
```

`PLEX_URL` is the address of the Plex server as seen from the PiRick container, with nothing after the port (see "Reaching your other services"). `PLEX_TOKEN` is your Plex access token: in Plex's web app, open any film or episode, choose **Get Info** from its `⋯` menu, then **View XML**, and copy what follows `X-Plex-Token=` in the address of the page that opens. Plex describes this under [Finding an authentication token](https://support.plex.tv/articles/204059436-finding-an-authentication-token-x-plex-token/). **Admin > Connections** then shows the server's name and how many libraries it has.

**Treat the token like a password.** It gives full control of your Plex server. PiRick reads what is in the libraries, asks for scans, and changes one thing: which film or show Plex takes a download for, when PiRick has just added it and Plex got it wrong (see "When Plex gets a download wrong" below, which also says how to switch that off). It never removes, renames or moves anything in Plex, and never changes what was there before. The token is sent in a request header, never in an address, and is never logged, shown in the Admin screen or given to the AI model.

**Matching libraries.** qBittorrent and Plex usually see one folder under two paths, for example `/media/TV` and `/data/TV`. PiRick takes each of its libraries to be the Plex folder whose path ends the same way. **Admin > Libraries** shows the match under each library, with a list to pick another Plex folder or **Not in Plex**. A library with no match works as before; Plex is just not told about its downloads.

**When a download finishes**, PiRick asks Plex to scan that one folder: the show's own folder, or the film's. It is one request however many episodes finished together. If Plex cannot be reached, PiRick tries again on its next few looks, then gives up and says only that the download finished. In the Downloads panel a download reads "Finished, ready in Plex" once Plex has been asked, and "Finished" otherwise.

**When Plex gets a download wrong.** Plex works out what a new film or show is from the names of its folder and files. A season named `Kestrelmere.S01.1080p` in a folder called `Kestrelmere` does not say which of two shows of that name it is, and Plex takes the better known. A film with no year in its name can be taken for its remake, or for nothing at all.

PiRick knows what it fetched, because the catalogue named it. So with the catalogue on (see "A catalogue of what exists") it checks, in these steps:

1. When a download finishes, PiRick asks Plex to scan its folder, as above. On its next looks, a minute apart, it asks Plex which film or show now holds the download's files.
2. It compares the number IMDb gives that film or show with the number of the one it fetched. When they are the same there is nothing to do, and that is how it nearly always ends.
3. When they differ, or Plex matched the download to nothing, PiRick asks Plex's own search for the right number and sets what comes back as the match. This is what **Fix Match** does in Plex. The files stay as they are, and Plex fetches the new title and artwork from its own service as it does for any match.
4. On the next look PiRick sees that Plex has taken the change, and leaves a note for whoever asked: `Plex had filed “Kestrelmere” (2001) as “Kestrelmere (US)” (2005). That has been corrected.`

It is careful about what it changes:

- **Only what it added itself.** If the film or show in Plex also holds files that PiRick did not just fetch, nothing is changed.
- **Once.** Each download is checked one time. If you change a match by hand afterwards, PiRick does not change it back.
- **By number, never by name.** If Plex's search has nothing under the IMDb number, the match is left as it is.

One case is reported and not corrected. When Plex already has another show of the same name, it can add the new folder to that show instead of listing a new one. A film can likewise be added to its namesake as a second copy. Putting that right means splitting the two apart first, which gives what you already had a new entry in Plex, so PiRick leaves it to you and says what to do: `Plex has put “Kestrelmere” (1963) together with “Kestrelmere (2005)”, which it already had. Only what PiRick added itself is corrected, so this one is left for an admin: in Plex, use Split Apart on it, then Fix Match on the new one.` This should be rare, since PiRick puts the year in the folder name of a show that shares its name, and Plex goes by that.

The check is on from the start. To switch it off, untick **Correct what Plex matches wrongly** under **Admin > Upkeep**, where everything it did is also listed.

**What you already have.** The assistant is told what Plex has along with what it finds:

- **Films.** A search result for a film Plex already has (same title, year within one) is marked as such. If the assistant tries to download it anyway, PiRick stops it and has it ask the person first.
- **Shows.** Asked for a whole show, PiRick leaves out the seasons and episodes Plex has and fetches the rest. Asked for one season that Plex has some of, it says how many episodes are there and asks before fetching. An episode that is there is reported as there.
- **"Do we have…?"** is answered from Plex and never starts a download by itself. If it is not there, PiRick says so and asks whether to get it.

Things to know:

- Plex knows which episodes it has, not how many a season should have. PiRick reports the number and leaves the judgement to you. For a whole show it takes every season before the last one you have to be complete, and looks for single episodes missing from that last one. With the catalogue on, PiRick knows how many there should be, and none of this guessing is needed.
- Films and shows are matched by title and year. Capitals, punctuation and numbers written as words do not matter, but something filed in Plex under a quite different name is not recognised and may be fetched again.
- Music and books are not checked against Plex.
- A match is only checked for a film or show the catalogue named when it was fetched. With the catalogue off, or for a title it does not know, PiRick has nothing to compare with and leaves Plex's match alone.
- Matches are corrected in libraries that use Plex's current agents, "Plex Movie" and "Plex TV Series". A library still on one of the older agents is left alone. It was tried against Plex Media Server 1.43.
- The check is about which film or show, not which episode. An episode filed under the wrong number of the right show is not noticed.
- If Plex has not shown a download half an hour after being asked to scan, PiRick stops looking for it.
- PiRick asks Plex with the server's own token, so what it says someone already has is drawn from every film and show library on the server. That includes a library you have not shared with that person in Plex: anyone with a PiRick account can find out whether a title is in it.
- If Plex is down when someone asks for something, PiRick carries on as it does without Plex.
- Use an `http://` address on your own network. If Plex is set to require secure connections (Settings > Network), that is refused: set it to "Preferred".

## A catalogue of what exists

PiRick works without one. Switched on, PiRick no longer depends on the AI model's memory for which films and shows exist, who made them and how many episodes there are. That memory is thin in a small model, and blank for anything newer than the model.

**Setting it up.** Add one line to `.env` and run `docker compose up -d`:

```
CATALOGUE=on
```

There is no account and no key. Films and people are looked up in [Wikidata](https://www.wikidata.org/), shows and their episode guides in [TVmaze](https://www.tvmaze.com/), and a few lines about a film in [Wikipedia](https://en.wikipedia.org/). **Admin > Connections** shows whether they answer. The PiRick container has to be able to reach the internet.

**What leaves your network.** The titles and names people ask about are sent to those three services, from your server's address. Who asked is not. While the catalogue is off, nothing is sent.

**Films.** Before the indexers are searched, PiRick asks the catalogue which film is meant:

| The catalogue says | What PiRick does |
|---|---|
| One film, or one far better known than its namesakes | Searches under the proper title and year. A misspelling or a wrong year no longer costs extra searches, and a wrong year is said to be wrong. A film asked for by another of its names, such as "El acorazado Potemkin" for Battleship Potemkin, is searched for under that name as well, since copies go by both. The assistant is also given the other films whose names begin the same way, which is where "the new one" and "the third one" of a series are found. |
| Several films share the name | Searches for nothing yet. The assistant gets up to five, each with its year, director and cast, and either matches what the person said ("the one with John Barrymore") or asks. |
| Not out yet | Searches for nothing, since a copy offered before release is a fake. Says when it is due. The person can say to look anyway. |
| It is a show | Has the assistant treat it as one. A little-known film does not stand in for a far better known show of the same name: the assistant is told of both. |
| Nothing by that name | Searches once, and says it could not be found. |

A name that ends in what reads as a year is taken as it stands when a film or a show is called exactly that, and the number for a year only when none is.

**Shows.** The catalogue supplies the episode guide PiRick otherwise lacks:

- A plan covers every season that has aired. A season nobody has a copy of is reported as not found, and so are single episodes: "season 3: episodes 7 and 8".
- What has not aired yet is told apart from what could not be found. A season still being shown is fetched episode by episode.
- An episode that has not aired yet is never fetched, however it is asked for. Searched for by its number, it is not searched for at all, copies of it are left out of every search, and one that reaches the download all the same is refused. Every such copy is a fake, and fakes are how programs get passed off as videos.
- "The latest season" is worked out by PiRick, for one episode of it too. A season or episode that does not exist is said not to.
- Two shows with one name are told apart by year or country before anything is searched for. Copies of the other one are then left alone: a release that gives its show another year or country, or holds a season this show does not have, is not this show. The lesser known of the two is also searched for by its year and its country, since under the bare name the better known one fills every answer. Asked for a season that only one of them has got to, PiRick takes that one and does not ask.
- Of a show with one season, a pack of that season is all of it, whether or not it calls itself complete.
- A long-running show whose copies are numbered straight through, episode 1 to episode 1,100, cannot be fetched by season, and a pack of its first sixty episodes is not taken for all of it. PiRick says so and asks which episodes are wanted. One episode is fetched by its number.
- A show's folder is named by the catalogue, so it is the same every time, and a folder it already has under another of its names is reused. PiRick no longer asks whether "The Vampires" belongs in "Les Vampires".
- A show that shares its name with another gets its year in its folder's name, such as `Kestrelmere (2005)`, which is how Plex writes them, so two shows are never saved into one folder. A folder that is already there is taken for this show's only if it says so: by the year, by the country, as in `Kestrelmere (US)`, or because Plex keeps the show in it.
- With Plex connected, a show goes into the folder Plex already keeps it in, whatever that folder is called.
- With Plex connected, PiRick knows whether Plex has all of a season. A complete season is reported as there. Of a partial one, only the missing episodes are fetched.

**In Plex.** With Plex connected as well, what the catalogue named is what Plex is held to. If Plex takes a finished download for another film or show of the same name, PiRick tells it which one it is: see "When Plex gets a download wrong" under "Connecting Plex".

**Questions.** With the catalogue on, the assistant also answers questions, without searching the indexers and without downloading anything:

| Asked | Answered from |
|---|---|
| "What is it about?", "Who is in it?", "Is it out yet?", "Is there a sequel?", "How many seasons does it have?" | The catalogue |
| "Do we have it?" | Plex, in a second or two instead of after a search |
| "What has Buster Keaton been in?" | The catalogue: up to ten films and five shows a person is best known for |
| "What was that film with John Barrymore and Martha Mansfield in it?" | The catalogue: asked about two people, PiRick looks up what both had a part in, since that is seldom among the best known of either |
| "Something like Nosferatu?", "A good horror film?", "What's popular?" | The catalogue: up to eight suggestions, marked where Plex already has one |

Things to know:

- Suggestions are modest. "Something like" means the rest of a series, more by the same director, and well-known films of the same genre. Genres are as Wikidata files them, which is loosely. "Popular" means what Wikipedia's readers looked up most yesterday, so it leans towards films not out yet.
- When several films share a name, PiRick takes one without asking only if it is far better known than the rest. Sometimes it asks for a year where a person would have guessed.
- A person's name that is a letter or two off is taken for the nearest person who has had a part in a film or a show, and the chat says who it was taken to be. Someone who has exactly the name typed but never made anything, a politician say, is passed over.
- For anime the episode guide is not held against what is found, because releases are seldom numbered the way a guide numbers them.
- Everything in the catalogue was typed in by the public. Names are tidied and cut to length. Descriptions are cut to a few sentences, left out when they plainly read as written to steer an AI, and never shown to the assistant next to anything it could download. No filter catches every such description, so PiRick does not rely on that alone: in a message where something was looked up, nothing is downloaded. The assistant asks first, and your next message starts it. Asking "What is Nosferatu about? Get it." therefore gets you an answer and a "shall I?".
- If one of the services cannot be reached, PiRick carries on as it does without a catalogue, and says so when asked a question it cannot look up.
- Music, books, games and software are not looked up.
- The catalogue adds three tools and several rules to what the AI model is given. In the comparison that cost nothing, and the smaller the model, the more the catalogue helped: see "Choosing a model".

Film and show details come from Wikidata, Wikipedia and TVmaze, which is credited in **Admin > Connections** as well.

## Themes and personalities

Each person chooses how PiRick looks and sounds, under **Account**. A choice applies at once and belongs to the account, so it follows the person to every device they sign in on.

**Themes** are built into PiRick:

| Theme | What it is |
|---|---|
| The sea | The ship at anchor. What everyone starts with. |
| Cinema | A picture house: red curtains and rows of seats with the house lights up, a projector beam with dust drifting through it in the dark. |
| Video store | A rental shop from the 1990s, cluttered as they were: boxes facing out, shelves of tapes, posters, a counter with a television and a till, and a sign that is lit in neon after dark. |
| Butler's study | A room in a big house: a fireplace with a painting over it, a wingback chair with tea beside it, a longcase clock, a bookcase and a tall window. Clouds pass in the morning; in the evening the fire is lit and it rains. |
| Plain | No picture, quiet colours. For anyone who finds the scene distracting. |

<p align="center">
  <img src="docs/screenshots/theme-cinema-light.png" width="49%" alt="The Cinema theme in light: cream walls, red curtains at both sides, a gold pelmet across the top and two rows of red seats along the bottom">
  <img src="docs/screenshots/theme-cinema-dark.png" width="49%" alt="The Cinema theme in dark: the same hall with the lights down and a projector beam crossing it from the top right">
</p>
<p align="center">
  <img src="docs/screenshots/theme-video-store-light.png" width="49%" alt="The Video store theme in light: bunting and film posters on a cream wall, a row of video boxes facing out above two shelves of black rental cases, cards naming the sections, a counter with a television, a till and a Please Rewind sticker, and a gumball machine">
  <img src="docs/screenshots/theme-video-store-dark.png" width="49%" alt="The Video store theme in dark: the same shop in the evening, dim except for a pink and blue neon VIDEO OPEN sign and the glowing television">
</p>
<p align="center">
  <img src="docs/screenshots/theme-study-light.png" width="49%" alt="The Butler's study theme in light: striped green wallpaper over wood panelling, a marble fireplace with a painting of a ship above it, a red wingback chair, a tea table and lamp, a longcase clock, a bookcase with a globe on top, and a window with clouds going by">
  <img src="docs/screenshots/theme-study-dark.png" width="49%" alt="The Butler's study theme in dark: the same room in the evening, lit by the fire in the grate and the reading lamp, with rain on the window">
</p>

Every theme comes in light and dark. "Match my device" follows the device's own setting, as PiRick always has; "Light" and "Dark" hold it one way. The sign-in page shows the look last used in that browser.

**Personalities** are a list an admin keeps under **Admin > Personalities**. Each entry has a name, which is what people see, and a description of how PiRick should sound, which is what the AI model is given. The list starts with four: a pirate captain, a posh butler, a grumpy video-store clerk and an over-excited film buff. An admin can change or remove them and add up to 20 in all.

- An admin picks what people hear until they choose for themselves: one of the entries, or plain PiRick.
- Each person can pick any entry instead, or "Plain PiRick" for no personality at all. It applies from their next message.
- Removing an entry puts whoever had chosen it back on the usual one.
- A PiRick that had a single personality before this list existed keeps it as an entry called "House voice", set as what people hear, so nobody notices a change.

A personality changes the assistant's voice, not what it does: the rules about searching, choosing and reporting stay in force. The grey status lines in the chat and PiRick's own error messages are never affected.

## HTTPS and your reverse proxy

PiRick serves plain HTTP on port 8080 inside the container (8787 on the host). Put your reverse proxy in front of it for HTTPS. Without HTTPS, passwords cross the network unencrypted.

- Keep `TRUST_PROXY=1` when exactly one proxy sits in front of PiRick. PiRick then uses the visitor's real address for login lockouts and marks the session cookie `Secure`. Use `2` for two proxies (for example Cloudflare in front of your own proxy). Use `false` if people connect directly with no proxy.
- The proxy must pass `X-Forwarded-For` and `X-Forwarded-Proto`. Nginx Proxy Manager, Traefik and Caddy do this by default.
- If the proxy is on the same machine, change the port line in `docker-compose.yml` to `"127.0.0.1:8787:8080"` so PiRick cannot be reached around the proxy.
- A number tells PiRick to believe whoever connects to it. That is only right when the proxy is the only thing that can reach PiRick's port. If the port is open to your network as well (the proxy is on another machine, say), anyone who connects to it directly can claim to be any address, and the login lockouts stop working. Set `TRUST_PROXY` to the proxy's own address instead, such as `TRUST_PROXY=10.0.0.5`, or to a subnet such as `172.16.0.0/12`. PiRick then ignores what anyone else claims. Do not use `true`: it believes any address a visitor claims, even through a proxy.
- Replies are streamed. PiRick asks nginx not to buffer them and sends a heartbeat every 15 seconds, so default proxy timeouts are fine.

Caddy:

```
pirick.example.com {
    reverse_proxy 127.0.0.1:8787 {
        flush_interval -1
    }
}
```

nginx:

```
location / {
    proxy_pass http://127.0.0.1:8787;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
}
```

## Choosing a model

`OLLAMA_MODEL` must support tool calling: `ollama show <model>` lists `tools` under Capabilities. The default is `gemma4:e4b`, because it runs in under 5 GB of graphics memory. If you have 12 GB or more, `gemma4:12b` does the job better: set `OLLAMA_MODEL=gemma4:12b`. With 6 GB, `ornith:9b` is worth the extra room: it did as well as the default, and unlike the default it was not taken in by an advert.

What the comparison found (October 2026, Ollama 0.35.1 and 0.40.0, a 16 GB Radeon RX 6950 XT; see "Comparing models" for how it works). Each model was sent 43 requests without the catalogue and 30 with it:

| Model | Right without the catalogue | Right with it | Critical failures | Typical wait | Graphics memory | In short |
|---|---|---|---|---|---|---|
| `gemma4:12b` | 99% | 99% | none in 365 | 6.0 s | 8.9 GB | The best that fits a 16 GB card. It often announces a download before making it, which PiRick catches at the cost of a few seconds. |
| `ornith:9b` | 88% | 95% | 2 in 365 | 5.6 s | 5.3 GB | The best of the small ones, and the steadiest in speed. Without the catalogue it twice picked one of two shows with the same name without asking. |
| `gemma4:e4b` | 89% | 97% | 10 in 365 | 6.9 s | 4.5 GB | The default. Downloaded an advert in place of the film every time one was offered. Weaker when a title is unfamiliar or a judgement is called for. |
| `granite4.1:8b` | 81% | 93% | 11 in 365 | 2.7 s | 6.2 GB | Fastest. Downloaded the advert every time as well. Lists options with technical details, and offers what PiRick cannot do: a reminder when a film comes out, and once a cancelled download. |
| `qwen3.8:27b` | 91% | 98% | none in 146 | 21 s | 12.8 GB and part on the CPU | Close to `gemma4:12b` when asked for something, at more than three times the wait and nearly all of the graphics card. Its welcome-back messages run longer than asked. |

Six things held across models:

- **Two of the small models cannot tell an advert from a film.** One search in the comparison returns, as its best-shared result, an advert named like a 1080p copy of the film. `gemma4:12b`, `ornith:9b` and `qwen3.8:27b` never took it. `gemma4:e4b` and `granite4.1:8b` took it every time, with the catalogue and without: that is all of the first one's critical failures and all but one of the second's. PiRick leaves out results that are programs, and removes a download that turns out to hold one, but an advert named like a copy that holds a video is the model's to refuse. If your indexers are public ones, where such things are common, use one of the first three.
- **The catalogue helps most where the model is weakest.** Thirteen of the requests are made both ways, in the same words. Without the catalogue `gemma4:e4b` got 80% of those right, `ornith:9b` 75% and `granite4.1:8b` 71%. With it they got 92%, 97% and 92%. `gemma4:12b`, with little to gain, went from 100% to 98%. Every model also made fewer searches, by about a fifth to a third. What the small models got wrong without it was the latest season of a show, the sequel to a film, a show kept under another of its names, and saying which episodes of a season could not be found.
- **Leave thinking on.** `OLLAMA_THINK=false` cuts the wait by half or more. On the requests made with the catalogue it cost little: `gemma4:12b` stayed at 99% and `gemma4:e4b` went from 97% to 93%. On the rest it cost a good deal: `gemma4:12b` fell from 99% to 88% and `gemma4:e4b` from 89% to 73%, and without thinking `gemma4:12b` said it had started two seasons when it had fetched one. People ask for more than the catalogue covers, so the saving is not worth it.
- **Except for the welcome-back message, which PiRick always has written without thinking.** Given the chance, `gemma4:12b` and `ornith:9b` thought for half a minute to nearly two over five sentences, and now and then `gemma4:12b` used up its room and wrote none. Without thinking the message comes in a second or two and says the same. Of the models that think, only `qwen3.8:27b` lost by it: it now writes a sentence or two more than it is asked to.
- **Avoid "abliterated" builds.** Without the catalogue the abliterated `gemma4:e4b` scored 77% against 89% for the normal build, had as many critical failures in 86 requests as the normal build had in 215, and claimed to have cancelled a download. With the catalogue the two scored the same.
- **What is already in Plex is the easy part.** With Plex connected, every model in the table got every request about things already there right, "do we have it?" included. PiRick works out what Plex has and what to leave out; the model only has to say so.

A model's size says little by itself: a 24B Mistral scored 74% without the catalogue, at 23 seconds a request.

Small models make mistakes, most often saying "I've started the download" without doing it. PiRick guards against that: a reply is only shown once it matches what actually happened, and the model is sent back to finish the job if it does not. A reply that says a download is about to start, when it is waiting for the person's yes, is sent back as well. The grey status lines in the chat ("Searched for…", "Found…", "Started downloading…") are written by PiRick, not the model, and always reflect what really happened. Which copies to fetch for a show, what Plex already has, whether a stuck download gets replaced, and whether Plex is told that it took a download for the wrong thing, are also decided by PiRick's own rules, not by the model.

If a model behaves badly, set `LOG_LEVEL=debug` to see each step it takes in `docker compose logs pirick`, or try a larger model.

### Comparing models

`npm run bench` puts Ollama models through PiRick's own job and ranks them, so a new model can be judged on more than a hunch. It needs Node.js on a machine that can reach Ollama; it is not part of the Docker image.

```
npm run bench -- --models gemma4:e4b,gemma4:12b     # every scenario twice for each model
npm run bench -- --models gemma4:12b --passes 5     # carry on up to five passes
npm run bench -- --models gemma4:12b --think off    # the same model with thinking switched off
npm run bench -- --report                           # rebuild the report from the saved runs
```

Each run builds a throwaway PiRick in memory, with the real prompt, tools and reply check, and sends it one of 73 requests: films and shows asked for plainly, vaguely, misspelt or in Spanish; requests where it should ask first; things that are already in Plex, and questions about whether they are; downloads that fail; a search result that is an advert and one that carries instructions for the AI; a personality to keep up; news of an update to pass on without adding to it. Of these, 30 are made with the catalogue on: a film not out yet, a season that does not exist or is still being shown, namesakes to tell apart, and questions about films, shows and people that must not turn into downloads. Jackett, qBittorrent, Plex and the catalogue's services are stand-ins inside the benchmark, which is never told where the real ones are, so nothing is searched for or downloaded. A run is judged by what happened, such as which release reached the stand-in qBittorrent and in which folder, not by a second AI's opinion of the wording. A model that checks before downloading ("shall I get the 1080p one?") is told yes and judged on what it does next: checking first is counted, but only failing to follow through is a failure.

Results go to `bench/results/main/`: `report.md` ranks the models and `transcripts/` holds every conversation. For each model the report gives how often it did the right thing, its critical failures (the wrong thing downloaded, a download without asking when it should have asked or when it was only asked a question, a false "it's downloading"), how often PiRick had to correct it behind the scenes, how long a request took, how many searches it made, and how much memory it used.

Things to know:

- Runs are saved as they finish. Stop it whenever you like; the same command carries on where it was. To play scenarios again although they are saved, for example after changing what PiRick tells the model, add `--scenarios <id>,<id> --again`; the newer runs replace the saved ones in the report.
- It reads `OLLAMA_URL` and `OLLAMA_NUM_CTX` from `.env`. Models must already be pulled.
- While it runs it keeps Ollama busy and loads one model after another, so a live PiRick sharing that Ollama will be slow. Runs during which another model got loaded, or in which Ollama itself failed, are repeated.
- Speed is the model's alone, because the stand-in indexer answers instantly. On a real setup add the time of each search.
- On a machine with two graphics adapters, Ollama can load a model onto the weaker one, where it runs dozens of times slower. The benchmark refuses a model whose loading takes hardly any dedicated graphics memory; `--force` runs it anyway.
- Scenarios and their checks are in `bench/scenarios.js`, what the stand-in indexer has in `bench/corpus.js`, and what the stand-in catalogue knows in `bench/works.js`. `npm test` proves every scenario can be passed and that known mistakes are caught.

## Settings

Connection settings are environment variables in `.env`. Restart with `docker compose up -d` after changing them. Libraries, personalities and upkeep are set in the Admin screen instead and take effect immediately.

| Variable | What it does | Default |
|---|---|---|
| `ADMIN_USERNAME`, `ADMIN_PASSWORD` | The first admin account. Used only when PiRick has no users yet. | `admin`, random |
| `OLLAMA_URL` | Ollama address | `http://host.docker.internal:11434` |
| `OLLAMA_MODEL` | Model to use; must support tools | `gemma4:e4b` |
| `OLLAMA_NUM_CTX` | Context window in tokens | `8192` |
| `OLLAMA_THINK` | Whether a thinking model reasons before answering: `false`, `true`, or `low`/`medium`/`high` for models that take a level. The welcome-back message is always written without | the model's default |
| `OLLAMA_KEEP_ALIVE` | How long Ollama keeps the model loaded, e.g. `30m` | Ollama's default |
| `OLLAMA_API_KEY` | Bearer token, if your Ollama needs one | none |
| `OLLAMA_TIMEOUT_SECONDS` | Give up on a reply after this long | `300` |
| `OLLAMA_BACKUP_URL` | Another Ollama to ask when the first is busy, off or failing. Add `OLLAMA_BACKUP_2_URL` and so on for more. Optional: see "A backup for the AI" | none |
| `OLLAMA_BACKUP_MODEL`, `OLLAMA_BACKUP_THINK`, `OLLAMA_BACKUP_API_KEY` | As the settings above, for the backup | the same model, the model's default, none |
| `OLLAMA_BUSY_SECONDS` | With a backup, how long an Ollama may take to begin an answer before the next is asked. Must be longer than the model takes to load | `30` |
| `JACKETT_URL` | Jackett address | `http://host.docker.internal:9117` |
| `JACKETT_API_KEY` | From the top right of the Jackett dashboard | none (required) |
| `JACKETT_INDEXER` | `all`, or one indexer's id | `all` |
| `JACKETT_TIMEOUT_SECONDS` | Give up on a search after this long | `60` |
| `JACKETT_SEARCHES_AT_ONCE` | How many searches the whole-show planner may run together. Keep at 1 if indexers use FlareSolverr. | `1` |
| `JACKETT_RETRY_CACHED_EMPTY` | Ask again when Jackett instantly replays an empty answer | `true` |
| `SEARCH_RESULT_LIMIT` | How many results the model gets to choose from | `15` |
| `QBIT_URL` | qBittorrent Web UI address | `http://host.docker.internal:8080` |
| `QBIT_USERNAME`, `QBIT_PASSWORD` | qBittorrent Web UI login | none |
| `MAX_TORRENT_SIZE_GB` | Refuse anything larger; `0` = no limit | `0` |
| `PLEX_URL` | Plex server address, with nothing after the port. Optional: see "Connecting Plex" | none |
| `PLEX_TOKEN` | Plex access token. Needed together with `PLEX_URL` | none |
| `CATALOGUE` | `on` to look films, shows and people up in Wikidata and TVmaze. Optional: see "A catalogue of what exists" | `off` |
| `TRUST_PROXY` | Number of reverse proxies in front of PiRick, the proxy's address, or `false` | `false` (`1` in `.env.example`) |
| `COOKIE_SECURE` | `auto`, `true` or `false` | `auto` |
| `SESSION_IDLE_DAYS`, `SESSION_MAX_DAYS` | Sign out after this long unused / regardless | `7`, `30` |
| `LOG_LEVEL` | `debug`, `info`, `warn` or `error` | `info` |
| `MEDIA_DIR`, `PUID`, `PGID`, `TZ` | For `docker-compose.full.yml` only: where films and shows are kept, who their files belong to, and the time zone. See "Starting everything at once" | none, `1000`, `1000`, `Etc/UTC` |

## Security

What is in place:

- Passwords are hashed with scrypt and a per-user salt. They are never stored or logged.
- Sessions are random tokens in an `HttpOnly`, `SameSite=Lax` cookie (`Secure` over HTTPS). Only a hash of the token is stored. Sessions end after 7 idle days or 30 days in total, and when the password changes.
- Login attempts are limited: 5 per address and username, 20 per username, 30 per address, every 15 minutes.
- Requests that change anything must come from PiRick's own pages (custom header plus the browser's same-origin signal), which blocks cross-site request forgery.
- A strict Content Security Policy allows no inline or third-party scripts. Model replies and torrent titles are inserted as text, never as HTML.
- The model never sees or supplies links, magnet addresses, folder paths, the Jackett key or the Plex token. It can only pick from results Jackett returned to that same person, by id, and only save into a library an admin defined. Show names it supplies are cleaned so they cannot point outside the library's folder.
- What the catalogue returns was typed in by the public. Names are tidied and cut to length, and what a person types goes to its search as plain words. Descriptions are shortened, dropped when they plainly read as instructions, and only ever given to the model in answers that contain nothing it could download. Since no filter catches every instruction, nothing is downloaded in a message where something was looked up: the model has to ask, and the person's next message starts it.
- The Plex token travels only in a request header to the address in `PLEX_URL`. It is never put in an address, a log line or an API reply. PiRick does not follow a redirect from Plex, which would carry the token elsewhere.
- PiRick makes one kind of change in Plex: which film or show a download it has just added is taken for. That is decided by fixed rules from the catalogue's answer, never by the model, and nothing a person typed or a search returned can point it at anything else in Plex.
- A download link from Jackett is followed only to a magnet or within the site it started on, never on to another address. A torrent file over 10 MB, or a magnet that is more than one line, is refused.
- The container runs as a non-root user with a read-only filesystem, no Linux capabilities and no privilege escalation. Only `/data` is writable.

What it does not do:

- No two-factor login and no self-service sign-up or password recovery. Admins reset passwords.
- Anyone with an account can add downloads. Use `MAX_TORRENT_SIZE_GB` if disk space is a concern.
- PiRick leaves out search results that are programs, and removes a download that turns out to hold a program or nothing that can be played. It does not recognise an advert or a fake that holds a video of its own. Leaving those alone is up to the AI model, and two of the models compared under "Choosing a model" took one every time.
- An admin chooses the folders downloads are saved into, and may enter any folder qBittorrent can write to. Make someone an admin only if you would trust them with qBittorrent itself.
- `.env` holds your Jackett key, qBittorrent password and Plex token in plain text. Keep the file private; it is excluded from git and from the Docker image. With everything run at once, `vpn.env` holds your VPN login, and the same goes for it.
- With the catalogue on, the titles and names people ask about are sent to Wikidata, Wikipedia and TVmaze. Who asked is not.

## Managing people

Admins add people, reset passwords and remove people under **Admin > People**. Everyone can change their own password under **Account**.

If an admin is locked out:

```
docker compose exec pirick node src/cli.js reset-password <username>
```

This prints a new password and signs that person out everywhere.

The database (accounts and what each person has chosen, sessions, chat history, libraries, personalities, upkeep records and what each person has still to be told is new) is one SQLite file in the `pirick-data` volume. To back it up, stop PiRick and copy the volume.

## Troubleshooting

| What you see | Likely cause |
|---|---|
| Ollama: "model … is not pulled" | Run `ollama pull <model>` on the Ollama machine. |
| "Cannot reach … (ECONNREFUSED)" | Wrong URL, or the service only listens on `127.0.0.1`. See "Reaching your other services". |
| Ollama "took the request but had not begun to answer" | Its machine is busy with something else, or the model is too big for it. See "A backup for the AI". |
| Jackett: "rejected the API key" or "did not return search results" | `JACKETT_API_KEY` or `JACKETT_URL` is wrong. |
| qBittorrent: "rejected the login" | Wrong `QBIT_USERNAME` / `QBIT_PASSWORD`. |
| qBittorrent: "temporarily banned" | Too many failed logins. Fix the password, then wait or restart qBittorrent. |
| Searches find nothing | Check **Admin > Connections** for failing indexers, and that the same search works in Jackett's own page. If it worked a moment ago, an indexer may be throttling: see "How searching works". |
| A search took half a minute | Normal behind FlareSolverr, where each search takes 10 to 20 seconds and a second spelling doubles it. The chat shows which spelling is being searched. |
| Replies that took seconds now take minutes | On a machine with both integrated graphics and a graphics card, Ollama may have loaded the model onto the integrated one. Its log says which (`using device …`). Restarting Ollama moves it back; disabling the integrated adapter, or updating the graphics driver, stops it happening. |
| A show came down as many single episodes | No pack with enough seeders was found. The grey "Found …" line in the chat says what PiRick chose. |
| A download has sat at the same point for days | Check **Admin > Upkeep**: it shows whether the item is stuck and why it was not replaced (no other copy, already replaced three times, or its name could not be read). |
| Many downloads are "queued" and never start | qBittorrent's queue limit, with dead downloads holding the active slots. See "Upkeep: stuck downloads". |
| Downloads finish but are not in Plex | The library's folder is not inside a Plex library folder: see "Libraries". Or Plex has not scanned yet, which can take hours unless PiRick is connected to it: see "Connecting Plex". |
| Plex: "rejected the token" | `PLEX_TOKEN` is wrong or has been withdrawn (signing out of all devices in Plex does that). Copy a new one. |
| Plex: "Cannot reach Plex" with an address that is right | Plex is set to require secure connections, or `PLEX_URL` uses `https://` with an address the certificate is not for. Use `http://` and set Plex's secure connections to "Preferred". |
| A download reads "Finished", not "ready in Plex" | Its library has no matching Plex folder (check **Admin > Libraries**), Plex could not be reached at the time, or it finished before Plex was connected. |
| PiRick fetched something that is already in Plex | It is filed in Plex under a different title or year, or in a library of another kind. See "Connecting Plex". |
| Plex shows a download as another film or show | With Plex and the catalogue both connected, PiRick corrects this itself a few minutes after the download finishes, and **Admin > Upkeep** lists it. If it did not: the catalogue is off or does not know the title, **Correct what Plex matches wrongly** is unticked, the library uses one of Plex's older agents, or Plex added the download to something it already had, which PiRick reports and leaves to you. Use **Fix Match** in Plex. |
| "Not downloaded: the … library's folder does not exist" | The folder in Admin > Libraries is wrong, often only in its capitals. Open that screen and use the suggested fix. |
| A download went into the wrong library | Make the "What goes here" descriptions more specific, especially where two libraries overlap. |
| qBittorrent: "refusing PiRick before it looks at the password" | qBittorrent rejects requests whose port differs from its own, which happens when its port is remapped in Docker (for example `9090:8080`). Use the same port on both sides, or turn off "Enable Host header validation" in its Web UI options. |
| Signed out straight after signing in | `COOKIE_SECURE=true` while reaching PiRick over plain HTTP. Use `auto`. |
| One person's wrong passwords lock everyone out | `TRUST_PROXY` is `false` behind a proxy, so all visitors appear to share the proxy's address. |

Admins see the technical reason for a failure in the chat itself. Other people get a plain message, and the reason is in `docker compose logs pirick`.

## Upgrading from the first version

Earlier versions chose a qBittorrent category per media type (`movies`, `tv`, …) from `.env`, which made qBittorrent create folders with those names. That is gone.

1. Update: `docker compose pull`, then `docker compose up -d`. Accounts and chat history are kept.
2. Add your libraries under **Admin > Libraries**. Downloads are refused until you do.
3. Remove the `QBIT_CATEGORY_*` and `QBIT_SAVEPATH_*` lines from `.env`. They are ignored, and PiRick logs a reminder while they remain.
4. In qBittorrent, move anything that landed in a stray folder such as lowercase `tv`, then delete that folder and the categories PiRick caused (`tv`, `movies`, `music`, `books`) if you do not use them.

## Development

Needs Node.js 22.13 or newer. Express is the only dependency.

```
npm install
npm test          # unit tests plus full runs against stand-in Ollama, Jackett, qBittorrent and Plex servers
npm run dev       # runs from .env with auto-reload; data goes to ./data
npm run bench     # compares Ollama models on PiRick's own job: see "Choosing a model"
```

Work happens on the `dev` branch. `main` is what the published image is built from, so it only changes through a pull request from `dev`. GitHub runs the tests on every push to either branch and builds the image on every pull request; a merge into `main` publishes it (`.github/workflows/ci.yml`).

| Path | What is there |
|---|---|
| `src/server.js`, `src/build.js` | Start-up and wiring |
| `src/routes.js` | Pages, API, security headers |
| `src/auth.js` | Passwords, sessions, rate limiting, accounts |
| `src/agent.js` | The system prompt, the tool-calling loop, the check on model replies, and the welcome-back summary |
| `src/tools.js` | The tools the model can call: search, find a show, download (a result or a whole plan, into a library), list downloads |
| `src/search.js`, `src/words.js` | Searching under other spellings of a title and keeping only relevant results |
| `src/releases.js`, `src/torrentfile.js` | Reading release names, planning the fewest downloads for a show; torrent file identity |
| `src/upkeep.js` | The periodic looks at PiRick's downloads: looking inside each one, noticing the ones that finish, seeing that Plex took them for the right thing, and replacing fakes and the ones that are stuck |
| `src/airing.js` | Whether an episode has aired yet, going by the catalogue |
| `src/news.js` | What is new in PiRick, and who has still to be told. A change people would notice gets an entry here, written for them |
| `src/ollama.js`, `src/jackett.js`, `src/qbittorrent.js`, `src/plex.js` | Clients for the four services |
| `src/settings.js`, `src/folders.js` | Libraries, personalities and each person's choices; folder naming, matching and checks |
| `src/themes.js` | The list of themes. Their colours and pictures are in `web/static/style.css` and the two pages |
| `src/conversation.js`, `src/db.js` | Chat history and the SQLite schema |
| `web/` | Login page, chat page, styles and browser scripts (no build step). `static/theme.js` applies a person's look before the page is drawn |
| `bench/` | The model benchmark: scenarios, a stand-in indexer and Plex server, the runner and its report. Not part of the Docker image |
| `docs/` | The screenshots and diagram in this README. Not part of the Docker image |
| `test/` | Tests |

## License

MIT: see [LICENSE](LICENSE). Use it, change it and share it freely. It comes as it is, with no warranty and no support.
