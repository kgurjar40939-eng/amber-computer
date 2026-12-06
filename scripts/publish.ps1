# Publishes Amber Computer to GitHub in one go:
#   1. creates the public repository "amber-computer" under your account (or uses it if it exists),
#   2. pushes the main branch,
#   3. creates release v0.1.0 with the Windows installer and the setup guide attached.
# Sign in first with:  & "C:\Program Files\GitHub CLI\gh.exe" auth login
# Then run:            powershell -ExecutionPolicy Bypass -File scripts\publish.ps1
# Native tools write progress to stderr, so check exit codes instead of stopping on stderr.
$ErrorActionPreference = 'Continue'
$gh = 'C:\Program Files\GitHub CLI\gh.exe'
Set-Location (Join-Path $PSScriptRoot '..')

& $gh auth status
if ($LASTEXITCODE -ne 0) { throw 'Not signed in to GitHub. Run: & "C:\Program Files\GitHub CLI\gh.exe" auth login' }
$user = (& $gh api user --jq .login).Trim()
$repo = "$user/amber-computer"

git switch main
& $gh repo view $repo *> $null
if ($LASTEXITCODE -ne 0) {
  & $gh repo create amber-computer --public --source . --remote origin --description 'Amber Computer: a general-purpose AI agent for construction project teams (Kaya AI Hackathon, Track 01).' --push
  if ($LASTEXITCODE -ne 0) { throw 'Could not create the repository' }
} else {
  if (-not (git remote | Select-String -Quiet '^origin$')) { git remote add origin "https://github.com/$repo.git" }
  git push -u origin main
  if ($LASTEXITCODE -ne 0) { throw 'Could not push main' }
}

git archive --format=zip --prefix=Project-Alpha-sample-data/ -o dist\Project-Alpha-sample-data.zip HEAD sample-project docs/DATASET.md docs/dataset
$assets = @('dist\Amber-Computer-Setup-0.1.0.exe', 'docs\Amber-Computer-Setup-Guide.pdf', 'docs\dataset\Project-Alpha-sample-data.xlsx', 'dist\Project-Alpha-sample-data.zip')
foreach ($a in $assets) { if (-not (Test-Path $a)) { throw "Missing ${a}: build it first (npm run dist, npm run make-guide, npm run make-dataset)" } }
$notes = 'Windows installer for Amber Computer 0.1.0, the setup guide, and the test dataset (Excel workbook with an answer key, and the full sample project as a zip). Download Amber-Computer-Setup-0.1.0.exe, run it (if Windows SmartScreen warns: More info, Run anyway), then add a free Gemini or Groq key in Settings > AI models. See the setup guide PDF for details.'
& $gh release view v0.1.0 --repo $repo *> $null
if ($LASTEXITCODE -ne 0) {
  & $gh release create v0.1.0 @assets --repo $repo --title 'Amber Computer 0.1.0' --notes $notes
  if ($LASTEXITCODE -ne 0) { throw 'Could not create the release' }
} else {
  & $gh release upload v0.1.0 @assets --repo $repo --clobber
  if ($LASTEXITCODE -ne 0) { throw 'Could not upload the release files' }
}

Write-Host ''
Write-Host "Repository:  https://github.com/$repo"
Write-Host "Installer:   https://github.com/$repo/releases/tag/v0.1.0"
