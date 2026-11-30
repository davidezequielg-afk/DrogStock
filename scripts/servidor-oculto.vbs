' Inicia el servidor en segundo plano, sin ventana. Se ejecuta solo al prender Windows.
Set sh = CreateObject("WScript.Shell")
' El script está en scripts\: la carpeta del programa es la de arriba.
carpeta = CreateObject("Scripting.FileSystemObject").GetParentFolderName(CreateObject("Scripting.FileSystemObject").GetParentFolderName(WScript.ScriptFullName))
sh.CurrentDirectory = carpeta
' Por si Node.js se instalo hace poco y el PATH del sistema todavia no lo incluye.
sh.Environment("PROCESS")("PATH") = sh.Environment("PROCESS")("PATH") & ";" & sh.ExpandEnvironmentStrings("%ProgramFiles%") & "\nodejs"
sh.Run "cmd /c node src\server.js >> servidor.log 2>&1", 0, False
