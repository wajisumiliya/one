# Windows PowerShell 5.1+. Read-only native login and role verification.
# No account creation, settings changes, direct database writes, or password files.
[CmdletBinding()]
param([ValidateSet('School','PO','Payroll','Fleet','Uniform','Quotation')][string[]]$Applications=@('School','PO','Payroll','Fleet','Uniform','Quotation'))
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
$VerbosePreference='SilentlyContinue'
$DebugPreference='SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12
$Email='nmfaizal10@gmail.com'
function Read-Secret([string]$Prompt){
    $s=Read-Host $Prompt -AsSecureString
    $p=[Runtime.InteropServices.Marshal]::SecureStringToBSTR($s)
    try{[Runtime.InteropServices.Marshal]::PtrToStringBSTR($p)}
    finally{[Runtime.InteropServices.Marshal]::ZeroFreeBSTR($p);$s.Dispose()}
}
function Api([string]$Uri,[string]$Method='POST',$Data,[hashtable]$Headers=@{},$Session){
    $params=@{Uri=$Uri;Method=$Method;Headers=$Headers;UseBasicParsing=$true;MaximumRedirection=0;TimeoutSec=45;ErrorAction='Stop'}
    if($null -ne $Data){$params.ContentType='application/json';$params.Body=ConvertTo-Json -InputObject $Data -Depth 6 -Compress}
    if($null -ne $Session){$params.WebSession=$Session}
    Invoke-RestMethod @params
}
function Check($Condition){if(-not $Condition){throw 'Native identity or authorization not verified.'}}
function Get-Status($Record){try{if($Record.Exception.Response){return [int]$Record.Exception.Response.StatusCode}}catch{};return 0}
function Public-Key($Label){
    $v=Read-Host "$Label PUBLIC sb_publishable_ key (not service role; blank skips)"
    if($v -cnotmatch '^sb_publishable_[A-Za-z0-9_-]{20,200}$'){throw 'Publishable key unavailable or invalid.'}
    $v
}
function Guid-Valid($Value){
    $Parsed=[Guid]::Empty
    [Guid]::TryParse([string]$Value,[ref]$Parsed) -and $Parsed -ne [Guid]::Empty
}
Write-Host "Native sign-in test: $Email"
Write-Host 'Use this AFTER account creation and any required deployments. Do not enable PowerShell transcription.'
Write-Host 'Some native admin profile checks retrieve the app sign-in snapshot transiently; no records are displayed or saved.'
$Password=Read-Secret 'Enter the common login password once'
$Results=@()
try{
    foreach($App in ($Applications|Select-Object -Unique)){
        $Phase='configuration';$LoginStatus='Not verified';$Access='Not verified';$Token=$null;$Key=$null;$Base=$null;$Session=$null;$Login=$null;$Data=$null;$Profile=$null;$AuthHeaders=$null
        Write-Host "`nTesting $App..."
        try{
            switch($App){
                'School'{
                    $Base='https://hasani-school-purchase.pages.dev'
                    $Session=New-Object Microsoft.PowerShell.Commands.WebRequestSession
                    $Phase='native password login'
                    $Login=Api "$Base/api/auth/login" 'POST' @{email=$Email;password=$Password} @{Origin=$Base} $Session
                    Check ((Guid-Valid $Login.user.id) -and $Login.user.email -ieq $Email)
                    $LoginStatus='Verified'
                    $Phase='native admin profile'
                    $Data=Api "$Base/api/bootstrap" 'GET' $null @{Origin=$Base} $Session
                    Check ($Data.profile.id -eq $Login.user.id -and $Data.profile.role -eq 'admin' -and $Data.profile.is_active -eq $true)
                    $Access='Administrator verified'
                }
                'Payroll'{
                    $Base='https://hasaniworkhub.onrender.com'
                    $Phase='native password login'
                    $Login=Api "$Base/api/auth/login" 'POST' @{username=$Email;password=$Password}
                    Check ($Login.ok -eq $true -and $Login.user.email -ieq $Email -and $Login.accessToken -and $Login.firstLogin -eq $false -and $Login.requiresOtp -eq $false -and -not $Login.requiresPasswordChange)
                    $LoginStatus='Verified'
                    $Phase='native admin profile'
                    Check ($Login.user.role -eq 'admin' -and $Login.user.isAdmin -eq $true -and $Login.user.isActive -eq $true)
                    $Access='Administrator verified'
                }
                default{
                    switch($App){
                        'PO'{$Base='https://kakpeayaqquuwlyxkcdg.supabase.co';$Key=Public-Key 'PO Tracker';$NativeEmail=$Email}
                        'Uniform'{$Base='https://bbvgmsvdbhjolkgomyib.supabase.co';$Key=Public-Key 'Uniform Tracker';$NativeEmail=$Email}
                        'Fleet'{
                            $Base='https://krmqpwwwnunqisyfurwf.supabase.co'
                            $Key=Public-Key 'Fleet Care'
                            $NativeEmail='nmfaizal10@hbfleet.internal'
                        }
                        'Quotation'{
                            $Base='https://gpcdgnrqpmydieujuety.supabase.co'
                            $NativeEmail=$Email
                            $Data=Api 'https://www.hasanione.com/quotation/api/private/config' 'GET'
                            Check ($Data.loginEnabled -eq $true -and $Data.supabaseUrl -ceq $Base -and $Data.publishableKey -cmatch '^sb_publishable_[A-Za-z0-9_-]{20,200}$')
                            $Key=$Data.publishableKey
                        }
                    }
                    $Phase='native password login'
                    $Login=Api "$Base/auth/v1/token?grant_type=password" 'POST' @{email=$NativeEmail;password=$Password} @{apikey=$Key}
                    $Token=$Login.access_token
                    Check ($Token -and (Guid-Valid $Login.user.id) -and $Login.user.email -ieq $NativeEmail -and @($Login.user.factors|Where-Object {$null -ne $_}).Count -eq 0)
                    $LoginStatus='Verified'
                    $AuthHeaders=@{apikey=$Key;Authorization="Bearer $Token"}
                    $Phase='native authorization'
                    switch($App){
                        'PO'{
                            $Data=Api 'https://hasani-po-tracker.pages.dev/api/hbpo-user-admin' 'POST' @{action='list'} @{Authorization="Bearer $Token";Origin='https://hasani-po-tracker.pages.dev'}
                            $Profile=@($Data.users|Where-Object {$_.id -eq $Login.user.id})
                            Check ($Profile.Count -eq 1 -and $Profile[0].email -ieq $Email -and $Profile[0].role -eq 'HQ_ADMIN' -and $Profile[0].active -eq $true)
                            $Access='HQ Admin verified'
                        }
                        'Uniform'{
                            $Profile=Api "$Base/rest/v1/rpc/app_profile" 'POST' @{} $AuthHeaders
                            Check ($Profile.id -eq $Login.user.id -and $Profile.username -ieq $Email -and $Profile.role -eq 'HQ_ADMIN' -and $Profile.active -eq $true -and $null -eq $Profile.branchId)
                            $Access='HQ Admin verified'
                        }
                        'Fleet'{
                            $Data=Api "$Base/rest/v1/rpc/fleet_snapshot" 'POST' @{} $AuthHeaders
                            $Profile=@($Data.users|Where-Object {$_.id -eq $Data.currentUserId})
                            Check ($Profile.Count -eq 1 -and $Profile[0].username -ieq 'nmfaizal10' -and $Profile[0].role -eq 'ADMIN' -and $Profile[0].status -eq 'Active' -and $Profile[0].mustChangePassword -eq $false)
                            $Access='ADMIN verified; email alias browser test still required'
                        }
                        'Quotation'{
                            $Data=Api 'https://www.hasanione.com/quotation/api/private/session' 'POST' $null @{Origin='https://www.hasanione.com';Authorization="Bearer $Token"}
                            Check ($Data.authorized -eq $true)
                            $Access='Reader verified (no admin role)'
                        }
                    }
                }
            }
        }catch{
            $Code=Get-Status $_
            $Access="Not verified: $Phase"
            if($Code){$Access+=" (HTTP $Code)"}
        }finally{
            if($App -eq 'School' -and $Session){try{$null=Api "$Base/api/auth/logout" 'POST' $null @{Origin=$Base} $Session}catch{}}
            if($Token -and $Key){try{$null=Api "$Base/auth/v1/logout?scope=local" 'POST' $null @{apikey=$Key;Authorization="Bearer $Token"}}catch{}}
            $Token=$null;$Login=$null;$Data=$null;$Profile=$null;$AuthHeaders=$null;$Session=$null
        }
        $Results+=[pscustomobject]@{Application=$App;Password=$LoginStatus;Access=$Access}
    }
    $Results+=[pscustomobject]@{Application='Order';Password='Pending';Access='Admin creation and branch assignment not verified'}
    $Results+=[pscustomobject]@{Application='Assets';Password='Pending';Access='Native new Super Admin creation is not authorized'}
    $Results|Format-Table -AutoSize -Wrap
}finally{$Password=$null}
