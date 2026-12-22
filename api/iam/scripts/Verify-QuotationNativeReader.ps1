# Windows PowerShell 5.1+. Only verifies the existing Quotation Auth account.
# Optional read-only Cloudflare project inspection; never writes production configuration.
[CmdletBinding()]
param([switch]$CheckCloudflareSlot)
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
$VerbosePreference='SilentlyContinue'
$DebugPreference='SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12
$Email='nmfaizal10@gmail.com'
$Base='https://gpcdgnrqpmydieujuety.supabase.co'
$Site='https://www.hasanione.com'
$Path=$Site+'/quotation/api/private'
function Read-Secret([string]$Prompt) {
    $s=Read-Host $Prompt -AsSecureString
    $p=[Runtime.InteropServices.Marshal]::SecureStringToBSTR($s)
    try {[Runtime.InteropServices.Marshal]::PtrToStringBSTR($p)}
    finally {[Runtime.InteropServices.Marshal]::ZeroFreeBSTR($p);$s.Dispose()}
}
function Call-Json([string]$Uri,[string]$Method='GET',[hashtable]$Headers=@{},$Data) {
    $params=@{Uri=$Uri;Method=$Method;Headers=$Headers;UseBasicParsing=$true;MaximumRedirection=0;TimeoutSec=30;ErrorAction='Stop'}
    if($null -ne $Data){$params.ContentType='application/json';$params.Body=ConvertTo-Json -InputObject $Data -Depth 4 -Compress}
    Invoke-RestMethod @params
}
function Verify($Condition){if(-not $Condition){throw 'Verification failed.'}}
function Http-Status($Record){try{if($Record.Exception.Response){return [int]$Record.Exception.Response.StatusCode}}catch{};return 0}
$Password=$null;$Token=$null;$CloudflareToken=$null;$Login=$null;$AuthHeaders=$null
$Phase='public app configuration'
try {
    $Config=Call-Json "$Path/config"
    Verify ($Config.enabled -eq $true -and $Config.loginEnabled -eq $true -and $Config.supabaseUrl -ceq $Base -and $Config.publishableKey -cmatch '^sb_publishable_[A-Za-z0-9_-]{20,200}$')
    $Key=$Config.publishableKey
    $Phase='native account sign-in'
    $Password=Read-Secret "Current Quotation password for $Email"
    $Login=Call-Json "$Base/auth/v1/token?grant_type=password" 'POST' @{apikey=$Key} @{email=$Email;password=$Password}
    $Token=$Login.access_token
    Verify ($Token -and $Login.user.id -and @($Login.user.factors|Where-Object {$null -ne $_}).Count -eq 0)
    $AuthHeaders=@{apikey=$Key;Authorization="Bearer $Token"}
    $Phase='verified native identity'
    $User=Call-Json "$Base/auth/v1/user" 'GET' $AuthHeaders
    Verify ($User.id -ceq $Login.user.id -and $User.email -ieq $Email -and $User.email_confirmed_at -and $User.is_anonymous -eq $false -and $User.id -cmatch '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$')
    Write-Host "Confirmed account: $Email" -ForegroundColor Green
    Write-Host "Verified account UUID: $($User.id)"
    $Phase='live Quotation reader access'
    try {
        $Ready=Call-Json "$Path/session" 'POST' @{Origin=$Site;Authorization="Bearer $Token"}
        Verify ($Ready.authorized -eq $true)
        Write-Host 'QUOTATION NATIVE LOGIN AND READER ACCESS VERIFIED' -ForegroundColor Green
        if($Ready.armsEnabled -ne $true){Write-Host 'ARMS live lookup is not enabled; no ARMS request was made.'}
        return
    } catch {
        if((Http-Status $_) -ne 401){throw}
    }
    Write-Host 'Native account exists and is confirmed, but the app does not currently authorize it.' -ForegroundColor Yellow
    if(-not $CheckCloudflareSlot){
        Write-Host 'No change made. Run again with -CheckCloudflareSlot to inspect the existing optional production reader binding.'
        return
    }
    $Phase='read-only Cloudflare slot inspection'
    $Account=(Read-Host 'Cloudflare account ID for production Pages project hbquo').Trim()
    Verify ($Account -cmatch '^[0-9a-fA-F]{32}$')
    $CloudflareToken=Read-Secret 'Cloudflare API token with Pages Read permission (not a Supabase key)'
    Verify ($CloudflareToken)
    $ProjectResponse=Call-Json "https://api.cloudflare.com/client/v4/accounts/$Account/pages/projects/hbquo" 'GET' @{Authorization="Bearer $CloudflareToken"}
    Verify ($ProjectResponse.success -eq $true -and $ProjectResponse.result.name -ceq 'hbquo' -and $ProjectResponse.result.subdomain -ceq 'hbquo.pages.dev')
    $EnvVars=$ProjectResponse.result.deployment_configs.production.env_vars
    Verify ($null -ne $EnvVars -and @($EnvVars.PSObject.Properties.Name) -ccontains 'HBQUO_READER_ID')
    $Existing=@($EnvVars.PSObject.Properties.Name) -ccontains 'HBQUO_SECOND_READER_ID'
    if($Existing){
        Write-Host 'BLOCKED: HBQUO_SECOND_READER_ID already exists in production. Do not overwrite or remove it. Review with the Pages owner.' -ForegroundColor Yellow
        return
    }
    Write-Host 'Optional second reader binding is absent in the inspected production configuration.' -ForegroundColor Green
    Write-Host 'Recheck that the slot is still vacant before the authorized Pages owner executes this command in the Quotation repository:'
    Write-Host 'npx wrangler pages secret put HBQUO_SECOND_READER_ID --project-name hbquo'
    Write-Host "At the Wrangler value prompt, paste this verified UUID: $($User.id)"
    Write-Host 'Do NOT modify HBQUO_READER_ID. Deploy the reviewed current Quotation production build after adding the binding, then rerun this helper.'
} catch {
    $Status=Http-Status $_
    Write-Host "NOT VERIFIED at $Phase (HTTP $Status if available). No configuration changes were made." -ForegroundColor Yellow
    if($Phase -eq 'native account sign-in'){Write-Host 'Complete email confirmation or use the existing account password before retrying. This helper does not register or reset accounts.'}
} finally {
    if($Token -and $Key){try{$null=Call-Json "$Base/auth/v1/logout?scope=local" 'POST' @{apikey=$Key;Authorization="Bearer $Token"}}catch{}}
    $Password=$null;$Token=$null;$CloudflareToken=$null;$Login=$null;$AuthHeaders=$null;$ProjectResponse=$null;$EnvVars=$null
}
