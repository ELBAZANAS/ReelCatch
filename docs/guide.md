# ReelCatch 2.4 · Chrome on Windows

Open ReelCatch with Alt+Shift+V or the toolbar icon. After an update, refresh tabs that were already open so the new player detector can run.

## Video

YouTube watch and Shorts links, Instagram Reel links and direct media links work from the address alone. On episode pages the extension looks inside visible embedded players for direct files or streaming playlists. If the player loads late, wait for Direct file or Stream to appear. Press Play if needed. Refresh the tab once after updating. Other pages need a visible video that has played. It ignores YouTube home, search, and channel feeds, and Instagram feeds. A paused video can still qualify. The extension no longer lists background requests. On other sites, the most prominent playing video is preferred. Ads and previews can sometimes resemble a real player.

Use **Download a link** for a page or a direct media URL. Choose MP4, MKV, Original, MP3, M4A or WAV under Format before downloading a video, adding a link or queuing episodes. Original keeps the format chosen by the downloader. Video quality sets a preferred ceiling. MP4 and MKV can resize oversized direct files locally. **Smaller file** uses up to 720p, H.264 and AAC. It trades some quality and processing time for disk space. It may still need to download the full source. Original preserves the source format. Subtitles request available English, Chinese and Japanese files. Instagram Reels prefer a combined MP4 with audio. Some sites require sign-in or reject downloading. The helper does not import your browser cookies or unlock DRM.

**Save in Chrome** is a separate fallback for direct files. **Record playback** saves WebM in real time when supported, up to about 512 MB in memory. Keep the tab open and stop before navigating. Both use Chrome downloads and are outside the helper queue, history and speed settings.

## Episodes

Open an episode and choose Episodes. Review the linked episodes, choose a range or uncheck individual rows. All found resets to the links on the current page. The site might list only part of a season or include several seasons. Check the preview.

You can paste an episode URL. Replace the changing number with {ep} if needed. For example, https://example.org/show/episode-{ep}. Asterisks mark predicted URLs. The helper cannot guarantee they exist. Try one first, especially on pages that need scripts to open a player. By default, batch downloads use linked pages. For players loaded by scripts, select **Load embedded players**. ReelCatch opens one temporary muted tab at a time, checks the player for up to 45 seconds and closes its unchanged background tab. The site can see these visits. If a player asks for interaction, open that episode and press Play.

## Queue and speed

Pause keeps temporary files. Resume retrieves the source again and continues where the server and format allow. Some segments may be fetched again. If a server rejects a byte range, use Delete and start a new job only if you want to restart. Delete stops an unfinished job and removes its temporary data. Holding the queue prevents new jobs starting while active jobs finish. A connection error affects only that file. Choose Resume or submit the same single link again to retry it. Only **Hold queue** pauses the queue. Choose **Continue queue** to release it. Pending downloads from an older held queue are individually paused on update. Closing Chrome can interrupt active jobs. Check Queue after reopening.

There is no global speed or simultaneous download cap. Jobs start a fraction of a second apart. Large batches can use significant memory, CPU and bandwidth. Choose Speed beside a queued or running job to set its own KiB/s or MiB/s rate. Unlimited resets that file only. Speed changes apply during the transfer without restarting it. Rates are approximate and apply to native HTTP transfers including compatible HLS and DASH fragments. They do not control external players, browser downloads or local conversion.

## Files and privacy

The helper saves in Downloads/ReelCatch in your Windows user folder. History covers files completed by this version. Removing a history entry leaves the file in place. Missing files drop out when the helper checks your folder. Paused jobs use the .partial subfolder. Unfinished jobs retain source URLs locally in extension storage, potentially including temporary access tokens. Completed jobs retain filenames and dates without the source URL. There is no analytics service.

The extension requires HTTP and HTTPS access for video elements and stream playlists across embedded players. Use only links you trust and media you are allowed to save.
