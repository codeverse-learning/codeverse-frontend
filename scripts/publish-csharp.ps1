
$ErrorActionPreference = "Stop"

$Root = Split-Path -Parent $PSScriptRoot

$Project = Join-Path $Root `
    "runtimes/csharp/CodeverseCSharpRuntime.csproj"

$PublishDirectory = Join-Path $Root `
    "runtimes/csharp/publish"

$Destination = Join-Path $Root `
    "public/runtimes/csharp"

Write-Host "Publishing C# WebAssembly runtime..." `
    -ForegroundColor Cyan

dotnet publish $Project `
    -c Release `
    -o $PublishDirectory

if ($LASTEXITCODE -ne 0) {
    throw "C# runtime publishing failed."
}

$WebRoot = Join-Path $PublishDirectory "wwwroot"

$Framework = Join-Path $WebRoot "_framework"

if (!(Test-Path $Framework)) {
    throw "Published WebAssembly framework was not found."
}

$Loaders = @(
    Get-ChildItem $Framework -File |
    Where-Object {
        $_.Name -match '^dotnet\.[a-zA-Z0-9_-]+\.js$'
    }
)

if ($Loaders.Count -ne 1) {
    throw "Expected exactly one .NET runtime loader."
}

$Loader = $Loaders[0]

$Manifest = @{
    language = "csharp"
    runtime = "dotnet-wasm"
    loader = $Loader.Name
    maxCodeLength = 10000
    maxSteps = 500
    maxOutputLength = 10000
}

$ManifestPath = Join-Path $Framework `
    "runtime-manifest.json"

$Manifest |
    ConvertTo-Json -Depth 5 |
    Set-Content $ManifestPath -Encoding UTF8

if (Test-Path $Destination) {
    Remove-Item $Destination -Recurse -Force
}

New-Item `
    -ItemType Directory `
    -Path $Destination `
    -Force | Out-Null

Copy-Item `
    -Path (Join-Path $WebRoot "*") `
    -Destination $Destination `
    -Recurse `
    -Force

$Files = Get-ChildItem `
    $Destination `
    -Recurse `
    -File

$TotalBytes = (
    $Files |
    Measure-Object Length -Sum
).Sum

Write-Host ""
Write-Host "C# RUNTIME PUBLISH SUCCESSFUL" `
    -ForegroundColor Green

Write-Host "Loader: $($Loader.Name)"
Write-Host "Files: $($Files.Count)"

Write-Host (
    "Total size: {0:N2} MB" -f `
    ($TotalBytes / 1MB)
)

Write-Host ""
Write-Host "Largest runtime files:"

$Files |
    Sort-Object Length -Descending |
    Select-Object -First 10 Name, Length |
    Format-Table -AutoSize
