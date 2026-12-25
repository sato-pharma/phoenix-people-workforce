Add-Type -Name K -Namespace T -MemberDefinition '[DllImport("kernel32.dll")] public static extern void Sleep(uint ms);'
Add-Type -AssemblyName System.Windows.Forms
$f=New-Object Windows.Forms.Form; $f.Text='freeze test'; $f.StartPosition='Manual'; $f.Left=-3000; $f.Top=-3000; $f.ShowInTaskbar=$false
$t=New-Object Windows.Forms.Timer; $t.Interval=9000; $t.Add_Tick({ $t.Stop(); [T.K]::Sleep(12000); $script:d=$true; $e.Start() }); $e=New-Object Windows.Forms.Timer; $e.Interval=12000; $e.Add_Tick({ $f.Close() }); $t.Start(); [void]$f.ShowDialog()
