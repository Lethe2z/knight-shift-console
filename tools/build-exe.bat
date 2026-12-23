@echo off
setlocal
rem Knight Shift exe derleyici.
rem Kullanim:  build-exe.bat            -> main dalinin son halini derler
rem            build-exe.bat <dal>      -> verilen dalin/commit'in son halini derler
rem Yalnizca commit'lenmis dosyalar paketlenir (yarim kalmis degisiklikler girmez).
rem Cikti: dist\Knight Shift-win32-x64\Knight Shift.exe
rem Deneme derlemesi: DC_OUT=<klasor> verilirse cikti oraya gider; dist ve masaustu kisayolu DEGISMEZ.

for %%I in ("%~dp0..") do set "ROOT=%%~fI\"
set "REF=%~1"
if "%REF%"=="" set "REF=main"
set "SRC=%TEMP%\dc-exe-src"
set "ELECTRON_VERSION=45.8.2"
set "OUT=%ROOT%dist"
if not "%DC_OUT%"=="" set "OUT=%DC_OUT%"

"%SystemRoot%\System32\tasklist.exe" /FI "IMAGENAME eq Knight Shift.exe" 2>nul | "%SystemRoot%\System32\find.exe" /I "Knight Shift.exe" >nul
if not errorlevel 1 (
  echo [HATA] Knight Shift.exe acik. Once kapat, sonra tekrar calistir.
  goto :end
)

echo [1/3] "%REF%" kaynagi hazirlaniyor...
if exist "%SRC%" rmdir /s /q "%SRC%"
mkdir "%SRC%"
pushd "%ROOT%"
git archive "%REF%" | tar -x -C "%SRC%"
if errorlevel 1 (
  popd
  echo [HATA] "%REF%" bulunamadi ya da cikarilamadi.
  goto :end
)
popd

echo [2/4] Uretim bagimliliklari kuruluyor (ws vb.)...
pushd "%SRC%"
call npm ci --omit=dev --ignore-scripts --no-audit --no-fund
set "NRC=%ERRORLEVEL%"
popd
if not "%NRC%"=="0" (
  echo [HATA] Uretim bagimliliklari kurulamadi ^(npm ci, kod %NRC%^). Sohbet ws olmadan calismaz; derleme durduruldu.
  goto :end
)
if not exist "%SRC%\node_modules\ws\package.json" (
  echo [HATA] node_modules\ws kaynakta yok; derleme durduruldu.
  goto :end
)

echo [3/4] Paketleniyor (ilk calistirmada Electron indirilebilir, birkac dakika surer)...
pushd "%SRC%"
call npx --yes @electron/packager . "Knight Shift" --platform=win32 --arch=x64 --electron-version=%ELECTRON_VERSION% --out="%OUT%" --overwrite --asar --no-prune --ignore="^/(shots|docs|test|dist|tools|shell|lobby-server|\.git|\.claude)(/|$)" --ignore="\.md$"
set "RC=%ERRORLEVEL%"
popd

if not "%RC%"=="0" (
  echo [HATA] Paketleme basarisiz oldu ^(kod %RC%^).
  goto :end
)

echo [4/4] Paket denetleniyor (asar icinde ws var mi)...
call npx --yes @electron/asar list "%OUT%\Knight Shift-win32-x64\resources\app.asar" > "%TEMP%\dc-asar-list.txt"
"%SystemRoot%\System32\findstr.exe" /I /C:"node_modules\ws\package.json" "%TEMP%\dc-asar-list.txt" >nul
if errorlevel 1 (
  echo [HATA] app.asar icinde node_modules\ws yok; paket sohbet icin eksik.
  goto :end
)

echo Tamam.
echo Cikti: %OUT%\Knight Shift-win32-x64\Knight Shift.exe
if not "%DC_OUT%"=="" (
  echo Deneme derlemesi: dist ve masaustu kisayolu degistirilmedi.
  goto :end
)
echo Masaustu kisayolu guncelleniyor...
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "%~dp0desktop-shortcut.ps1" "%OUT%\Knight Shift-win32-x64\Knight Shift.exe"
rem Klasoru ac (calistirmak icin)
if "%DC_NOPAUSE%"=="" start "" "%OUT%\Knight Shift-win32-x64"

:end
if "%DC_NOPAUSE%"=="" pause
endlocal
