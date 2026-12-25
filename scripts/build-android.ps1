param(
  [ValidateSet('aarch64', 'armv7', 'all')]
  [string]$Target = 'aarch64',
  [switch]$DebugBuild
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$env:PATH = "$env:USERPROFILE\.cargo\bin;$env:PATH"
if (-not $env:JAVA_HOME) {
  $javaExe = (Get-Command java -ErrorAction SilentlyContinue).Source
  if ($javaExe) { $env:JAVA_HOME = Split-Path (Split-Path $javaExe -Parent) -Parent }
}
if (-not $env:ANDROID_HOME) { $env:ANDROID_HOME = 'D:\Android\Sdk' }
if (-not $env:NDK_HOME) { $env:NDK_HOME = 'D:\Android\Sdk\ndk\27.2.12479018' }

# 若当前环境配置了本地 HTTP 代理，透传给 Gradle 守护进程与 Wrapper（阿里云镜像直连避免代理并发抖动）
if ($env:HTTP_PROXY -match 'https?://([^:/]+):(\d+)') {
  $proxyFlags = "-Dhttp.proxyHost=$($Matches[1]) -Dhttp.proxyPort=$($Matches[2]) -Dhttps.proxyHost=$($Matches[1]) -Dhttps.proxyPort=$($Matches[2]) -Dhttp.nonProxyHosts=maven.aliyun.com"
  $env:GRADLE_OPTS = "$env:GRADLE_OPTS $proxyFlags".Trim()
  $env:JAVA_OPTS = "$env:JAVA_OPTS $proxyFlags".Trim()
  $env:MUSICPE_GRADLE_ARGS = "$env:MUSICPE_GRADLE_ARGS $proxyFlags".Trim()
}

$argsList = @('exec', 'tauri', 'android', 'build', '--apk')
if ($DebugBuild) { $argsList += '--debug' }
if ($Target -ne 'all') { $argsList += @('--target', $Target) }

& pnpm @argsList
exit $LASTEXITCODE
