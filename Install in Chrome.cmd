@echo off
setlocal
set "REELCATCH_DIR=%~dp0extension"
powershell.exe -NoProfile -Command "Set-Clipboard -Value $env:REELCATCH_DIR"
echo The extension folder path is on your clipboard.
echo In Chrome, turn on Developer mode, click Load unpacked,
echo then press Ctrl+V in the folder box and click Select Folder.
echo Use the same Chrome profile where you watch videos.
start "" "C:\Program Files\Google\Chrome\Application\chrome.exe" "chrome://extensions/"
pause
