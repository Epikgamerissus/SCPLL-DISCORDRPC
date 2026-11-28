# Builds the Discord status helper with Zig (https://ziglang.org, 0.14 or newer).
#   .\helper\build.ps1                    Windows build (the one that ships)
#   .\helper\build.ps1 -Platform linux    checks that the portable code still compiles
#   .\helper\build.ps1 -Zig C:\tools\zig\zig.exe
# Without -Zig, the ZIG environment variable is used, then zig from PATH.
param(
 [ValidateSet('windows','linux')][string]$Platform='windows',
 [string]$Zig=''
)
$ErrorActionPreference='Continue'   # zig writes warnings to stderr; the exit code decides.
$here=$PSScriptRoot
$root=[IO.Path]::GetFullPath((Join-Path $here '..'))
if(-not $Zig){$Zig=$env:ZIG}
if(-not $Zig){$found=Get-Command zig -ErrorAction SilentlyContinue;if($found){$Zig=$found.Source}}
if(-not $Zig -or -not (Test-Path $Zig)){Write-Host 'Zig not found. Install it, or pass -Zig <path to zig.exe>.';exit 1}
$target=if($Platform -eq 'linux'){'x86_64-linux-musl'}else{'x86_64-windows-gnu'}
$out=Join-Path $here 'bin'
New-Item -ItemType Directory -Force -Path $out | Out-Null
$name=if($Platform -eq 'linux'){'scpll-discord-helper'}else{'scpll-discord-helper.exe'}
# Keeps local folder names out of the program.
$zigRoot=Split-Path -Parent ([IO.Path]::GetFullPath($Zig))
[string[]]$maps=@("-ffile-prefix-map=$root=.","-ffile-prefix-map=$zigRoot=zig")
[string[]]$link=if($Platform -eq 'linux'){@('-static')}else{@()}
& $Zig c++ -target $target -mcpu=baseline -std=c++17 -O2 -s -DNDEBUG @maps (Join-Path $here 'host.cpp') @link -o (Join-Path $out $name) 2>&1 | ForEach-Object { "$_" } | Where-Object { $_ -match 'error' }
if($LASTEXITCODE){Write-Host "Build failed ($Platform)";exit 1}
Write-Host ("Built {0} ({1:N0} bytes)" -f $name,(Get-Item (Join-Path $out $name)).Length)
