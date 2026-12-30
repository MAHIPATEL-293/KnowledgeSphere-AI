# Lists files uploaded by visitors on your Cloudflare site and removes the one you choose.
$env:Path = [Environment]::GetEnvironmentVariable("Path", "Machine") + ";" + [Environment]::GetEnvironmentVariable("Path", "User")
$wrangler = "wrangler@4.75.0"
$config = "$PSScriptRoot\frontend\cloudflare\wrangler.toml"
if (-not (Test-Path $config)) { Write-Host "Run publish-cloudflare.ps1 first." -ForegroundColor Red; exit 1 }
Set-Location "$PSScriptRoot\frontend\cloudflare"
$id = [regex]::Match((Get-Content $config -Raw), '(?m)^id = "([^"]+)"').Groups[1].Value
while ($true) {
    $out = npx --yes $wrangler kv key list --namespace-id $id --remote | Out-String
    if ($LASTEXITCODE -ne 0 -or $out -notmatch '(?s)\[\s*(\{.*\}\s*)?\]') { Write-Host "Could not reach Cloudflare." -ForegroundColor Red; exit 1 }
    $keys = @(($Matches[0] | ConvertFrom-Json) | ForEach-Object { $_ } | ForEach-Object { $_.name } | Where-Object { $_ -like "u-*" })
    if ($keys.Count -eq 0) { Write-Host "No visitor uploads."; break }
    Write-Host ""
    for ($i = 0; $i -lt $keys.Count; $i++) { Write-Host "$($i + 1). $($keys[$i])" }
    $pick = (Read-Host "Number to delete (press Enter to quit)").Trim()
    if (-not $pick) { break }
    $n = 0
    if ([int]::TryParse($pick, [ref]$n) -and $n -ge 1 -and $n -le $keys.Count) {
        npx --yes $wrangler kv key delete $keys[$n - 1] --namespace-id $id --remote
        npx --yes $wrangler kv key delete "f-$($keys[$n - 1])" --namespace-id $id --remote
        Write-Host "The list can take a minute to update."
    } else { Write-Host "Type one of the numbers above." -ForegroundColor Yellow }
}
