$ErrorActionPreference = "Stop"

$Root = Split-Path -Parent $PSScriptRoot

$ProjectDirectory = Join-Path $Root "runtimes/csharp"

$Project = Join-Path $ProjectDirectory `
    "CodeverseCSharpRuntime.csproj"

$PublishDirectory = Join-Path $ProjectDirectory "publish"

$Destination = Join-Path $Root "public/runtimes/csharp"

Write-Host "Publishing C# .NET 8 WebAssembly runtime..." `
    -ForegroundColor Cyan

Push-Location $ProjectDirectory

try {
    $SdkVersion = dotnet --version

    if ($SdkVersion -notmatch '^8\.') {
        throw "Expected .NET 8 SDK, found $SdkVersion"
    }

    Write-Host "Using SDK: $SdkVersion"

    if (Test-Path $PublishDirectory) {
        Remove-Item $PublishDirectory -Recurse -Force
    }

    dotnet publish $Project `
        -c Release `
        -o $PublishDirectory

    if ($LASTEXITCODE -ne 0) {
        throw "C# runtime publishing failed."
    }
}
finally {
    Pop-Location
}

$WebRoot = Join-Path $PublishDirectory "wwwroot"

$Framework = Join-Path $WebRoot "_framework"

if (!(Test-Path $Framework)) {
    throw "Published WebAssembly framework was not found."
}

$LoaderPath = Join-Path $Framework "dotnet.js"

$BootPath = Join-Path $Framework "blazor.boot.json"

if (!(Test-Path $LoaderPath)) {
    throw ".NET 8 runtime loader was not found."
}

if (!(Test-Path $BootPath)) {
    throw "Blazor boot configuration was not found."
}

$Manifest = @{
    language = "csharp"
    runtime = "dotnet-wasm"
    framework = "net8.0"
    loader = "dotnet.js"
    bootConfig = "blazor.boot.json"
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

Write-Host "Removing compressed duplicate files..." `
    -ForegroundColor Cyan

Get-ChildItem $Destination -Recurse -File |
Where-Object {
    $_.Extension -in @(".gz", ".br") -and
    (Test-Path ($_.FullName -replace '\.(gz|br)$',''))
} |
Remove-Item -Force

$Files = @(
    Get-ChildItem $Destination -Recurse -File
)

$TotalBytes = (
    $Files |
    Measure-Object Length -Sum
).Sum

Write-Host ""
Write-Host "C# RUNTIME PUBLISH SUCCESSFUL" `
    -ForegroundColor Green

Write-Host "Framework: net8.0"
Write-Host "Loader: dotnet.js"
Write-Host "Boot configuration: blazor.boot.json"
Write-Host "Files: $($Files.Count)"

Write-Host (
    "Total size: {0:N2} MB" -f ($TotalBytes / 1MB)
)

Write-Host ""
Write-Host "Largest runtime files:"

$Files |
    Sort-Object Length -Descending |
    Select-Object -First 10 Name, Length |
    Format-Table -AutoSize