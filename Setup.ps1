$ErrorActionPreference = 'Stop'
$dir = Join-Path $PSScriptRoot 'helper'
$id = (Get-Content (Join-Path $dir 'id.txt')).Trim()
$python = (Get-Command python.exe).Source
$ff = & $python -I -c 'import imageio_ffmpeg; print(imageio_ffmpeg.get_ffmpeg_exe())'
if (!$ff) { throw "Install imageio-ffmpeg with Python first." }
$target = Join-Path $dir 'ffmpeg.exe'
if (!(Test-Path $target)) {
    try { New-Item -ItemType HardLink -Path $target -Target $ff | Out-Null }
    catch { Copy-Item -LiteralPath $ff -Destination $target }
}
$cmd = Join-Path $dir 'launch.cmd'
@('@echo off', ('"' + $python + '" -I -B "%~dp0host.py" %1')) | Set-Content -LiteralPath $cmd -Encoding Ascii
$manifest = Join-Path $dir 'host.json'
@{name='local.reelcatch';description='ReelCatch local media helper';path=$cmd;type='stdio';allowed_origins=@("chrome-extension://$id/")} | ConvertTo-Json | Set-Content -LiteralPath $manifest -Encoding ASCII
$key = 'HKCU:\Software\Google\Chrome\NativeMessagingHosts\local.reelcatch'
if ((Test-Path $key) -and ((Get-Item $key).GetValue('') -ne $manifest)) { throw "Another ReelCatch helper is registered." }
New-Item -Path $key -Force | Out-Null
Set-Item -Path $key -Value $manifest
Write-Host 'ReelCatch helper registered for this Windows account.'

