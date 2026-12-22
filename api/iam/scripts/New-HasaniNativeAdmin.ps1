# Windows PowerShell 5.1+. Run interactively; no credentials in arguments or files.
# Only creates NEW accounts through native application administrator APIs.
[CmdletBinding()]
param(
    [ValidateSet('School','Payroll','PO')]
    [string[]]$Applications = @('School','Payroll','PO'),
    [string]$DisplayName = 'Nur Muhammed Faizal'
)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$VerbosePreference = 'SilentlyContinue'
$DebugPreference = 'SilentlyContinue'
$Email = 'nmfaizal10@gmail.com'
$School = 'https://hasani-school-purchase.pages.dev'
$Payroll = 'https://hasaniworkhub.onrender.com'
$PO = 'https://hasani-po-tracker.pages.dev'
$Auth = 'https://kakpeayaqquuwlyxkcdg.supabase.co'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

function Read-Secret([string]$Prompt) {
    $secure = Read-Host $Prompt -AsSecureString
    $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
    try { [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr) }
    finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr); $secure.Dispose() }
}
function Call-Api {
    param([string]$Uri, [string]$Method = 'POST', $Data, [hashtable]$Headers = @{}, $Session)
    $args = @{ Uri=$Uri; Method=$Method; Headers=$Headers; ErrorAction='Stop'; TimeoutSec=45; MaximumRedirection=0; UseBasicParsing=$true }
    if ($null -ne $Data) { $args.ContentType='application/json'; $args.Body=ConvertTo-Json -InputObject $Data -Depth 6 -Compress }
    if ($null -ne $Session) { $args.WebSession=$Session }
    Invoke-RestMethod @args
}
function Assert-State($Condition, [string]$Message) {
    if (-not $Condition) { throw $Message }
}
function School-Logout($Session) {
    if ($null -ne $Session) { try { $null=Call-Api "$School/api/auth/logout" -Headers @{Origin=$School} -Session $Session } catch {} }
}
function Po-Logout($Token, $Key) {
    if ($Token) { try { $null=Call-Api "$Auth/auth/v1/logout?scope=local" -Headers @{apikey=$Key;Authorization="Bearer $Token"} } catch {} }
}

