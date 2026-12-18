$key = 'HKCU:\Software\Google\Chrome\NativeMessagingHosts\local.reelcatch'
if ((Test-Path $key) -and ((Get-Item $key).GetValue('') -eq (Join-Path $PSScriptRoot 'helper\host.json'))) {
    Remove-Item -LiteralPath $key
}

