# exe와 msi를 각각 설치하고, 화면을 찍고, 앱을 시험한 뒤 제거한다.
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $false
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
New-Item -ItemType Directory -Force screenshots | Out-Null

# 평소 3분이면 끝난다. 멈추면 서버가 로그도 없이 끊기므로, 그 전에 상황을 남기고 시험하던 프로세스를 끝낸다.
$stuck = "$PWD\screenshots\stuck.txt"
$watchdog = Start-ThreadJob -ArgumentList $stuck {
  param($stuck)
  Start-Sleep 360
  $list = Get-CimInstance Win32_Process | Where-Object Name -Match '^(node|Logling|logling-win-x64|msiexec|cmd|Un_.*|Uninstall Logling|pwsh|powershell)\.exe$' |
    ForEach-Object { "$($_.ProcessId) <- $($_.ParentProcessId) $($_.CreationDate.ToString('HH:mm:ss')) $($_.CommandLine)" }
  $list = "멈춤: $(Get-Date -Format HH:mm:ss)`n$($list -join "`n")"
  [Console]::WriteLine($list)
  Set-Content $stuck $list
  Add-Type -AssemblyName System.Windows.Forms, System.Drawing
  try {
    $b = [Windows.Forms.Screen]::PrimaryScreen.Bounds
    $bmp = New-Object Drawing.Bitmap $b.Width, $b.Height
    [Drawing.Graphics]::FromImage($bmp).CopyFromScreen($b.Location, [Drawing.Point]::Empty, $b.Size)
    $bmp.Save("$(Split-Path $stuck)\stuck.png")
  } catch { [Console]::WriteLine("화면 캡처 실패: $_") }
  Get-Process node, Logling, logling-win-x64, msiexec -ErrorAction Ignore | Stop-Process -Force -ErrorAction Ignore
}

function Shot($name) {
  try {
    $b = [Windows.Forms.Screen]::PrimaryScreen.Bounds
    $bmp = New-Object Drawing.Bitmap $b.Width, $b.Height
    [Drawing.Graphics]::FromImage($bmp).CopyFromScreen($b.Location, [Drawing.Point]::Empty, $b.Size)
    $bmp.Save("$PWD\screenshots\$name.png")
  } catch { Write-Host "  화면 캡처 생략: $_" }
}
function Installed { Get-ChildItem "$env:LOCALAPPDATA\Programs", $env:ProgramFiles -Filter Logling.exe -Recurse -Depth 2 -ErrorAction Ignore | Select-Object -First 1 }
function Stop-App { Get-Process Logling -ErrorAction Ignore | Stop-Process -Force; Start-Sleep 2 }
function Until($what, $seconds, $check) {
  for ($i = 0; $i -lt $seconds; $i++) { if (& $check) { Write-Host "✓ $what"; return }; Start-Sleep 1 }
  Shot 'timeout'; throw "시간 초과: $what"
}
function Test-Update($name, $file) {
  # 연결 안내 창이 버튼을 가리지 않게 한다.
  if ($env:CI) { New-Item -ItemType Directory -Force "$HOME\.claude-usage-widget" | Out-Null; Set-Content "$HOME\.claude-usage-widget\widget.json" '{"asked":true,"language":"ko"}' }
  node test/updated.js (Installed).FullName $file "screenshots/$name-update.png" | Out-Host
  if ($LASTEXITCODE) { Shot "$name-update-failed"; $script:failed += "$name 업데이트"; return $false }
  return $true
}
function Test-App($name) {
  # 설치 직후 저절로 켜졌던 앱의 기록을 지워 첫 실행 상태로 되돌린다.
  if ($env:CI) { Remove-Item -Recurse -Force -ErrorAction Ignore "$HOME\.claude-usage-widget" }
  # 평소 사용자 환경에서 켜지고 유지되는지
  $p = Start-Process (Installed).FullName -PassThru
  Start-Sleep 8
  Shot "$name-app"
  if ($p.HasExited) { throw "앱이 바로 꺼졌습니다: $($p.ExitCode)" }
  Write-Host "✓ ${name}: 앱이 켜진 채로 유지됨"
  # 처음 켰을 때 뜨는 안내 창에서 Enter(하드웨어 가속 사용), Enter(연결)
  $settings = "$HOME\.claude\settings.json"
  (New-Object -ComObject WScript.Shell).AppActivate($p.Id) | Out-Null
  Start-Sleep 1
  [Windows.Forms.SendKeys]::SendWait('{ENTER}')
  Start-Sleep 3
  Shot "$name-ask-connect"
  [Windows.Forms.SendKeys]::SendWait('{ENTER}')
  Start-Sleep 5
  Shot "$name-connected"
  $ok = (Test-Path $settings) -and (Get-Content $settings -Raw).Contains('.claude-usage-widget')
  Write-Host "$(if ($ok) { '✓' } else { '✗' }) ${name}: 안내 창의 연결 버튼 → 설정 등록"
  Stop-App
  node test/installed.js (Installed).FullName "screenshots/$name"
  if ($LASTEXITCODE) { $script:failed += $name }
  if ($env:CI) { Remove-Item -Recurse -Force -ErrorAction Ignore "$HOME\.claude-usage-widget", $settings }
}

# 같은 msi는 설치된 제품으로 알아보므로, 제품 코드를 바꿔 새 버전처럼 만든다. 새 제품 코드를 돌려준다.
function New-Msi($from, $to) {
  Copy-Item $from $to
  $code = "{$([guid]::NewGuid().ToString().ToUpper())}"
  $db = (New-Object -ComObject WindowsInstaller.Installer).OpenDatabase($to, 1)
  $view = $db.OpenView("UPDATE ``Property`` SET ``Value`` = '$code' WHERE ``Property`` = 'ProductCode'")
  $null = $view.Execute(); $null = $view.Close()
  $info = $db.SummaryInformation(1)
  $info.GetType().InvokeMember('Property', 'SetProperty', $null, $info, @(9, "{$([guid]::NewGuid().ToString().ToUpper())}")) | Out-Null
  $null = $info.Persist(); $null = $db.Commit()
  foreach ($o in $view, $info, $db) { [Runtime.InteropServices.Marshal]::ReleaseComObject($o) | Out-Null }
  return $code
}

$failed = @()
Write-Host '== exe'
Start-Process (Get-Item dist/*.exe).FullName
foreach ($i in 1..4) { Start-Sleep 2; Shot "exe-install-$i" }
Until 'exe: 설치하면 앱이 저절로 켜짐' 90 { Get-Process Logling -ErrorAction Ignore }
Start-Sleep 5
Stop-App
Write-Host "  위치: $((Installed).FullName)"
Test-App 'exe'
# 설치 파일은 확인하기도 전에 끝날 수 있어, 실행 중인지 대신 이전 설치가 교체됐는지 본다.
$old = "$((Installed).DirectoryName)\이전 설치.txt"
Set-Content $old '업데이트하면 폴더째 지워진다'
if ((Test-Update 'exe' (Get-Item dist/*.exe).FullName)) {
  Until 'exe: 업데이트가 이전 설치를 교체함' 60 { -not (Test-Path $old) }
  Until 'exe: 업데이트 설치가 끝남' 90 { -not (Get-Process logling-win-x64 -ErrorAction Ignore) }
  Until 'exe: 업데이트한 앱이 저절로 켜짐' 60 { Get-Process Logling -ErrorAction Ignore }
  Start-Sleep 5
  Shot 'exe-updated'
}
Stop-App
Start-Process "$((Installed).DirectoryName)\Uninstall Logling.exe" -ArgumentList /S
Until 'exe: 제거' 60 { -not (Installed) }

Write-Host '== msi'
$msi = (Get-Item dist/*.msi).FullName
$shell = New-Object -ComObject WScript.Shell
function Press($setup, $name, $keys) {
  $shell.AppActivate($setup.Id) | Out-Null
  Start-Sleep 1
  if ($keys -like '*{UP}*') { $shell.SendKeys('{UP}'); Start-Sleep 1; $keys = $keys.Replace('{UP}', '') }
  Shot $name
  if ($keys) { $shell.SendKeys($keys); Start-Sleep 3 }
}
# 영어로 준비 화면까지만 본 뒤 닫는다.
$setup = Start-Process msiexec -ArgumentList '/i', "`"$msi`"" -PassThru
Start-Sleep 6
foreach ($i in 1..4) { Press $setup "msi-en-$i" $(if ($i -lt 4) { '{ENTER}' }) }
Stop-Process -Id $setup.Id -Force
Start-Sleep 3
# 첫 화면에서 한국어를 고르고 끝까지 설치한다. 순서: 언어, 시작, 범위, 준비
$setup = Start-Process msiexec -ArgumentList '/i', "`"$msi`"", '/l*v', 'screenshots\msi-wizard.log' -PassThru
Start-Sleep 6
Press $setup 'msi-ko-1' '{UP}{ENTER}'
foreach ($i in 2..4) { Press $setup "msi-ko-$i" '{ENTER}' }
for ($i = 0; $i -lt 60 -and -not (Installed); $i++) { Start-Sleep 1 }
Start-Sleep 10
Press $setup 'msi-ko-5' '{ENTER}'
Start-Sleep 8
Shot 'msi-ko-6'
$widget = Get-Content "$HOME\.claude-usage-widget\widget.json" -Raw -ErrorAction Ignore
$settings = Get-Content "$HOME\.claude\settings.json" -Raw -ErrorAction Ignore
$ok = "$widget" -match '"language":\s*"ko"' -and "$widget" -match '"gpu":\s*true' -and "$settings".Contains('.claude-usage-widget')
Write-Host "$(if ($ok) { '✓' } else { '✗' }) msi: 마법사에서 고른 언어, 연결, 하드웨어 가속이 앱에 적용됨"
if (-not $ok) { Write-Host "  widget.json: $widget"; $failed += 'msi 마법사' }
if (-not $setup.HasExited) { Stop-Process -Id $setup.Id -Force }
if ($env:CI) { Remove-Item -Force -ErrorAction Ignore "$HOME\.claude\settings.json" }
Stop-App
if (-not (Installed)) {
  Write-Host '  마법사를 끝까지 누르지 못해 조용히 설치합니다.'
  Start-Process msiexec -ArgumentList '/i', "`"$msi`"", '/qn', '/l*v', 'screenshots\msi.log' -Wait
}
Until 'msi: 설치' 5 { Installed }
Write-Host "  위치: $((Installed).FullName)"
Test-App 'msi'
$new = "$PWD\dist\new\$(Split-Path $msi -Leaf)"
New-Item -ItemType Directory -Force (Split-Path $new) | Out-Null
$code = New-Msi $msi $new
$state = { (New-Object -ComObject WindowsInstaller.Installer).ProductState($code) }
$dir = (Installed).DirectoryName
if ((Test-Update 'msi' $new)) {
  # 아무것도 누르지 않아도 설치가 끝나고 마지막 화면에서 기다려야 한다.
  for ($i = 0; $i -lt 60 -and (& $state) -ne 5; $i++) { if ($i -eq 3) { Shot 'msi-update-progress' }; Start-Sleep 1 }
  Start-Sleep 5
  Shot 'msi-update-finish'
  $ui = Get-Process msiexec -ErrorAction Ignore | Where-Object MainWindowTitle | Select-Object -First 1
  $ok = (& $state) -eq 5 -and $ui.MainWindowTitle -eq 'Logling 설치' -and (Installed).DirectoryName -eq $dir -and -not (Get-Process Logling -ErrorAction Ignore)
  Write-Host "$(if ($ok) { '✓' } else { '✗' }) msi: 업데이트가 저절로 설치되고 마지막 화면만 뜸 (창: $($ui.MainWindowTitle), 상태: $(& $state))"
  if ($ok) {
    Press $ui 'msi-update-press' '{ENTER}'
    Until 'msi: 마침을 누르면 업데이트한 앱이 켜짐' 30 { Get-Process Logling -ErrorAction Ignore }
    Start-Sleep 5
    Shot 'msi-updated'
    $widget = Get-Content "$HOME\.claude-usage-widget\widget.json" -Raw
    $ok = $widget -match '"language":\s*"ko"' -and $widget -match '"gpu":\s*true'
    Write-Host "$(if ($ok) { '✓' } else { '✗' }) msi: 업데이트해도 언어와 하드웨어 가속이 그대로임"
  }
  if (-not $ok) { $failed += 'msi 업데이트' }
}
Get-Process msiexec -ErrorAction Ignore | Where-Object MainWindowTitle | Stop-Process -Force
Stop-App
foreach ($p in $code, "`"$msi`"") { Start-Process msiexec -ArgumentList '/x', $p, '/qn' -Wait }
Until 'msi: 제거' 60 { -not (Installed) }
if (Test-Path $stuck) { $failed += '멈춤(stuck.txt)' }
if ($failed) { throw "시험 실패: $failed" }