Write-Host "Create new native administrator accounts: $Email"
Write-Host 'Existing accounts will not be reset. Do not run with transcription or a debugger.'
Write-Host 'Password reuse increases risk. A unique administrator password per application is safer.'
if ((Read-Host 'Type CREATE to proceed') -cne 'CREATE') { return }
if ([string]::IsNullOrWhiteSpace($DisplayName) -or $DisplayName.Length -gt 100) { throw 'Invalid display name.' }
$NewPassword = Read-Secret 'New login password (16+ characters, maximum 72 UTF-8 bytes)'
$Confirmation = Read-Secret 'Confirm new login password'
try {
    if ($NewPassword -cne $Confirmation -or $NewPassword.Length -lt 16 -or [Text.Encoding]::UTF8.GetByteCount($NewPassword) -gt 72) { throw 'Passwords do not match or do not meet the common policy.' }
    $Confirmation = $null
    foreach ($App in ($Applications | Select-Object -Unique)) {
        Write-Host "`n--- $App ---"
        $Phase='source login'
        $Session=$null; $VerifySession=$null; $Token=$null; $NewToken=$null; $Key=$null
        $CurrentPassword=$null; $Temp=$null; $Login=$null; $NewLogin=$null; $First=$null; $OwnerHeaders=$null
        try {
            if ((Read-Host "Create a NEW $App administrator? Type YES") -cne 'YES') { Write-Host 'Skipped.'; continue }
            $CurrentUser=Read-Host "Existing authorized $App administrator login"
            $CurrentPassword=Read-Secret 'Existing administrator password'
            Assert-State ($CurrentUser -and $CurrentPassword -and $CurrentUser -ine $Email) 'Use a different existing administrator account.'
            switch ($App) {
                'School' {
                    $Session=New-Object Microsoft.PowerShell.Commands.WebRequestSession
                    $Login=Call-Api "$School/api/auth/login" -Data @{email=$CurrentUser;password=$CurrentPassword} -Headers @{Origin=$School} -Session $Session
                    Assert-State ($Login.user.id) 'Sign-in not verified.'
                    $Phase='creation'
                    $Created=Call-Api "$School/api/admin/users" -Data @{full_name=$DisplayName;email=$Email;password=$NewPassword;role='admin'} -Headers @{Origin=$School} -Session $Session
                    Assert-State ($Created.data.id -and $Created.data.role -eq 'admin' -and $Created.data.email -eq $Email -and $null -eq $Created.data.branch_id) 'Creation not verified.'
                    $Phase='new login verification'
                    $VerifySession=New-Object Microsoft.PowerShell.Commands.WebRequestSession
                    $NewLogin=Call-Api "$School/api/auth/login" -Data @{email=$Email;password=$NewPassword} -Headers @{Origin=$School} -Session $VerifySession
                    Assert-State ($NewLogin.user.id -ceq $Created.data.id -and $NewLogin.user.email -eq $Email) 'New login not verified.'
                }
                'Payroll' {
                    $Login=Call-Api "$Payroll/api/auth/login" -Data @{username=$CurrentUser;password=$CurrentPassword}
                    Assert-State ($Login.ok -eq $true -and $Login.firstLogin -eq $false -and $Login.requiresOtp -eq $false -and -not $Login.requiresPasswordChange -and $Login.user.isSuperAdmin -eq $true -and $Login.user.adminScoped -eq $false -and $Login.user.isReviewer -eq $false -and $null -eq $Login.user.staffScope -and $Login.accessToken) 'Unrestricted Super Admin login required; no MFA bypass.'
                    $OwnerHeaders=@{Authorization="Bearer $($Login.accessToken)"}
                    $Temp=Read-Secret 'Choose DIFFERENT temporary Payroll password (keep until verification succeeds)'
                    Assert-State ($Temp -cne $NewPassword -and $Temp.Length -ge 16 -and [Text.Encoding]::UTF8.GetByteCount($Temp) -le 72) 'Invalid temporary password.'
                    $Phase='creation'
                    $Created=Call-Api "$Payroll/api/administration/admins" -Headers $OwnerHeaders -Data @{username='nmfaizal10';email=$Email;display_name=$DisplayName;password=$Temp;is_active=$true}
                    Assert-State ($Created.ok -eq $true -and $Created.admin.email -eq $Email -and $Created.admin.username -eq 'nmfaizal10' -and $Created.admin.is_active -eq $true) 'Creation not verified.'
                    $Phase='native first login'
                    $First=Call-Api "$Payroll/api/auth/login" -Data @{username=$Email;password=$Temp}
                    Assert-State ($First.ok -eq $true -and $First.requiresPasswordChange -eq $true -and $First.requiresOtp -eq $false -and $First.verificationId -and $First.user.email -eq $Email -and $First.user.isAdmin -eq $true -and $First.user.isSuperAdmin -eq $false) 'Native first-login password change not verified; complete it in Payroll.'
                    $Changed=Call-Api "$Payroll/api/auth/set-password" -Data @{verificationId=$First.verificationId;newPassword=$NewPassword}
                    Assert-State ($Changed.ok -eq $true) 'Password change not verified.'
                    $Phase='new login verification'
                    $NewLogin=Call-Api "$Payroll/api/auth/login" -Data @{username=$Email;password=$NewPassword}
                    Assert-State ($NewLogin.ok -eq $true -and $NewLogin.accessToken -and $NewLogin.firstLogin -eq $false -and $NewLogin.requiresOtp -eq $false -and -not $NewLogin.requiresPasswordChange -and $NewLogin.user.email -eq $Email -and $NewLogin.user.isAdmin -eq $true -and $NewLogin.user.isSuperAdmin -eq $false -and $NewLogin.user.isActive -eq $true) 'New administrator login not verified.'
                }
                'PO' {
                    $Key=Read-Host 'PO Tracker PUBLIC sb_publishable_ key (not a service-role or secret key)'
                    Assert-State ($Key -cmatch '^sb_publishable_[A-Za-z0-9_-]{20,200}$') 'Only a public publishable key is accepted.'
                    $Login=Call-Api "$Auth/auth/v1/token?grant_type=password" -Headers @{apikey=$Key} -Data @{email=$CurrentUser;password=$CurrentPassword}
                    $Token=$Login.access_token
                    Assert-State ($Token -and $Login.user.id -and @($Login.user.factors | Where-Object { $null -ne $_ }).Count -eq 0) 'Native login or MFA requirement not verified.'
                    $OwnerHeaders=@{Authorization="Bearer $Token";Origin=$PO}
                    $Phase='source authorization'
                    $Roster=Call-Api "$PO/api/hbpo-user-admin" -Headers $OwnerHeaders -Data @{action='list'}
                    $Actor=@($Roster.users | Where-Object { $_.id -eq $Login.user.id })
                    Assert-State ($Actor.Count -eq 1 -and $Actor[0].role -eq 'HQ_ADMIN' -and $Actor[0].active -eq $true) 'Active HQ administrator required.'
                    Assert-State (@($Roster.users | Where-Object { $_.email -eq $Email }).Count -eq 0) 'Account already exists; no changes made.'
                    $Phase='creation'
                    $Created=Call-Api "$PO/api/hbpo-user-admin" -Headers $OwnerHeaders -Data @{action='create';email=$Email;displayName=$DisplayName;password=$NewPassword;role='HQ_ADMIN';active=$true;permissions=@();branchIds=@()}
                    Assert-State ($Created.id -and $Created.email -eq $Email) 'Creation not verified.'
                    $Phase='new account verification'
                    $Roster=Call-Api "$PO/api/hbpo-user-admin" -Headers $OwnerHeaders -Data @{action='list'}
                    $Saved=@($Roster.users | Where-Object { $_.id -eq $Created.id })
                    Assert-State ($Saved.Count -eq 1 -and $Saved[0].email -eq $Email -and $Saved[0].role -eq 'HQ_ADMIN' -and $Saved[0].active -eq $true -and $Saved[0].permissions.Count -eq 0 -and $Saved[0].user_branch_access.Count -eq 0) 'Native HQ profile or membership not verified.'
                    $Phase='new login verification'
                    $NewLogin=Call-Api "$Auth/auth/v1/token?grant_type=password" -Headers @{apikey=$Key} -Data @{email=$Email;password=$NewPassword}
                    $NewToken=$NewLogin.access_token
                    Assert-State ($NewToken -and $NewLogin.user.id -eq $Created.id -and $NewLogin.user.email -eq $Email -and @($NewLogin.user.factors | Where-Object { $null -ne $_ }).Count -eq 0) 'New login not verified.'
                    $NewRoster=Call-Api "$PO/api/hbpo-user-admin" -Headers @{Authorization="Bearer $NewToken";Origin=$PO} -Data @{action='list'}
                    Assert-State (@($NewRoster.users | Where-Object { $_.id -eq $Created.id -and $_.role -eq 'HQ_ADMIN' -and $_.active -eq $true }).Count -eq 1) 'New account HQ authorization not verified.'
                }
            }
            Write-Host "$App : NEW ADMIN ACCOUNT AND LOGIN VERIFIED" -ForegroundColor Green
        } catch {
            $Status=''
            try { if ($_.Exception.Response) { $Status=" (HTTP $([int]$_.Exception.Response.StatusCode))" } } catch {}
            Write-Host "$App : NOT VERIFIED at $Phase$Status. Check the native app before retrying; a new account may already exist." -ForegroundColor Yellow
        } finally {
            if ($App -eq 'School') { School-Logout $VerifySession; School-Logout $Session }
            if ($App -eq 'PO') { Po-Logout $NewToken $Key; Po-Logout $Token $Key }
            $CurrentPassword=$null; $Temp=$null; $Login=$null; $NewLogin=$null; $First=$null; $Changed=$null; $Token=$null; $NewToken=$null; $OwnerHeaders=$null; $Session=$null; $VerifySession=$null
        }
    }
} finally { $NewPassword=$null; $Confirmation=$null }
Write-Host 'Remaining five applications are not provisioned by this script.'
