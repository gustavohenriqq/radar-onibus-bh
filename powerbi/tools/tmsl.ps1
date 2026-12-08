# Executa um comando TMSL (JSON) no modelo aberto no Desktop. "DB" no arquivo vira o nome do banco.
# Ex.: alterar particao, refresh "calculate", createOrReplace de medida (tools/aplicar_html.py).
# Uso: powershell -File powerbi\tools\tmsl.ps1 -Arquivo comando.json
param([string]$Arquivo)
$pbi = (Get-AppxPackage -Name "*PowerBIDesktop*").InstallLocation
try { Add-Type -Path "$pbi\bin\Microsoft.PowerBI.AdomdClient.dll" -ErrorAction Stop } catch {}  # avisa tipos que nao usa
# a pasta mais nova pode ser de um Desktop ja fechado: tenta da mais nova para a mais velha ate uma responder
$con = $null
$pastas = Get-ChildItem "$env:USERPROFILE\Microsoft\Power BI Desktop Store App\AnalysisServicesWorkspaces" -Directory | Sort-Object LastWriteTime -Descending
foreach ($ws in $pastas) {
    $arq = Join-Path $ws.FullName "Data\msmdsrv.port.txt"
    if (-not (Test-Path $arq)) { continue }
    $Porta = [int]((Get-Content $arq -Encoding Unicode) -join '')
    try { $c = New-Object Microsoft.AnalysisServices.AdomdClient.AdomdConnection("Data Source=localhost:$Porta"); $c.Open(); $con = $c; break } catch {}
}
if (-not $con) { throw "Nenhum Power BI Desktop aberto respondeu." }
$cmd = $con.CreateCommand(); $cmd.CommandText = "SELECT [CATALOG_NAME] FROM `$SYSTEM.DBSCHEMA_CATALOGS"
$r = $cmd.ExecuteReader(); $r.Read() | Out-Null; $db = $r.GetString(0); $r.Close()
$t = (Get-Content $Arquivo -Raw -Encoding UTF8) -replace '"DB"', """$db"""
$cmd = $con.CreateCommand(); $cmd.CommandText = $t; $cmd.CommandTimeout = 1800
$t0 = Get-Date; [void]$cmd.ExecuteNonQuery()
"TMSL ok em {0:n0} s" -f ((Get-Date) - $t0).TotalSeconds
$con.Close()
