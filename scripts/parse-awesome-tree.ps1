$path = "C:\Users\BEING HUMAN\.gemini\antigravity-ide\brain\2b0500a3-839b-4455-b517-16b12e566748\.system_generated\steps\261\content.md"
$raw = Get-Content -Path $path -Raw
$idx = $raw.IndexOf('{')
$jsonText = $raw.Substring($idx)
$data = $jsonText | ConvertFrom-Json

Write-Output ("Total tree entries: " + $data.tree.Count)

# Find all projects that contain a README.md or a python/js script
$projectDirs = @{}

foreach ($item in $data.tree) {
    if ($item.path -match '^(.*?)/README\.md$') {
        $p = $matches[1]
        # Ignore top-level docs or github
        if ($p -notmatch '^(\.github|docs)') {
            $projectDirs[$p] = $true
        }
    }
}

Write-Output ("Unique project directories with README: " + $projectDirs.Keys.Count)

$categories = @{}
foreach ($p in $projectDirs.Keys) {
    $parts = $p.Split('/')
    $cat = $parts[0]
    if (-not $categories.ContainsKey($cat)) {
        $categories[$cat] = @()
    }
    $categories[$cat] += $p
}

Write-Output "`nBreakdown by category:"
foreach ($cat in $categories.Keys | Sort-Object) {
    Write-Output ("`n=== " + $cat + " (" + $categories[$cat].Count + " projects) ===")
    foreach ($proj in $categories[$cat] | Sort-Object) {
        Write-Output ("  - " + $proj)
    }
}
