
# ============================== EMRS PERSONNEL MFA PATCH ==============================
# Safely enables mandatory MFA for Personnel, Dispatcher, and Administrator.
# Creates backups and automatically restores original files if syntax checks fail.

$ErrorActionPreference = 'Stop'
$Backend = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $Backend

function Replace-ExactlyOnce {
    param(
        [string]$Content,
        [string]$Old,
        [string]$New,
        [string]$Description
    )

    $first = $Content.IndexOf($Old, [StringComparison]::Ordinal)

    if ($first -lt 0) {
        throw "Cannot find expected original code: $Description"
    }

    $second = $Content.IndexOf(
        $Old,
        $first + $Old.Length,
        [StringComparison]::Ordinal
    )

    if ($second -ge 0) {
        throw "Code appears more than once; stopping safely: $Description"
    }

    return $Content.Remove($first, $Old.Length).Insert($first, $New)
}

$files = @(
    'services\loginService.js',
    'services\sessionService.js',
    'routes\authRoutes.js',
    'setup-staff-mfa.js'
)

$original = @{}
$updated = @{}

try {
    # ============================== READ AND VALIDATE FILES ==============================

    foreach ($file in $files) {
        $path = Join-Path $Backend $file

        if (!(Test-Path $path)) {
            throw "Required file is missing: $file"
        }

        $original[$file] = [System.IO.File]::ReadAllText(
            $path,
            [System.Text.Encoding]::UTF8
        )

        $updated[$file] = $original[$file]
    }

    # ============================== 1. LOGIN SERVICE ==============================

    $f = 'services\loginService.js'

    $updated[$f] = Replace-ExactlyOnce $updated[$f] `
        '// Dispatcher and Administrator accounts must complete authenticator MFA.' `
        '// Personnel, Dispatcher, and Administrator accounts must complete authenticator MFA.' `
        'Login service MFA comment'

    $updated[$f] = Replace-ExactlyOnce $updated[$f] `
        'if ([3, 4].includes(Number(account.role_id))) {' `
        'if ([2, 3, 4].includes(Number(account.role_id))) {' `
        'Login service staff role check'

    # ============================== 2. SESSION SERVICE ==============================

    $f = 'services\sessionService.js'

    $updated[$f] = Replace-ExactlyOnce $updated[$f] `
        '![3, 4].includes(Number(roleId))' `
        '![2, 3, 4].includes(Number(roleId))' `
        'Pending MFA session role check'

    $updated[$f] = Replace-ExactlyOnce $updated[$f] `
        'Valid privileged account information is required for MFA.' `
        'Valid staff account information is required for MFA.' `
        'Pending MFA validation message'

    if ($updated[$f].Contains('STAFF_SESSION_POLICY')) {
        throw 'STAFF_SESSION_POLICY already exists. Stopping safely.'
    }

    $registrationHeading = '/* ============================== REGISTRATION SESSION POLICY ============================== */'

    $staffPolicy = @'
// Staff retain the current 20-minute idle and 12-hour absolute session limits.
const STAFF_SESSION_POLICY = Object.freeze({
    idleTimeoutMs: 20 * 60 * 1000,
    absoluteTimeoutMs: 12 * 60 * 60 * 1000,
    warningMs: 2 * 60 * 1000
});

'@

    $updated[$f] = Replace-ExactlyOnce $updated[$f] `
        $registrationHeading `
        ($staffPolicy + $registrationHeading) `
        'Staff session policy insertion'

    $newline = if ($updated[$f].Contains("`r`n")) {
        "`r`n"
    } else {
        "`n"
    }

    $updated[$f] = Replace-ExactlyOnce $updated[$f] `
        '    RESIDENT_SESSION_POLICY,' `
        ("    RESIDENT_SESSION_POLICY," + $newline + "    STAFF_SESSION_POLICY,") `
        'Staff session policy export'

    # ============================== 3. AUTH ROUTES ==============================

    $f = 'routes\authRoutes.js'

    $updated[$f] = Replace-ExactlyOnce $updated[$f] `
        '![3, 4].includes(Number(pending.roleId))' `
        '![2, 3, 4].includes(Number(pending.roleId))' `
        'MFA verification role check'

    $updated[$f] = Replace-ExactlyOnce $updated[$f] `
        'sessionService.createAuthenticatedSession(req, account, sessionService.RESIDENT_SESSION_POLICY)' `
        'sessionService.createAuthenticatedSession(req, account, sessionService.STAFF_SESSION_POLICY)' `
        'Staff session policy during MFA verification'

    # ============================== 4. STAFF MFA ENROLLMENT ==============================

    $f = 'setup-staff-mfa.js'

    $updated[$f] = Replace-ExactlyOnce $updated[$f] `
        'Dispatcher/Administrator user ID: ' `
        'Personnel/Dispatcher/Administrator user ID: ' `
        'Staff enrollment prompt'

    $updated[$f] = Replace-ExactlyOnce $updated[$f] `
        'role_id IN (3, 4)' `
        'role_id IN (2, 3, 4)' `
        'Staff enrollment role filter'

    $updated[$f] = Replace-ExactlyOnce $updated[$f] `
        'The selected account is not an active Dispatcher or Administrator.' `
        'The selected account is not an active Personnel, Dispatcher, or Administrator.' `
        'Staff enrollment validation message'

    # ============================== BACKUP ORIGINAL FILES ==============================

    $backupFolder = Join-Path $Backend (
        'mfa-patch-backup-' + (Get-Date -Format 'yyyyMMdd-HHmmss')
    )

    New-Item -ItemType Directory -Path $backupFolder | Out-Null

    foreach ($file in $files) {
        $backupName = $file -replace '[\\/]', '_'
        Copy-Item (Join-Path $Backend $file) `
            (Join-Path $backupFolder $backupName)
    }

    # ============================== APPLY PATCH ==============================

    $utf8 = [System.Text.UTF8Encoding]::new($false)

    try {
        foreach ($file in $files) {
            [System.IO.File]::WriteAllText(
                (Join-Path $Backend $file),
                $updated[$file],
                $utf8
            )
        }

        # ============================== SYNTAX CHECKS ==============================

        foreach ($file in $files) {
            Write-Host "Checking $file ..."

            & node --check (Join-Path $Backend $file)

            if ($LASTEXITCODE -ne 0) {
                throw "JavaScript syntax check failed: $file"
            }
        }
    }
    catch {
        Write-Host ''
        Write-Host 'A check failed. Restoring original files...' -ForegroundColor Yellow

        foreach ($file in $files) {
            $backupName = $file -replace '[\\/]', '_'

            Copy-Item `
                (Join-Path $backupFolder $backupName) `
                (Join-Path $Backend $file) `
                -Force
        }

        throw
    }

    # ============================== SUCCESS ==============================

    Write-Host ''
    Write-Host 'SUCCESS: Personnel MFA patch applied.' -ForegroundColor Green
    Write-Host 'All four JavaScript syntax checks passed.'
    Write-Host "Backups saved in: $backupFolder"
    Write-Host ''
    Write-Host 'No database tables, passwords, or authenticator entries were changed.'
}
catch {
    Write-Host ''
    Write-Host "PATCH STOPPED: $($_.Exception.Message)" -ForegroundColor Red
    Write-Host 'Do not attempt manual edits if the patch stops.'
    exit 1
}
