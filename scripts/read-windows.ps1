# Read only allowlisted metadata. No command lines, usernames, SIDs or IPs.
param([long]$SecurityCursor = 0, [long]$SystemCursor = 0)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)

function Read-LogonEvents {
    param([string]$Channel, [string]$Provider, [int]$First, [int]$Second, [long]$Cursor)
    try {
        $last = Get-WinEvent -LogName $Channel -MaxEvents 1
        if ($last.RecordId -lt $Cursor) { $Cursor = 0 }
        $query = "*[System[Provider[@Name='$Provider'] and (EventID=$First or EventID=$Second) and EventRecordID > $Cursor]]"
        $options = @{LogName=$Channel; FilterXPath=$query; MaxEvents=10}
        if ($Cursor -gt 0) { $options.Oldest = $true; $options.MaxEvents = 50 }
        $events = @(Get-WinEvent @options | Sort-Object RecordId | ForEach-Object {
            $kind = $null
            if ($Channel -eq 'Security') {
                $xml = [xml]$_.ToXml()
                $field = $xml.Event.EventData.Data | Where-Object Name -eq 'LogonType' | Select-Object -First 1
                if ($field) { $kind = [int]$field.InnerText }
            }
            [ordered]@{
                eventId = $_.Id
                recordId = [string]$_.RecordId
                timestamp = $_.TimeCreated.ToUniversalTime().ToString('o')
                logonType = $kind
            }
        })
        return @{state='ok'; events=$events}
    } catch {
        if ($_.FullyQualifiedErrorId -like 'NoMatchingEventsFound*') {
            return @{state='ok'; events=@()}
        }
        if ($_.FullyQualifiedErrorId -like 'LogInfoUnavailable*' -or $_.Exception -is [UnauthorizedAccessException]) {
            return @{state='unavailable'; events=@()}
        }
        return @{state='error'; events=@()}
    }
}

@{
    Security = Read-LogonEvents 'Security' 'Microsoft-Windows-Security-Auditing' 4624 4625 $SecurityCursor
    System = Read-LogonEvents 'System' 'Microsoft-Windows-Winlogon' 7001 7002 $SystemCursor
} | ConvertTo-Json -Depth 5 -Compress
