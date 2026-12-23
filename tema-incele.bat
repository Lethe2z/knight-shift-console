@echo off
rem Tema inceleme araci (gelistirici): temalari sirayla gezer, muzik adresi ve not toplar.
rem Kullanim: tema-incele.bat [temaId ...]   (argumansiz: tum temalar)
rem Cikis kodu: 0 uygula, 2 yarim/kapatildi, 3 gecerli tema yok, 1 hata.
setlocal
set "ELECTRON=%~dp0node_modules\electron\dist\electron.exe"
if not exist "%ELECTRON%" set "ELECTRON=%~dp0..\..\..\node_modules\electron\dist\electron.exe"
if not exist "%ELECTRON%" (
  echo Electron bulunamadi. Ana depoda npm install calistirin ^(node_modules\electron^).
  exit /b 1
)
"%ELECTRON%" "%~dp0araclar\tema-inceleme" %*
exit /b %ERRORLEVEL%
