foreach($p in 37788,38696,36820){ "$p running: " + [bool](Get-Process -Id $p -EA SilentlyContinue) }
"Google Drive open: " + [bool](Get-Process GoogleDriveFS -EA SilentlyContinue)
