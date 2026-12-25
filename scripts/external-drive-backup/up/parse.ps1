foreach($f in 'eject2','wear-helper','wear-step'){ $e=$null; [void][Management.Automation.Language.Parser]::ParseFile("$PSScriptRoot/$f.ps1",[ref]$null,[ref]$e); "$f errors $($e.Count)" }
