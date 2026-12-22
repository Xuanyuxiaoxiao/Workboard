# 打包工作管理看板为「一键安装包.zip」
param([string]$OutPath = '')
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$utf8 = [Text.UTF8Encoding]::new($false)
$src = $PSScriptRoot
$outRoot = Split-Path $src -Parent
$stage = Join-Path $env:TEMP ('workboard-pkg-' + [Guid]::NewGuid().ToString('N').Substring(0, 8))
$pkgDir = Join-Path $stage '工作管理看板-一键安装包'
$appDir = Join-Path $pkgDir 'app'
$zipPath = if ($OutPath) { $OutPath } else { Join-Path $outRoot '工作管理看板-一键安装包.zip' }

New-Item -ItemType Directory -Path $appDir -Force | Out-Null

# 仅复制程序文件（不带个人 data.json 与 backups）
$files = @('index.html', 'styles.css', 'app.js', 'xlsx-lite.js', 'export-png.js', 'icon.png', 'app.ico', 'serve.js', 'serve.ps1', '启动看板.bat')
foreach ($f in $files) {
  Copy-Item (Join-Path $src $f) (Join-Path $appDir $f) -Force
}

# 将更新日志放入安装包根目录（与 一键安装.bat、使用说明.txt 并列）
if (Test-Path (Join-Path $src '更新日志.txt')) {
  Copy-Item (Join-Path $src '更新日志.txt') (Join-Path $pkgDir '更新日志.txt') -Force
}

# 生成 卸载看板.bat
$uninstallBat = @'
@echo off
chcp 65001 >nul
title 卸载工作管理看板
echo.
echo ============================================
echo        卸载「工作管理看板」
echo ============================================
echo.
set /p SURE=确定要卸载工作管理看板吗？(Y/N): 
if /i not "%SURE%"=="Y" (
  echo 已取消卸载。
  pause
  exit /b
)
set /p DELDATA=是否同时删除本地保存的看板数据 data.json 及备份？(Y/N，默认 N 保留): 

powershell -NoProfile -ExecutionPolicy Bypass -Command "$desk=[Environment]::GetFolderPath('Desktop'); Remove-Item (Join-Path $desk '工作管理看板.lnk') -Force -ErrorAction SilentlyContinue; $sm=Join-Path ([Environment]::GetFolderPath('Programs')) '工作管理看板'; Remove-Item $sm -Recurse -Force -ErrorAction SilentlyContinue"

set "APP=%~dp0"
for %%F in (index.html styles.css app.js xlsx-lite.js export-png.js icon.png app.ico serve.js serve.ps1 启动看板.bat) do (
  del /f /q "%APP%%%F" 2>nul
)

if /i "%DELDATA%"=="Y" (
  del /f /q "%APP%data.json" 2>nul
  rmdir /s /q "%APP%backups" 2>nul
  echo 已删除程序文件与本地数据。
) else (
  echo 已删除程序文件，数据仍保留在：%APP%
)
echo.
echo 卸载完成！关闭本窗口后可手动删除剩余目录。
pause
'@
[IO.File]::WriteAllText((Join-Path $appDir '卸载看板.bat'), ($uninstallBat -replace "`r?`n", "`r`n"), $utf8)

# 生成 一键安装.bat
$installBat = @'
@echo off
chcp 65001 >nul
title 工作管理看板 - 一键安装
echo.
echo ============================================
echo       工作管理看板 - 一键安装程序
echo ============================================
echo.
echo 特点：无需安装任何第三方软件，数据保存在本地。
echo.

set "SRC=%~dp0app"
set "DEST=%LOCALAPPDATA%\WorkBoard"

if not exist "%SRC%\index.html" (
  echo [错误] 未找到程序文件，请先将压缩包完整解压后再双击「一键安装.bat」！
  echo.
  pause
  exit /b 1
)

echo [1/4] 正在复制程序文件到：%DEST%
if not exist "%DEST%" mkdir "%DEST%"
for %%F in (index.html styles.css app.js xlsx-lite.js export-png.js icon.png app.ico serve.js serve.ps1 启动看板.bat 卸载看板.bat) do (
  copy /y "%SRC%\%%F" "%DEST%\%%F" >nul
)
echo       完成（如已有本地数据，已自动保留，不会覆盖）

