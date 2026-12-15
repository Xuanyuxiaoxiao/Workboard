# 工作管理看板 - 免 Node.js 本地服务（使用 Windows 自带 PowerShell）
# 用法：powershell -ExecutionPolicy Bypass -File serve.ps1 [-Port 8765] [-Open]
param(
  [int]$Port = 8765,
  [switch]$Open
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)

$root = $PSScriptRoot
$url = "http://127.0.0.1:$Port/"
$dataFile = Join-Path $root 'data.json'
$backupDir = Join-Path $root 'backups'
$keepBackups = 30
$utf8 = [System.Text.UTF8Encoding]::new($false)

$mime = @{
  '.html' = 'text/html; charset=utf-8'
  '.css'  = 'text/css; charset=utf-8'
  '.js'   = 'text/javascript; charset=utf-8'
  '.json' = 'application/json; charset=utf-8'
  '.png'  = 'image/png'
  '.svg'  = 'image/svg+xml'
  '.ico'  = 'image/x-icon'
}

function Save-Backup {
  if (-not (Test-Path $dataFile)) { return }
  if (-not (Test-Path $backupDir)) { New-Item -ItemType Directory -Path $backupDir | Out-Null }
  $stamp = Get-Date -Format 'yyyy-MM-dd'
  Copy-Item -Path $dataFile -Destination (Join-Path $backupDir "data-$stamp.json") -Force
  $files = Get-ChildItem -Path $backupDir -Filter 'data-*.json' |
    Where-Object { $_.Name -match '^data-\d{4}-\d{2}-\d{2}\.json$' } |
    Sort-Object Name
  if ($files.Count -gt $keepBackups) {
    $files | Select-Object -First ($files.Count - $keepBackups) | Remove-Item -Force
  }
}

function Send-Bytes($res, [int]$code, [byte[]]$bytes, [string]$contentType, [bool]$noStore = $false) {
  $res.StatusCode = $code
  $res.ContentType = $contentType
  if ($noStore) { $res.Headers['Cache-Control'] = 'no-store' }
  $res.ContentLength64 = $bytes.Length
  $res.OutputStream.Write($bytes, 0, $bytes.Length)
  $res.OutputStream.Close()
}

function Send-Text($res, [int]$code, [string]$text, [string]$contentType = 'application/json; charset=utf-8', [bool]$noStore = $true) {
  Send-Bytes $res $code ($utf8.GetBytes($text)) $contentType $noStore
}

$listener = [System.Net.HttpListener]::new()
$listener.Prefixes.Add($url)
try {
  $listener.Start()
} catch {
  Write-Host "看板服务已在运行：$url"
  if ($Open) { Start-Process $url }
  exit 0
}

Write-Host "工作管理看板已启动（PowerShell 模式）：$url"
Write-Host "数据文件：$dataFile"
Write-Host "关闭此窗口即停止服务（数据已实时保存）"
if ($Open) { Start-Process $url }

try {
  while ($listener.IsListening) {
    $ctx = $listener.GetContext()
    $req = $ctx.Request
    $res = $ctx.Response
    try {
      $p = [System.Uri]::UnescapeDataString($req.Url.AbsolutePath)
      if ($p -eq '/api/data') {
        if ($req.HttpMethod -eq 'GET') {
          if (-not (Test-Path $dataFile)) {
            Send-Text $res 404 '{"error":"no data"}'
          } else {
            $bytes = [System.IO.File]::ReadAllBytes($dataFile)
            Send-Bytes $res 200 $bytes 'application/json; charset=utf-8' $true
          }
        } elseif ($req.HttpMethod -eq 'PUT' -or $req.HttpMethod -eq 'POST') {
          $reader = [System.IO.StreamReader]::new($req.InputStream, $utf8)
          $body = $reader.ReadToEnd()
          $reader.Close()
          try {
            $obj = $body | ConvertFrom-Json
            if ($null -eq $obj.projects -or $null -eq $obj.tasks) { throw '数据格式不正确' }
            $tmp = "$dataFile.tmp"
            [System.IO.File]::WriteAllText($tmp, $body, $utf8)
            Move-Item -Path $tmp -Destination $dataFile -Force
            Save-Backup
            $savedAt = (Get-Date).ToUniversalTime().ToString('o')
            Send-Text $res 200 ("{`"ok`":true,`"savedAt`":`"$savedAt`"}")
          } catch {
            $msg = $_.Exception.Message -replace '"', '\"'
            Send-Text $res 400 ("{`"ok`":false,`"error`":`"$msg`"}")
          }
        } else {
          Send-Text $res 405 '{"error":"method not allowed"}'
        }
        continue
      }

      if ($p -eq '/') { $p = '/index.html' }
      if ($p -match '(^|[\\/])(data\.json|backups|serve\.ps1|serve\.js)([\\/]|$)') {
        Send-Text $res 403 'Forbidden' 'text/plain; charset=utf-8'
        continue
      }
      $rel = $p.TrimStart('/').Replace('/', '\')
      $full = [System.IO.Path]::GetFullPath((Join-Path $root $rel))
      $rootFull = [System.IO.Path]::GetFullPath($root)
      if (-not $full.StartsWith($rootFull, [System.StringComparison]::OrdinalIgnoreCase)) {
        Send-Text $res 403 'Forbidden' 'text/plain; charset=utf-8'
        continue
      }
      if (-not (Test-Path $full -PathType Leaf)) {
        Send-Text $res 404 'Not found' 'text/plain; charset=utf-8'
        continue
      }
      $ext = [System.IO.Path]::GetExtension($full).ToLowerInvariant()
      $ct = if ($mime.ContainsKey($ext)) { $mime[$ext] } else { 'application/octet-stream' }
      $bytes = [System.IO.File]::ReadAllBytes($full)
      Send-Bytes $res 200 $bytes $ct $false
    } catch {
      try { Send-Text $res 500 'Internal Server Error' 'text/plain; charset=utf-8' } catch {}
    }
  }
} finally {
  $listener.Stop()
  $listener.Close()
}
