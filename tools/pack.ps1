# Run after start.cmd build. Package only allowlisted web files, the native
# executable, two portable documents and the source of the three demos.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$output = Join-Path $root 'dist/Blood-Playground.zip'
$archive = [System.IO.Compression.ZipArchive]::new(
    [System.IO.File]::Open($output,[System.IO.FileMode]::Create),
    [System.IO.Compression.ZipArchiveMode]::Create
)
function Add-PlaygroundFile([string] $File, [string] $Entry) {
    $source = (Resolve-Path -LiteralPath (Join-Path $root $File)).Path
    [void][System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile(
        $archive, $source, "Blood-Playground/$Entry", [System.IO.Compression.CompressionLevel]::Optimal
    )
}
try {
    Add-PlaygroundFile '.local/site' 'server-linux-x64'
    Add-PlaygroundFile 'tools/portable.cmd' 'launch.cmd'
    Add-PlaygroundFile 'docs/PORTABLE.md' 'README.md'
    Add-PlaygroundFile 'README.md' 'DEVELOPMENT.md'
    foreach ($file in 'game.html','pool.html','NOTICE.txt') {
        Add-PlaygroundFile "dist/offline/$file" "offline/$file"
    }
    foreach ($file in 'index.html','pool.html','lab.html','style.css','favicon.svg','bench.json','ride.wasm','pool.wasm') {
        Add-PlaygroundFile "web/$file" "web/$file"
    }
    foreach ($pattern in 'web/assets/*.png','web/dist/*.js','web/dist/*.woff2','game/*.blood','pool/*.blood','server/*.blood','web/js/*.js',
                           'tools/*.mjs','tools/*.lua','tools/*.Dockerfile','tools/*.ps1','tools/*.cmd','tests/*.mjs','docs/*.md','docs/*.jpg') {
        $base = $pattern.Substring(0,$pattern.LastIndexOf('/'))
        foreach ($file in Get-ChildItem -File -Path (Join-Path $root $pattern)) {
            Add-PlaygroundFile "$base/$($file.Name)" "$base/$($file.Name)"
        }
    }
    foreach ($file in 'package.lock','workspace.blood','package.json','package-lock.json','Dockerfile','blood.cmd','start.cmd','.dockerignore','.gitignore','.gitattributes','docs/validation.json') {
        Add-PlaygroundFile $file $file
    }
} finally {
    $archive.Dispose()
}
Get-Item -LiteralPath $output | Select-Object FullName, Length
