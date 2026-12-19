@echo off
cd /d "%~dp0"
where py >nul 2>nul
if errorlevel 1 (
  echo No se encontro Python. Instala Python 3.11 o superior desde https://www.python.org/downloads/
  pause
  exit /b 1
)
py -3 -m venv .venv
call .venv\Scripts\activate.bat
python -m pip install --upgrade pip
pip install -r requirements.txt
echo.
echo Iniciando JOA-KING MultiSearch...
python -m uvicorn server:app --host 127.0.0.1 --port 8000
pause
