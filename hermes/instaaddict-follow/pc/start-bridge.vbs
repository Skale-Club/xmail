' Starts the InstaAddict MCP bridge (and its reverse SSH tunnel) hidden at logon.
' Waits for the NAS drive Z: because Python and InstaAddict live there.
Dim fso, sh, py, script, i
Set fso = CreateObject("Scripting.FileSystemObject")
Set sh = CreateObject("WScript.Shell")
py = "Z:\Apps\InstaAddict\runtime\python.exe"
script = "Z:\Apps\InstaAddict\hermes-skill\mcp\ia_mcp.py"
For i = 1 To 120
  If fso.FileExists(py) And fso.FileExists(script) Then Exit For
  WScript.Sleep 5000
Next
sh.CurrentDirectory = "Z:\Apps\InstaAddict\hermes-skill\mcp"
sh.Run """" & py & """ """ & script & """", 0, False