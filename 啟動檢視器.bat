@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo 正在啟動本機 3D 場景檢視器伺服器 (http://localhost:8080)...
echo 關閉此視窗即可停止伺服器。
start "" http://localhost:8080/
python -m http.server 8080
