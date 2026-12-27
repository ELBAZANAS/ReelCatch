# ReelCatch

**Save a video from the tab you’re watching, or queue a whole series of lessons.** ReelCatch is a Chrome extension for Windows with a small local download helper.

I built ReelCatch because a page can load dozens of clips, ads and previews when the only thing I want to save is the video in front of me. ReelCatch looks for the active player and recognizable video links. You can choose a format, review a batch and manage each download without leaving the page.

| Choose a format | Check the episode list | Manage the queue |
| --- | --- | --- |
| ![Video tab with MP4, 1080p and subtitles selected](docs/video.png) | ![Four linked episodes ready for review](docs/episodes.png) | ![One running video download and one paused audio download](docs/queue.png) |
| Pick video, audio or the original format. | Uncheck anything you want to skip. | Pause a file or change its speed. |

Screenshots show the actual extension interface with sample titles and progress.

## Install on Windows

Use Chrome, Python 3.12 and Node.js on your PATH. Download and extract this repository to a permanent folder. Open PowerShell there and run the following commands.

~~~powershell
python -m pip install imageio-ffmpeg
python -m pip install --target .\helper\lib yt-dlp yt-dlp-ejs
.\Setup.ps1
~~~

Setup registers the local helper for your Windows account and places FFmpeg in the helper folder. If PowerShell blocks the script, review the file and your local script policy before continuing.

1. Open chrome://extensions in Chrome and turn on **Developer mode**.
2. Select **Load unpacked** and choose the **extension** folder inside ReelCatch.
3. Refresh any video tabs you already had open. Press **Alt+Shift+V** and look for **Ready**.

## Save your first video

Play a video you have permission to save. Open ReelCatch and check the title. Choose **MP4 video** for a video file or **MP3 audio** for sound alone, then press the download button. You can also paste a link under **Download a link**.

The extension passes your selection to a local Python helper. It uses yt-dlp to fetch the source and FFmpeg when conversion is needed. Open **Queue** to see progress or **History** to locate a finished file in **Downloads/ReelCatch**.

For smaller MP4 or MKV files, select **Smaller file**. For a series, open **Episodes** and review the links before queuing them. An asterisk marks a predicted URL that might not exist. If episodes rely on embedded players, opt in to loading them in temporary muted tabs. [See the full guide](docs/guide.md) for subtitles, speed limits, recording and interrupted transfers.

## Privacy and limits

The extension needs access to HTTP and HTTPS pages to locate players and media requests, including embedded videos. Unfinished jobs can store URLs containing temporary access tokens in local Chrome storage. Completed history keeps filenames and dates. There is no analytics service.

Some sites block downloads. ReelCatch does not import browser cookies or unlock DRM. Only save material you own or have permission to download.

To uninstall, remove the extension from Chrome and run **Remove-helper.ps1** in PowerShell from the same folder. Your saved downloads stay in place.

## License and dependencies

[Noncommercial use with credit](LICENSE). Credit ELBAZANAS and link to [ReelCatch](https://github.com/ELBAZANAS/ReelCatch) when sharing copies or adaptations. Commercial use requires written permission.

[yt-dlp](https://github.com/yt-dlp/yt-dlp), [yt-dlp-ejs](https://github.com/yt-dlp/ejs), [FFmpeg](https://ffmpeg.org/), [imageio-ffmpeg](https://github.com/imageio/imageio-ffmpeg) and [Node.js](https://nodejs.org/) are installed separately and retain their own licenses.
