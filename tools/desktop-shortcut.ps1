# Masaustune "Knight Shift" kisayolu olusturur/gunceller. Kullanim: desktop-shortcut.ps1 <exe yolu>
param([Parameter(Mandatory = $true)][string]$Exe)
if (-not (Test-Path -LiteralPath $Exe)) { Write-Host "[UYARI] Exe bulunamadi: $Exe"; exit 1 }
$desktop = [Environment]::GetFolderPath('Desktop')
$lnk = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path $desktop 'Knight Shift.lnk'))
$lnk.TargetPath = $Exe
$lnk.WorkingDirectory = Split-Path -Parent $Exe
$lnk.IconLocation = "$Exe,0"
$lnk.Save()
Write-Host "Masaustu kisayolu guncellendi: $(Join-Path $desktop 'Knight Shift.lnk')"
