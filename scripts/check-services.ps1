# Report PASS/FAIL for each local Kandla GIS service. Read-only.
$checks = [ordered]@{
    "TiTiler /healthz"            = "http://127.0.0.1:8001/healthz"
    "API /"                       = "http://127.0.0.1:8000/"
    "API /parcels/layer (DB)"     = "http://127.0.0.1:8000/parcels/layer"
    "API /parcels/search"         = "http://127.0.0.1:8000/parcels/search?q=NZ%209"
    "API /tiles/ortho/info"       = "http://127.0.0.1:8000/tiles/ortho/info"
    "API orthophoto tile z14"     = "http://127.0.0.1:8000/tiles/ortho/14/11383/7114.webp"
    "Frontend /"                  = "http://127.0.0.1:5173/"
}
foreach ($name in $checks.Keys) {
    try {
        $r = Invoke-WebRequest $checks[$name] -UseBasicParsing -TimeoutSec 60
        "PASS  {0,-28} HTTP {1}" -f $name, $r.StatusCode
    } catch {
        $code = $_.Exception.Response.StatusCode.value__
        "FAIL  {0,-28} {1}" -f $name, $(if ($code) { "HTTP $code" } else { "not reachable" })
    }
}
try {
    $info = Invoke-RestMethod "http://127.0.0.1:8000/tiles/ortho/info" -TimeoutSec 30
    if (-not $info.source_available) { "WARN  orthophoto file not reachable (check ORTHOPHOTO_PATH / F: drive); serving cached tiles only" }
} catch {}
