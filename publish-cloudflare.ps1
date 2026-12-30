# Publishes your library, with public upload, to Cloudflare Pages. Run again after adding documents.
$root = $PSScriptRoot
$site = "$root\frontend\cloudflare"
$wrangler = "wrangler@4.75.0"
$env:Path = [Environment]::GetEnvironmentVariable("Path", "Machine") + ";" + [Environment]::GetEnvironmentVariable("Path", "User")
function Stop-With($text) { Write-Host $text -ForegroundColor Red; exit 1 }
function Get-StoreId {
    $out = npx --yes $wrangler kv namespace list | Out-String
    if ($out -notmatch '(?s)\[\s*(\{.*\}\s*)?\]') { return $null }
    ($Matches[0] | ConvertFrom-Json) | ForEach-Object { $_ } | Where-Object { $_.title -eq "knowledgesphere-uploads" } | ForEach-Object { $_.id }
}

Set-Location "$root\frontend"
Write-Host "1/5 Building the website..." -ForegroundColor Cyan
npm install
if ($LASTEXITCODE -ne 0) { Stop-With "npm install failed." }
$env:VITE_STATIC = "1"
$env:VITE_SHARED = "/api/shared"
npm run build -- --outDir cloudflare/dist --emptyOutDir
$failed = $LASTEXITCODE -ne 0
Remove-Item Env:\VITE_STATIC, Env:\VITE_SHARED
if ($failed) { Stop-With "The build failed." }

Write-Host "2/5 Copying your library..." -ForegroundColor Cyan
Set-Location "$root\backend"
python -m app.export_static "$site\dist"
if ($LASTEXITCODE -ne 0) { Stop-With "Export failed. Is MongoDB running?" }
# Cloudflare refuses files over 25 MB (the browser gets this one from a public CDN) and does not need _redirects
Remove-Item "$site\dist\assets\ort-wasm*.wasm", "$site\dist\_redirects" -ErrorAction SilentlyContinue

Write-Host ""
Write-Host "Everything listed above will be PUBLIC, and visitors will be able to upload." -ForegroundColor Yellow
if ((Read-Host "Publish these documents? (y/n)").Trim() -ne "y") { Stop-With "Cancelled. Nothing was published." }

Set-Location $site
Write-Host "3/5 Signing in to Cloudflare (a browser window opens the first time)..." -ForegroundColor Cyan
if ((npx --yes $wrangler whoami | Out-String) -match "not authenticated") {
    npx --yes $wrangler login
    if ($LASTEXITCODE -ne 0) { Stop-With "Sign in failed." }
}

Write-Host "4/5 Preparing upload storage..." -ForegroundColor Cyan
$id = Get-StoreId
if (-not $id) {
    npx --yes $wrangler kv namespace create knowledgesphere-uploads
    $id = Get-StoreId
}
if (-not $id) { Stop-With "Could not create the upload storage. Copy the message above and send it." }

if (Test-Path "project.txt") {
    $name = (Get-Content "project.txt" -Raw).Trim()
} else {
    $name = "knowledgesphere-" + (Get-Random -Minimum 10000 -Maximum 99999)
}
$config = @"
name = "$name"
pages_build_output_dir = "dist"
compatibility_date = "2026-03-01"

[[kv_namespaces]]
binding = "SHARED_LIBRARY"
id = "$id"
"@
[IO.File]::WriteAllText("$site\wrangler.toml", $config)

if (-not (Test-Path "project.txt")) {
    npx --yes $wrangler pages project create $name --production-branch main
    if ($LASTEXITCODE -ne 0) { Stop-With "Could not create the site. Is your Cloudflare email verified? Copy the message above and send it." }
    [IO.File]::WriteAllText("$site\project.txt", $name)
}

Write-Host "5/5 Publishing..." -ForegroundColor Cyan
npx --yes $wrangler pages deploy dist --project-name $name --branch main --commit-dirty=true
if ($LASTEXITCODE -ne 0) { Stop-With "Publishing failed. Copy the message above and send it." }
Write-Host "Checking that uploads work on the live site..." -ForegroundColor Cyan
$ready = $false
foreach ($try in 1..18) {
    try {
        $check = Invoke-RestMethod "https://$name.pages.dev/api/shared" -TimeoutSec 15
        if ($null -ne $check.ids) { $ready = $true; break }
    } catch { }
    Start-Sleep -Seconds 10
}
Write-Host ""
if ($ready) {
    Write-Host "Done. Uploads are working. Your link: https://$name.pages.dev" -ForegroundColor Green
} else {
    Write-Host "Published, but uploads did not answer yet. Wait 5 minutes and open https://$name.pages.dev/api/shared" -ForegroundColor Yellow
    Write-Host "You should see {""ids"":[]}. If not, send a screenshot." -ForegroundColor Yellow
}
