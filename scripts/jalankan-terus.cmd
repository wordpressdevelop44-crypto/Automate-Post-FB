@echo off
rem Menjalankan dashboard dan menghidupkannya lagi bila berhenti. Log: data\server.log
cd /d "%~dp0.."
:ulang
echo [%date% %time%] mulai >> data\server.log
node dashboard\server.mjs >> data\server.log 2>&1
echo [%date% %time%] berhenti, dicoba lagi 10 detik >> data\server.log
ping -n 11 127.0.0.1 >nul
goto ulang
