# 工作管理看板 - 免 Node.js 本地服务（使用 Windows 自带 PowerShell）
# 用法：powershell -ExecutionPolicy Bypass -File serve.ps1 [-Port 8765] [-Open]
param(
  [int]$Port = 8765,
  [switch]$Open
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem

$root = $PSScriptRoot
$url = "http://127.0.0.1:$Port/"
$dataFile = Join-Path $root 'data.json'
$feedbackFile = Join-Path $root '问题反馈记录.xlsx'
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

function Xml-Esc([string]$s) {
  if ($null -eq $s) { return '' }
  return $s.Replace('&','&amp;').Replace('<','&lt;').Replace('>','&gt;').Replace('"','&quot;')
}

function Get-ColIndex([string]$ref) {
  if ($ref -notmatch '^([A-Za-z]+)') { return -1 }
  $n = 0
  foreach ($ch in $Matches[1].ToUpper().ToCharArray()) { $n = $n * 26 + ([int]$ch - 64) }
  return $n - 1
}

function Get-ColLetter([int]$i) {
  $s = ''; $n = $i + 1
  while ($n -gt 0) { $r = ($n - 1) % 26; $s = [char](65 + $r) + $s; $n = [math]::Floor(($n - 1) / 26) }
  return $s
}

function Read-FeedbackRows {
  $items = New-Object System.Collections.ArrayList
  if (-not (Test-Path $feedbackFile)) { return $items }
  $zip = $null
  try {
    $zip = [System.IO.Compression.ZipFile]::OpenRead($feedbackFile)
    $shared = @()
    $ssEntry = $zip.GetEntry('xl/sharedStrings.xml')
    if ($ssEntry) {
      $sr = New-Object System.IO.StreamReader($ssEntry.Open(), $utf8)
      [xml]$ssXml = $sr.ReadToEnd(); $sr.Close()
      foreach ($si in $ssXml.GetElementsByTagName('si')) {
        $txt = ''
        foreach ($t in $si.GetElementsByTagName('t')) { $txt += $t.InnerText }
        $shared += $txt
      }
    }
    $shEntry = $zip.GetEntry('xl/worksheets/sheet1.xml')
    if ($shEntry) {
      $sr = New-Object System.IO.StreamReader($shEntry.Open(), $utf8)
      [xml]$shXml = $sr.ReadToEnd(); $sr.Close()
      $rowNodes = $shXml.GetElementsByTagName('row')
      $ri = 0
      foreach ($rn in $rowNodes) {
        if ($ri -eq 0) { $ri++; continue }
        $cols = @('','','','','','','')
        $ciFallback = 0
        foreach ($cn in $rn.GetElementsByTagName('c')) {
          $idx = Get-ColIndex $cn.GetAttribute('r')
          if ($idx -lt 0) { $idx = $ciFallback }
          $ciFallback++
          if ($idx -ge 7) { continue }
          $t = $cn.GetAttribute('t')
          $val = ''
          if ($t -eq 's') {
            $vNode = $cn.GetElementsByTagName('v')[0]
            if ($vNode) { $val = $shared[[int]$vNode.InnerText] }
          } elseif ($t -eq 'inlineStr') {
            foreach ($tn in $cn.GetElementsByTagName('t')) { $val += $tn.InnerText }
          } else {
            $vNode = $cn.GetElementsByTagName('v')[0]
            if ($vNode) { $val = $vNode.InnerText }
          }
          $cols[$idx] = $val
        }
        if (($cols -join '').Trim() -ne '') {
          [void]$items.Add([ordered]@{
            id = $cols[0]; time = $cols[1]; type = $cols[2]; page = $cols[3];
            title = $cols[4]; desc = $cols[5]; status = if ($cols[6]) { $cols[6] } else { '待处理' }
          })
        }
        $ri++
      }
    }
  } catch {
  } finally {
    if ($zip) { $zip.Dispose() }
  }
  return $items
}

function Write-FeedbackRows($items) {
  $headers = @('编号', '提交时间', '问题类型', '涉及页面', '问题标题', '详细描述', '处理状态')
  $widths = @(12, 20, 14, 14, 28, 48, 12)
  $allRows = New-Object System.Collections.ArrayList
  [void]$allRows.Add($headers)
  foreach ($it in $items) {
    [void]$allRows.Add(@($it.id, $it.time, $it.type, $it.page, $it.title, $it.desc, $(if ($it.status) { $it.status } else { '待处理' })))
  }
  $colsXml = '<cols>' + ((0..($widths.Length - 1) | ForEach-Object { "<col min=`"$($_+1)`" max=`"$($_+1)`" width=`"$($widths[$_])`" customWidth=`"1`"/>" }) -join '') + '</cols>'
  $rowsSb = New-Object System.Text.StringBuilder
  for ($ri = 0; $ri -lt $allRows.Count; $ri++) {
    $row = $allRows[$ri]
    $s = if ($ri -eq 0) { 1 } else { 0 }
    $ht = if ($ri -eq 0) { '26' } else { '24' }
    [void]$rowsSb.Append("<row r=`"$($ri+1)`" ht=`"$ht`" customHeight=`"1`">")
    for ($ci = 0; $ci -lt $row.Length; $ci++) {
      $ref = (Get-ColLetter $ci) + ($ri + 1)
      [void]$rowsSb.Append("<c r=`"$ref`" t=`"inlineStr`" s=`"$s`"><is><t xml:space=`"preserve`">$(Xml-Esc $row[$ci])</t></is></c>")
    }
    [void]$rowsSb.Append('</row>')
  }

  $entries = [ordered]@{
    '[Content_Types].xml' = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>'
    '_rels/.rels' = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'
    'xl/workbook.xml' = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="问题反馈记录" sheetId="1" r:id="rId1"/></sheets></workbook>'
    'xl/_rels/workbook.xml.rels' = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>'
    'xl/styles.xml' = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Microsoft YaHei"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Microsoft YaHei"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF4F46E5"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left style="thin"><color rgb="FFE2E8F0"/></left><right style="thin"><color rgb="FFE2E8F0"/></right><top style="thin"><color rgb="FFE2E8F0"/></top><bottom style="thin"><color rgb="FFE2E8F0"/></bottom><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf><xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf></cellXfs></styleSheet>'
    'xl/worksheets/sheet1.xml' = "<?xml version=`"1.0`" encoding=`"UTF-8`" standalone=`"yes`"?><worksheet xmlns=`"http://schemas.openxmlformats.org/spreadsheetml/2006/main`"><sheetViews><sheetView workbookViewId=`"0`"><pane ySplit=`"1`" topLeftCell=`"A2`" activePane=`"bottomLeft`" state=`"frozen`"/></sheetView></sheetViews>$colsXml<sheetData>$($rowsSb.ToString())</sheetData></worksheet>"
  }

  $tmp = "$feedbackFile.tmp"
  if (Test-Path $tmp) { Remove-Item $tmp -Force }
  $fs = [System.IO.File]::Open($tmp, [System.IO.FileMode]::Create)
  $zip = New-Object System.IO.Compression.ZipArchive($fs, [System.IO.Compression.ZipArchiveMode]::Create)
  try {
    foreach ($k in $entries.Keys) {
      $e = $zip.CreateEntry($k, [System.IO.Compression.CompressionLevel]::Optimal)
      $sw = New-Object System.IO.StreamWriter($e.Open(), $utf8)
      $sw.Write($entries[$k])
      $sw.Close()
    }
  } finally {
    $zip.Dispose()
    $fs.Close()
  }
  try {
    Move-Item -Path $tmp -Destination $feedbackFile -Force
  } catch {
    Remove-Item $tmp -Force -ErrorAction SilentlyContinue
    throw 'LOCKED:文件「问题反馈记录.xlsx」正被其他程序占用，请先在 Excel 中关闭它后再提交'
  }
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

      if ($p -eq '/api/feedback') {
        if ($req.HttpMethod -eq 'GET') {
          $items = @(Read-FeedbackRows)
          $payload = @{ ok = $true; file = '问题反馈记录.xlsx'; path = $feedbackFile; items = $items } | ConvertTo-Json -Depth 5 -Compress
          Send-Text $res 200 $payload
        } elseif ($req.HttpMethod -eq 'POST') {
          $reader = [System.IO.StreamReader]::new($req.InputStream, $utf8)
          $body = $reader.ReadToEnd(); $reader.Close()
          try {
            $d = $body | ConvertFrom-Json
            $title = ([string]$d.title).Trim()
            $desc = ([string]$d.desc).Trim()
            if (-not $title -and -not $desc) { throw '请填写问题标题或详细描述' }
            $items = Read-FeedbackRows
            $num = $items.Count + 1
            $item = [ordered]@{
              id = 'FB-' + $num.ToString().PadLeft(3, '0')
              time = Get-Date -Format 'yyyy-MM-dd HH:mm:ss'
              type = if ($d.type) { ([string]$d.type).Trim() } else { '功能建议' }
              page = if ($d.page) { ([string]$d.page).Trim() } else { '通用' }
              title = if ($title) { $title } else { $desc.Substring(0, [math]::Min(30, $desc.Length)) }
              desc = $desc
              status = '待处理'
            }
            [void]$items.Add($item)
            Write-FeedbackRows $items
            $payload = @{ ok = $true; item = $item; total = $items.Count; path = $feedbackFile } | ConvertTo-Json -Depth 5 -Compress
            Send-Text $res 200 $payload
          } catch {
            $m = $_.Exception.Message
            $code = 400
            if ($m.StartsWith('LOCKED:')) { $code = 423; $m = $m.Substring(7) }
            $payload = @{ ok = $false; error = $m } | ConvertTo-Json -Compress
            Send-Text $res $code $payload
          }
        } else {
          Send-Text $res 405 '{"error":"method not allowed"}'
        }
        continue
      }

      if ($p -eq '/api/feedback/download') {
        if (-not (Test-Path $feedbackFile)) { Send-Text $res 404 '{"error":"暂无反馈记录"}'; continue }
        $bytes = [System.IO.File]::ReadAllBytes($feedbackFile)
        $res.Headers['Content-Disposition'] = "attachment; filename*=UTF-8''" + [System.Uri]::EscapeDataString('问题反馈记录.xlsx')
        Send-Bytes $res 200 $bytes 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' $true
        continue
      }

      if ($p -eq '/') { $p = '/index.html' }
      if ($p -match '(^|[\\/])(data\.json|backups|serve\.ps1|serve\.js|问题反馈记录\.xlsx)([\\/]|$)') {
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
