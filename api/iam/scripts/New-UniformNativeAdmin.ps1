# Windows PowerShell 5.1+. Uses ONLY Uniform Tracker's existing authorized user API.
# No Supabase dashboard, service key, SQL, or direct database writes.
[CmdletBinding()]
param([string]$DisplayName='Nur Muhammed Faizal')
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
$VerbosePreference='SilentlyContinue'
$DebugPreference='SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12
$Base='https://bbvgmsvdbhjolkgomyib.supabase.co'
$Email='nmfaizal10@gmail.com'
function Read-Secret([string]$Prompt) {
    $s=Read-Host $Prompt -AsSecureString
    $p=[Runtime.InteropServices.Marshal]::SecureStringToBSTR($s)
    try {[Runtime.InteropServices.Marshal]::PtrToStringBSTR($p)}
    finally {[Runtime.InteropServices.Marshal]::ZeroFreeBSTR($p);$s.Dispose()}
}
function Call-Api([string]$Path,$Data,[string]$Token='', [string]$Method='POST') {
    $h=@{apikey=$Key}
    if($Token){$h.Authorization="Bearer $Token"}
    $params=@{Uri=($Base+$Path);Method=$Method;Headers=$h;UseBasicParsing=$true;MaximumRedirection=0;TimeoutSec=45;ErrorAction='Stop'}
    if($null -ne $Data){$params.ContentType='application/json';$params.Body=ConvertTo-Json -InputObject $Data -Depth 6 -Compress}
    Invoke-RestMethod @params
}
function Verify($Condition){if(-not $Condition){throw 'Native response not verified.'}}
function Sign-In($Address,$Password) {
    Call-Api '/auth/v1/token?grant_type=password' @{email=$Address;password=$Password}
}
function No-Mfa($Login){
    $Login.access_token -and $Login.user.id -and @($Login.user.factors|Where-Object {$null -ne $_}).Count -eq 0
}
function Valid-Guid($Value){
    $Parsed=[Guid]::Empty
    [Guid]::TryParse([string]$Value,[ref]$Parsed) -and $Parsed -ne [Guid]::Empty
}
Write-Host "Create a NEW Uniform Tracker HQ administrator: $Email"
Write-Host 'This follows the existing two-step HQ UI: create branch staff, then explicitly promote to HQ Admin.'
Write-Host 'A temporary generated password is used until HQ promotion; existing accounts are not changed.'
Write-Host 'Do not run with PowerShell transcription or debugging enabled.'
if((Read-Host 'Type CREATE HQ ADMIN to authorize both operations') -cne 'CREATE HQ ADMIN'){return}
$Key=Read-Host 'Uniform Tracker PUBLIC sb_publishable_ key (never a service-role or secret key)'
if($Key -cnotmatch '^sb_publishable_[A-Za-z0-9_-]{20,200}$'){throw 'Public publishable key required.'}
$Owner=(Read-Host 'Existing active Uniform HQ administrator email').Trim().ToLowerInvariant()
if($Owner -eq $Email -or $Owner -notmatch '^[^\s@]+@[^\s@]+\.[^\s@]+$'){throw 'A different existing HQ administrator is required.'}
$Branch=(Read-Host 'Existing branch ID for temporary STAFF creation (e.g. b1; native server validates)').Trim()
if($Branch -cnotmatch '^[a-zA-Z0-9_-]{1,100}$'){throw 'Invalid branch ID.'}
$DisplayName=$DisplayName.Trim()
if(-not $DisplayName -or $DisplayName.Length -gt 100){throw 'Invalid display name.'}
$Phase='password input'
$OwnerToken=$null;$NewToken=$null;$Created=$null;$Promoted=$null;$NewLogin=$null;$Login=$null
try {
    $NewPassword=Read-Secret 'New common login password (16+ characters, maximum 72 UTF-8 bytes)'
    $Confirm=Read-Secret 'Confirm new common login password'
    Verify ($NewPassword -ceq $Confirm -and $NewPassword.Length -ge 16 -and [Text.Encoding]::UTF8.GetByteCount($NewPassword) -le 72)
    $Confirm=$null
    $OwnerPassword=Read-Secret 'Existing HQ administrator password'
    $Phase='source HQ sign-in'
    $Login=Sign-In $Owner $OwnerPassword
    $OwnerToken=$Login.access_token
    Verify (No-Mfa $Login)
    $Profile=Call-Api '/rest/v1/rpc/app_profile' @{} $OwnerToken
    Verify ($Profile.id -eq $Login.user.id -and $Profile.username -eq $Owner -and $Profile.active -eq $true -and $Profile.role -eq 'HQ_ADMIN' -and $null -eq $Profile.branchId)
    $Phase='temporary staff creation'
    $rng=[Security.Cryptography.RandomNumberGenerator]::Create()
    $bytes=New-Object byte[] 32
    try {$rng.GetBytes($bytes);$Temporary='A1!'+[Convert]::ToBase64String($bytes)}
    finally {$rng.Dispose();[Array]::Clear($bytes,0,$bytes.Length)}
    $Created=Call-Api '/functions/v1/admin-users' @{name=$DisplayName;username=$Email;password=$Temporary;role='BRANCH_STAFF';branchId=$Branch} $OwnerToken
    Verify ((Valid-Guid $Created.id) -and $Created.username -eq $Email -and $Created.role -eq 'BRANCH_STAFF' -and $Created.branchId -eq $Branch -and $Created.active -eq $true -and $Created.id -ne $Profile.id)
    $Phase='native HQ promotion and password setup'
    $Promoted=Call-Api '/functions/v1/admin-users' @{id=$Created.id;name=$DisplayName;role='HQ_ADMIN';branchId=$null;active=$true;password=$NewPassword} $OwnerToken 'PUT'
    Verify ($Promoted.id -eq $Created.id -and $Promoted.username -eq $Email -and $Promoted.role -eq 'HQ_ADMIN' -and $null -eq $Promoted.branchId -and $Promoted.active -eq $true)
    $Phase='new account sign-in verification'
    $NewLogin=Sign-In $Email $NewPassword
    $NewToken=$NewLogin.access_token
    Verify ((No-Mfa $NewLogin) -and $NewLogin.user.id -eq $Created.id -and $NewLogin.user.email -eq $Email)
    $NewProfile=Call-Api '/rest/v1/rpc/app_profile' @{} $NewToken
    Verify ($NewProfile.id -eq $Created.id -and $NewProfile.username -eq $Email -and $NewProfile.role -eq 'HQ_ADMIN' -and $NewProfile.active -eq $true -and $null -eq $NewProfile.branchId)
    Write-Host "UNIFORM TRACKER: NEW HQ ADMIN AND NATIVE EMAIL LOGIN VERIFIED" -ForegroundColor Green
} catch {
    $Status=''
    try {if($_.Exception.Response){$Status=" (HTTP $([int]$_.Exception.Response.StatusCode))"}}catch{}
    Write-Host "NOT VERIFIED at $Phase$Status. Do not retry automatically. Check the native HQ user list; a new staff or HQ record may exist." -ForegroundColor Yellow
    Write-Host 'If password setup failed, an existing HQ admin must inspect the new record and use the native reset/role controls.'
} finally {
    foreach($Token in @($OwnerToken,$NewToken)){if($Token){try{$null=Call-Api '/auth/v1/logout?scope=local' $null $Token}catch{}}}
    $NewPassword=$null;$Confirm=$null;$OwnerPassword=$null;$Temporary=$null;$Login=$null;$NewLogin=$null;$Token=$null;$OwnerToken=$null;$NewToken=$null
}