echo [2/4] 正在检测运行环境...
where node >nul 2>nul
if %errorlevel%==0 (
  echo       检测到 Node.js，将使用 Node.js 高性能模式运行。
) else (
  echo       未检测到 Node.js，将自动使用 Windows 内置模式运行（无需额外安装）。
)

echo [3/4] 正在创建桌面与开始菜单快捷方式...
powershell -NoProfile -ExecutionPolicy Bypass -Command "$ws=New-Object -ComObject WScript.Shell; $dest=$env:LOCALAPPDATA+'\WorkBoard'; $ico=Join-Path $dest 'app.ico'; $desk=[Environment]::GetFolderPath('Desktop'); $l=$ws.CreateShortcut((Join-Path $desk '工作管理看板.lnk')); $l.TargetPath=Join-Path $dest '启动看板.bat'; $l.WorkingDirectory=$dest; $l.IconLocation=$ico; $l.Description='启动工作管理看板'; $l.Save(); $sm=Join-Path ([Environment]::GetFolderPath('Programs')) '工作管理看板'; New-Item -ItemType Directory -Path $sm -Force|Out-Null; $l2=$ws.CreateShortcut((Join-Path $sm '工作管理看板.lnk')); $l2.TargetPath=Join-Path $dest '启动看板.bat'; $l2.WorkingDirectory=$dest; $l2.IconLocation=$ico; $l2.Save(); $l3=$ws.CreateShortcut((Join-Path $sm '卸载工作管理看板.lnk')); $l3.TargetPath=Join-Path $dest '卸载看板.bat'; $l3.WorkingDirectory=$dest; $l3.IconLocation='shell32.dll,31'; $l3.Save()"
echo       已在桌面创建「工作管理看板」快捷方式。

echo [4/4] 安装完成！正在为您启动工作管理看板...
echo.
echo 提示：
echo   - 以后直接双击桌面上的「工作管理看板」即可打开。
echo   - 使用期间请勿关闭弹出的黑色服务窗口；用完直接关闭即可。
echo   - 所有数据保存在：%DEST%\data.json
echo.
start "" "%DEST%\启动看板.bat"
timeout /t 3 /nobreak >nul
'@
[IO.File]::WriteAllText((Join-Path $pkgDir '一键安装.bat'), ($installBat -replace "`r?`n", "`r`n"), $utf8)

# 生成 使用说明.txt
$readme = @'
============================================
         工作管理看板 - 使用说明
============================================

【安装步骤】
1. 将本压缩包完整解压到任意文件夹（不要在压缩软件里直接双击）。
2. 双击「一键安装.bat」，等待几秒即可完成安装并自动打开浏览器。
3. 无需安装 Node.js 或任何其他软件，开箱即用。

【日常使用】
- 双击桌面上的「工作管理看板」图标即可启动。
- 启动后会弹出一个黑色小窗口，使用期间请不要关闭它；用完关掉即可，所有修改都会实时自动保存。
- 看板访问地址：http://127.0.0.1:8765

【数据保存与备份】
- 数据实时保存在：%LOCALAPPDATA%\WorkBoard\data.json
- 每天会自动备份一份到 backups 文件夹（保留最近 30 天）。
- 也可以在页面左侧栏点击「导出数据 / 导入数据」手动备份或迁移。

【升级与卸载】
- 升级：直接运行新版的一键安装.bat 即可覆盖升级，不会丢失已有数据。
- 卸载：在 Windows 开始菜单搜索「卸载工作管理看板」即可卸载（可选择是否保留数据）。
'@
[IO.File]::WriteAllText((Join-Path $pkgDir '使用说明.txt'), ($readme -replace "`r?`n", "`r`n"), $utf8)

if (Test-Path $zipPath) { Remove-Item $zipPath -Force }
Compress-Archive -Path $pkgDir -DestinationPath $zipPath -CompressionLevel Optimal
Remove-Item $stage -Recurse -Force

$sizeKB = [Math]::Round((Get-Item $zipPath).Length / 1KB, 1)
Write-Host "打包完成：$zipPath ($sizeKB KB)"
