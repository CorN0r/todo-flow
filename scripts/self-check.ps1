# TodoFlow Self-Check Script (PowerShell)
# Runs all tests and verifies project health.

param(
    [switch]$SkipFrontend,
    [switch]$SkipRust,
    [switch]$Quick
)

$ErrorActionPreference = "Stop"
$ProjectRoot = Split-Path -Parent $PSScriptRoot
$Pass = 0
$Fail = 0

function Log-Pass { Write-Host "[PASS] $args" -ForegroundColor Green; $script:Pass++ }
function Log-Fail { Write-Host "[FAIL] $args" -ForegroundColor Red; $script:Fail++ }
function Log-Info { Write-Host "[INFO] $args" -ForegroundColor Yellow }

function Invoke-NativeCommand {
    param([scriptblock]$Command)
    $prevPreference = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    try {
        $global:LASTEXITCODE = 0
        & $Command | Out-Host
        return [int]$LASTEXITCODE
    } finally {
        $ErrorActionPreference = $prevPreference
    }
}

Set-Location $ProjectRoot

Write-Host "==============================" -ForegroundColor Cyan
Write-Host "  TodoFlow Self-Check (PS)"
Write-Host "  $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')"
Write-Host "==============================" -ForegroundColor Cyan
Write-Host ""

# 1. Verify required files exist
Write-Host "--- Checking project files ---"
$RequiredFiles = @(
    "src-tauri\Cargo.toml",
    "src-tauri\src\lib.rs",
    "src-tauri\src\main.rs",
    "src-tauri\src\db\task_repo.rs",
    "src-tauri\src\db\tag_repo.rs",
    "src-tauri\src\db\attachment_repo.rs",
    "src-tauri\tests\ipc_integration.rs",
    "src\test\setup.ts",
    "src\test\test-utils.tsx",
    "src\test\mocks.ts"
)
foreach ($file in $RequiredFiles) {
    if (Test-Path $file) {
        Log-Pass "File exists: $file"
    } else {
        Log-Fail "File missing: $file"
    }
}

# 2. Check snapshot file count
Write-Host ""
Write-Host "--- Checking snapshots ---"
$SnapDir = "src\test\visual\__snapshots__"
if (Test-Path $SnapDir) {
    $SnapCount = (Get-ChildItem -Path $SnapDir -Filter "*.snap" -File).Count
    if ($SnapCount -ge 3) {
        Log-Pass "Snapshot files: $SnapCount (threshold: 3)"
    } else {
        Log-Fail "Snapshot files: $SnapCount (expected >= 3)"
    }
} else {
    Log-Fail "Snapshot directory not found: $SnapDir"
}

# 3. Frontend static checks (TypeScript + ESLint) & tests
if (-not $SkipFrontend) {
    Write-Host ""
    Write-Host "--- Running TypeScript typecheck ---"
    $tscExit = Invoke-NativeCommand { npx tsc -b --noEmit }
    if ($tscExit -eq 0) {
        Log-Pass "TypeScript typecheck passed"
    } else {
        Log-Fail "TypeScript typecheck failed"
    }

    Write-Host ""
    Write-Host "--- Running ESLint ---"
    $lintExit = Invoke-NativeCommand { npm run lint }
    if ($lintExit -eq 0) {
        Log-Pass "ESLint passed"
    } else {
        Log-Fail "ESLint failed"
    }

    Write-Host ""
    Write-Host "--- Running frontend tests ---"
    if ($Quick) {
        Log-Info "Quick mode: running smoke test subset"
        $exitCode = Invoke-NativeCommand { npx vitest run src/test/utils.test.ts src/test/components/TaskCard.test.tsx src/test/stores --reporter=dot }
    } else {
        $exitCode = Invoke-NativeCommand { npx vitest run --reporter=dot }
    }
    if ($exitCode -eq 0) {
        Log-Pass "Frontend tests passed"
    } else {
        Log-Fail "Frontend tests failed"
    }
} else {
    Log-Info "Skipping frontend checks"
}

# 4. Rust tests & Clippy
if (-not $SkipRust) {
    Write-Host ""
    Write-Host "--- Running Rust tests ---"
    Push-Location src-tauri
    try {
        $cargoTestExit = Invoke-NativeCommand { cargo test }
        if ($cargoTestExit -eq 0) {
            Log-Pass "Rust tests passed"
        } else {
            Log-Fail "Rust tests failed"
        }

        if (-not $Quick) {
            Write-Host ""
            Write-Host "--- Running Rust Clippy ---"
            $clippyExit = Invoke-NativeCommand { cargo clippy --all-targets -- -D warnings }
            if ($clippyExit -eq 0) {
                Log-Pass "Rust Clippy passed"
            } else {
                Log-Fail "Rust Clippy failed"
            }
        }
    } finally {
        Pop-Location
    }
} else {
    Log-Info "Skipping Rust checks"
}

# Summary
Write-Host ""
Write-Host "==============================" -ForegroundColor Cyan
Write-Host "  Results: $Pass passed, $Fail failed" -ForegroundColor $(if ($Fail -gt 0) { "Red" } else { "Green" })
Write-Host "==============================" -ForegroundColor Cyan

exit $Fail
