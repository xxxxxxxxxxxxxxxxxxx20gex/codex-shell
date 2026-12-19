param([Parameter(Mandatory = $true)][ValidatePattern('^v[0-9]+\.[0-9]+\.[0-9]+$')][string]$Tag)

$ErrorActionPreference = "Stop"
$path = Join-Path (Split-Path -Parent $PSScriptRoot) "docs\releases\$Tag.md"
$markdown = [IO.File]::ReadAllText($path)
# Keep pre-upgrade guidance above the first section, then its first three changes.
$sections = $markdown -split '(?m)^##[ \t]+[^\r\n]+', 3
$heading = ($sections[0] -split '\r?\n', 2)[0]
if ($sections.Count -lt 2 -or $heading -notmatch ('^# .*\b' + [regex]::Escape($Tag) + '$')) {
    throw "Expected a matching release title and changes section in $path"
}
$intro = ($sections[0] -replace '^# [^\r\n]+', '').Trim()
$items = @($sections[1] -split '\r?\n' | Where-Object { $_ -match '^- \S' } | Select-Object -First 3)
if (-not $items.Count) { throw "Expected release highlights in $path" }
$lines = @($intro) + $items
$notes = (($lines -join "`n").Trim() -replace '\*\*|`', '') -replace '\[([^\]]+)\]\([^)]+\)', '$1'
if ($notes.Length -gt 1200) { throw "Shorten the release summary in $path (maximum 1200 characters)" }
return $notes
