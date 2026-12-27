$zipPath = Join-Path (Get-Location) "dist-release\nexus-ai-os-clean-source.zip"
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [System.IO.Compression.ZipFile]::OpenRead($zipPath)

$entries = $zip.Entries
Write-Host "Total entries in archive: $($entries.Count)"

$envFiles = $entries | Where-Object { $_.FullName -eq ".env" -or $_.FullName -like "*/.env" -or ($_.FullName -like "*.env*" -and $_.FullName -notlike "*.env.example*") }
if ($envFiles) {
    Write-Error "Found prohibited env file: $($envFiles.FullName)"
    exit 1
} else {
    Write-Host "[VERIFIED] Zero .env files found in archive."
}

$dbFiles = $entries | Where-Object { $_.FullName -like "*.db*" -or $_.FullName -like "*.sqlite*" }
if ($dbFiles) {
    Write-Error "Found prohibited database file: $($dbFiles.FullName)"
    exit 1
} else {
    Write-Host "[VERIFIED] Zero database files found in archive."
}

$envExample = $entries | Where-Object { $_.FullName -eq ".env.example" }
if (-not $envExample) {
    Write-Error ".env.example is missing from archive"
    exit 1
} else {
    Write-Host "[VERIFIED] .env.example is present in archive."
}

# Scan file contents for Karthik123 and 4821
$compromisedPasswordFound = $false
$fakeCardFound = $false

foreach ($entry in $entries) {
    if ($entry.FullName.EndsWith(".js") -or $entry.FullName.EndsWith(".ts") -or $entry.FullName.EndsWith(".tsx") -or $entry.FullName.EndsWith(".mjs") -or $entry.FullName.EndsWith(".json") -or $entry.FullName.EndsWith(".md")) {
        $stream = $entry.Open()
        $reader = New-Object System.IO.StreamReader($stream)
        $content = $reader.ReadToEnd()
        $reader.Close()
        $stream.Close()

        if ($content -match "Karthik123") {
            Write-Error "Compromised password 'Karthik123' found in $($entry.FullName)"
            $compromisedPasswordFound = $true
        }
        if ($content -match "4821") {
            Write-Error "Fake card fallback '4821' found in $($entry.FullName)"
            $fakeCardFound = $true
        }
    }
}

if ($compromisedPasswordFound -or $fakeCardFound) {
    exit 1
}

Write-Host "[VERIFIED] Zero occurrences of 'Karthik123' across all text/code files."
Write-Host "[VERIFIED] Zero occurrences of fake card '4821' across all text/code files."
$zip.Dispose()
Write-Host "ALL ARCHIVE SECURITY CHECKS PASSED!"
