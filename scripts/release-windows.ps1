#requires -Version 7.4
param(
    [ValidateSet('x86_64-pc-windows-gnu','x86_64-pc-windows-msvc')]
    [string] $Target = 'x86_64-pc-windows-gnu',
    [switch] $Preview
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$version = [semver](Get-Content -LiteralPath "$root/package.json" -Raw | ConvertFrom-Json).version
$release = Join-Path $root 'release'
$bin = Join-Path $root "src-tauri/target/$Target/release"
$name = "FrameCue-$version-Windows-x64"
$package = Join-Path $release $name
$html = Join-Path $release "FrameCue-$version.html"
$files = @('FrameCue.exe','WebView2Loader.dll','THIRD_PARTY_NOTICES.txt','使用说明.txt')

function Assert-LocalPath([string] $Path) {
    $p = [IO.Path]::GetFullPath($Path)
    if (!$p.StartsWith("$root\", [StringComparison]::OrdinalIgnoreCase)) { throw "Outside project: $p" }
    while ($p -ne $root) {
        if ([IO.Path]::Exists($p) -and ([IO.File]::GetAttributes($p) -band [IO.FileAttributes]::ReparsePoint)) {
            throw "Refusing linked path: $p"
        }
        $p = Split-Path -Parent $p
    }
}

function Test-PortableFolder([string] $Path, [semver] $Expected) {
    $items = @(Get-ChildItem -LiteralPath $Path -Force)
    if ($items.Count -ne $files.Count) { return $false }
    foreach ($item in $items) {
        if ($item.PSIsContainer -or $item.LinkType -or !$item.Length -or $item.Name -notin $files) { return $false }
    }
    $info = (Get-Item -LiteralPath "$Path/FrameCue.exe").VersionInfo
    return $info.ProductName -eq 'FrameCue' -and $info.ProductVersion -eq $Expected.ToString()
}

function Test-PortableArchive([string] $Path, [switch] $Verify) {
    $base = [IO.Path]::GetFileNameWithoutExtension($Path)
    $zip = [IO.Compression.ZipFile]::OpenRead($Path)
    try {
        if ($zip.Entries.Count -ne $files.Count) { return $false }
        foreach ($file in $files) {
            $entry = $zip.GetEntry("$base/$file")
            if (!$entry -or !$entry.Length) { return $false }
            if ($Verify) {
                $stream = $entry.Open()
                try {
                    if ((Get-FileHash -InputStream $stream).Hash -ne (Get-FileHash -LiteralPath "$package/$file").Hash) {
                        return $false
                    }
                } finally { $stream.Dispose() }
            }
        }
        return $true
    } finally { $zip.Dispose() }
}

# Finish a tested build. Do not overwrite an existing version or archive extra files.
foreach ($path in @($package,"$package.zip",$html,"$bin/framecue.exe","$bin/WebView2Loader.dll","$root/dist/index.html")) {
    Assert-LocalPath $path
}
$exe = Get-Item -LiteralPath "$bin/framecue.exe"
if ($exe.VersionInfo.ProductName -ne 'FrameCue' -or $exe.VersionInfo.ProductVersion -ne $version.ToString()) {
    throw 'Build the current FrameCue version first.'
}
if (!(Select-String -LiteralPath "$root/dist/index.html" -Pattern '<title>FrameCue' -SimpleMatch -Quiet)) {
    throw 'Missing FrameCue web build.'
}
if (!$Preview) {
    if (!(Test-Path -LiteralPath $package)) {
        New-Item -ItemType Directory -Path $package | Out-Null
        Copy-Item -LiteralPath $exe.FullName -Destination "$package/FrameCue.exe"
        Copy-Item -LiteralPath "$bin/WebView2Loader.dll","$root/docs/THIRD_PARTY_NOTICES.txt" -Destination $package
        $guide = Get-Content -LiteralPath "$PSScriptRoot/windows.txt" -Raw
        Set-Content -LiteralPath "$package/使用说明.txt" -Value $guide.Replace('{version}', $version) -Encoding utf8BOM
    }
    if (!(Test-Path -LiteralPath $html)) { Copy-Item -LiteralPath "$root/dist/index.html" -Destination $html }
}
if (!(Test-PortableFolder $package $version) -or
    (Get-FileHash -LiteralPath "$package/FrameCue.exe").Hash -ne (Get-FileHash -LiteralPath $exe.FullName).Hash -or
    (Get-FileHash -LiteralPath "$package/WebView2Loader.dll").Hash -ne (Get-FileHash -LiteralPath "$bin/WebView2Loader.dll").Hash -or
    (Get-FileHash -LiteralPath $html).Hash -ne (Get-FileHash -LiteralPath "$root/dist/index.html").Hash) {
    throw 'Package mismatch. Keeping all previous versions.'
}
if (!$Preview -and !(Test-Path -LiteralPath "$package.zip")) {
    Compress-Archive -LiteralPath $package -DestinationPath "$package.zip"
}
if (!(Test-PortableArchive "$package.zip" -Verify)) { throw 'Archive verification failed.' }

# Only remove recognized, strictly older artifacts. Never recursively delete a directory.
$old = [Collections.Generic.List[System.IO.FileInfo]]::new()
$folders = @()
foreach ($item in Get-ChildItem -LiteralPath $release -Force) {
    if ($item.LinkType -or $item.Name -notmatch '^FrameCue-(\d+\.\d+\.\d+(?:-(?:alpha|beta|rc)\.\d+)?)(\.html|-Windows-x64(?:\.zip)?)$') { continue }
    $kind = $Matches[2]
    $prior = [semver]$Matches[1]
    if ($prior -ge $version) { continue }
    Assert-LocalPath $item.FullName
    if ($item.PSIsContainer) {
        if ($kind -ne '-Windows-x64' -or !(Test-PortableFolder $item.FullName $prior)) { continue }
        $old.Add((Get-Item -LiteralPath "$($item.FullName)/FrameCue.exe"))
        foreach ($file in $files[1..3]) { $old.Add((Get-Item -LiteralPath (Join-Path $item.FullName $file))) }
        $folders += $item.FullName
    } elseif ($kind -eq '-Windows-x64.zip' -and (Test-PortableArchive $item.FullName)) {
        $old.Add($item)
    } elseif ($kind -eq '.html' -and (Select-String -LiteralPath $item.FullName -SimpleMatch '<title>FrameCue' -Quiet)) {
        $old.Add($item)
    }
}
$build = Join-Path $bin 'build/framecue'
Assert-LocalPath $build
if (Test-Path -LiteralPath $build) {
    foreach ($dir in Get-ChildItem -LiteralPath $build -Directory) {
        if ($dir.LinkType -or $dir.Name -notmatch '^[a-f0-9]{16}$') { continue }
        $out = Join-Path $dir.FullName 'out'
        Assert-LocalPath $out
        if (!(Test-Path -LiteralPath $out)) { continue }
        foreach ($file in Get-ChildItem -LiteralPath $out -File -Filter 'framecue*.exe') {
            if ($file.LinkType -or $file.Name -notmatch '^framecue(-[a-f0-9]{16})?\.exe$') { continue }
            $info = $file.VersionInfo
            if ($info.ProductName -eq 'FrameCue' -and $info.ProductVersion -and [semver]$info.ProductVersion -lt $version) {
                $old.Add($file)
            }
        }
    }
}
$bytes = 0L
foreach ($file in $old) {
    Assert-LocalPath $file.FullName
    $bytes += $file.Length
    Write-Output ([IO.Path]::GetRelativePath($root,$file.FullName))
    if (!$Preview) { Remove-Item -LiteralPath $file.FullName }
}
if (!$Preview) {
    foreach ($folder in $folders) {
        Assert-LocalPath $folder
        if (!(Get-ChildItem -LiteralPath $folder -Force)) { Remove-Item -LiteralPath $folder }
    }
}
Write-Output "Verified FrameCue $version. Old files: $($old.Count), bytes: $bytes. Preview: $Preview"
