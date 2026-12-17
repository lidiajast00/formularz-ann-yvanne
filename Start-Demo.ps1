param([switch]$UseAzureSql, [switch]$Gmail)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
if (-not (Get-Command dotnet -ErrorAction SilentlyContinue)) { throw 'Zainstaluj .NET 10 SDK: https://dotnet.microsoft.com/download/dotnet/10.0' }
if (-not (dotnet --list-sdks | Select-String '^10\.0\.')) { throw 'Zainstaluj .NET 10 SDK (nie sam Runtime).' }
# Haslo demonstracyjne z appsettings.Development.json (plik poza repozytorium). Bez niego skrypt pyta o haslo.
$plain = $null
$settings = Join-Path $PSScriptRoot 'appsettings.Development.json'
if (Test-Path $settings) { $plain = (Get-Content $settings -Raw -Encoding UTF8 | ConvertFrom-Json).Portal.DemoPassword }
if (-not $plain) {
    $secret = Read-Host 'Ustaw tymczasowe haslo do panelu (minimum 5 znakow)' -AsSecureString
    $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secret)
    try { $plain = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr) } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr) }
}
if ($plain.Length -lt 5) { throw 'Haslo musi miec minimum 5 znakow.' }
$previousEnv = $env:ASPNETCORE_ENVIRONMENT
$previousDotnet = $env:DOTNET_ENVIRONMENT
$previousPassword = $env:Portal__DemoPassword
$oldMail = @{}
foreach ($key in 'Host','Port','From','User','Password','Allowed') {
    $oldMail[$key] = [Environment]::GetEnvironmentVariable("Mail__$key","Process")
}
$previousSql = $env:ConnectionStrings__AzureSql
try {
    $env:ASPNETCORE_ENVIRONMENT = 'Development'
    $env:DOTNET_ENVIRONMENT = 'Development'
    $env:Portal__DemoPassword = $plain
    if ($UseAzureSql) {
        if (-not $env:ConnectionStrings__AzureSql) { throw 'Najpierw ustaw zmienna ConnectionStrings__AzureSql (patrz README).' }
    } else { $env:ConnectionStrings__AzureSql = ' ' }
    if ($Gmail) {
        $env:Mail__Host = 'smtp.gmail.com'
        $env:Mail__Port = '587'
        $env:Mail__From = (Read-Host 'Adres nadawcy Gmail').Trim()
        $env:Mail__User = $env:Mail__From
        $env:Mail__Allowed = (Read-Host 'Dozwolony testowy adres osoby B (kilka oddziel srednikiem)').Trim()
        $appSecret = Read-Host 'Haslo aplikacji Google (16 znakow, nie zwykle haslo Gmail)' -AsSecureString
        $env:Mail__Password = ([System.Net.NetworkCredential]::new('', $appSecret)).Password.Replace(' ','')
        if ($env:Mail__Password.Length -ne 16) { throw 'Nieprawidlowa dlugosc hasla aplikacji.' }
    } else { $env:Mail__Password = ' ' }
    Write-Host 'Formularz: http://127.0.0.1:5080/'
    Write-Host 'Panel:     http://127.0.0.1:5080/staff.html'
    Write-Host 'Dane wylacznie fikcyjne. Ctrl+C zatrzymuje aplikacje.'
    dotnet run --project dev01.csproj --no-launch-profile
    if ($LASTEXITCODE -ne 0) { throw "dotnet run zakonczyl sie kodem $LASTEXITCODE" }
} finally {
    $env:ASPNETCORE_ENVIRONMENT = $previousEnv
    $env:DOTNET_ENVIRONMENT = $previousDotnet
    $env:Portal__DemoPassword = $previousPassword
    $env:ConnectionStrings__AzureSql = $previousSql
    foreach ($key in $oldMail.Keys) {
        [Environment]::SetEnvironmentVariable("Mail__$key",$oldMail[$key],"Process")
    }
    $plain = $null
}
