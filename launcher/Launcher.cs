using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Text;
using System.Windows.Forms;

[assembly: AssemblyTitle("Transcript Trimmer")]
[assembly: AssemblyDescription("Silero VAD & OpenRouter Audio Transcript Trimmer")]
[assembly: AssemblyProduct("Transcript Trimmer")]
[assembly: AssemblyVersion("1.0.0.0")]
[assembly: AssemblyFileVersion("1.0.0.0")]

internal static class Program
{
    [STAThread]
    private static int Main(string[] args)
    {
        try
        {
            string rootDir = AppDomain.CurrentDomain.BaseDirectory.TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar);
            string electronExe = Path.Combine(rootDir, "node_modules", "electron", "dist", "electron.exe");
            string mainBundle = Path.Combine(rootDir, "dist-electron", "main.js");
            string rendererIndex = Path.Combine(rootDir, "dist", "index.html");

            if (!File.Exists(electronExe))
            {
                MessageBox.Show(
                    "Electron runtime was not found at:\n" + electronExe + "\n\nPlease run 'npm install' in the project folder first.",
                    "Transcript Trimmer",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error
                );
                return 1;
            }

            if (!File.Exists(mainBundle) || !File.Exists(rendererIndex))
            {
                var buildInfo = new ProcessStartInfo
                {
                    FileName = "cmd.exe",
                    Arguments = "/c npm run build",
                    WorkingDirectory = rootDir,
                    UseShellExecute = false,
                    CreateNoWindow = true,
                    RedirectStandardError = true
                };

                using (var buildProc = Process.Start(buildInfo))
                {
                    string err = buildProc.StandardError.ReadToEnd();
                    buildProc.WaitForExit();
                    if (buildProc.ExitCode != 0)
                    {
                        MessageBox.Show(
                            "Failed to build Transcript Trimmer before launching:\n\n" + err,
                            "Transcript Trimmer",
                            MessageBoxButtons.OK,
                            MessageBoxIcon.Error
                        );
                        return buildProc.ExitCode;
                    }
                }
            }

            var argBuilder = new StringBuilder(".");
            foreach (string arg in args)
            {
                if (!string.IsNullOrWhiteSpace(arg))
                {
                    argBuilder.Append(" \"");
                    argBuilder.Append(arg.Replace("\"", "\\\""));
                    argBuilder.Append("\"");
                }
            }

            var startInfo = new ProcessStartInfo
            {
                FileName = electronExe,
                Arguments = argBuilder.ToString(),
                WorkingDirectory = rootDir,
                UseShellExecute = false,
                CreateNoWindow = true
            };

            Process.Start(startInfo);
            return 0;
        }
        catch (Exception ex)
        {
            MessageBox.Show(
                "Could not launch Transcript Trimmer:\n\n" + ex.Message,
                "Transcript Trimmer",
                MessageBoxButtons.OK,
                MessageBoxIcon.Error
            );
            return 1;
        }
    }
}
