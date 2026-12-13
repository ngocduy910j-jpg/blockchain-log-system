@echo off
title BlockLog Guard - Startup
color 0A

echo.
echo ============================================
echo   BLOCKCHAIN LOG INTEGRITY SYSTEM
echo   BlockLog Guard - Startup Script
echo ============================================
echo.

:: Check Node.js
node --version >nul 2>&1
if %errorlevel% neq 0 (
    echo [ERROR] Node.js chua duoc cai dat!
    echo        Tai tai: https://nodejs.org/
    pause
    exit /b 1
)

echo [OK] Node.js da san sang
echo.

:: Check if node_modules exists
if not exist "node_modules" (
    echo [INFO] Dang cai dat dependencies...
    npm install
    if %errorlevel% neq 0 (
        echo [ERROR] npm install that bai!
        pause
        exit /b 1
    )
    echo [OK] Dependencies da duoc cai dat
    echo.
)

:: Check if compiled
if not exist "artifacts" (
    echo [INFO] Dang compile Smart Contract...
    npx hardhat compile
    echo [OK] Compile thanh cong
    echo.
)

echo ============================================
echo   HUONG DAN KHOI DONG:
echo ============================================
echo.
echo   BUOC 1: Mo Terminal moi, chay:
echo           npx hardhat node
echo.
echo   BUOC 2: Doi Hardhat node san sang, roi chay:
echo           npx hardhat run scripts/deploy.js --network localhost
echo.
echo   BUOC 3: Chay backend:
echo           node backend/server.js
echo.
echo   BUOC 4: Mo trinh duyet:
echo           http://localhost:3000
echo ============================================
echo.

set /p choice="Ban da chay Hardhat node chua? (c/n): "
if /i "%choice%"=="c" (
    echo.
    echo [INFO] Dang deploy Smart Contract...
    npx hardhat run scripts/deploy.js --network localhost
    if %errorlevel% neq 0 (
        echo [WARN] Deploy that bai - co the Hardhat node chua chay
        echo        Chay 'npx hardhat node' truoc, roi thu lai
    ) else (
        echo [OK] Deploy thanh cong!
        echo.
        echo [INFO] Dang khoi dong Backend Server...
        start "BlockLog Backend" cmd /k "node backend/server.js"
        timeout /t 2 /nobreak >nul
        echo [OK] Backend dang chay!
        echo.
        echo [INFO] Mo trinh duyet...
        start http://localhost:3000
    )
) else (
    echo.
    echo [INFO] Vui long mo Terminal moi va chay: npx hardhat node
    echo        Sau do chay lai file nay.
)

echo.
pause
