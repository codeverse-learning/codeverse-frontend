
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;

namespace CodeverseCSharpRuntime.Services;

public sealed class CSharpCompilationResult
{
    public bool Success { get; init; }

    public byte[]? AssemblyBytes { get; init; }

    public string[] Diagnostics { get; init; }
        = Array.Empty<string>();

    public string? Error { get; init; }
}

public sealed class CSharpCompiler
{
    private const int MaxSourceLength = 500000;
    private const int MaxDiagnostics = 20;

    public CSharpCompilationResult Compile(
        string source,
        IEnumerable<MetadataReference> references
    )
    {
        if (string.IsNullOrWhiteSpace(source))
        {
            return new CSharpCompilationResult
            {
                Success = false,
                Error = "Generated tracing program is too large."
            };
        }

        if (source.Length > MaxSourceLength)
        {
            return new CSharpCompilationResult
            {
                Success = false,
                Error = "Source code cannot exceed 10,000 characters."
            };
        }

        try
        {
            var parseOptions = new CSharpParseOptions(
                languageVersion: LanguageVersion.CSharp13
            );

            var syntaxTree = CSharpSyntaxTree.ParseText(
                source,
                parseOptions,
                path: "Program.cs"
            );

            var compilationOptions =
                new CSharpCompilationOptions(
                    OutputKind.ConsoleApplication,
                    optimizationLevel: OptimizationLevel.Debug,
                    allowUnsafe: false,
                    checkOverflow: true,
                    deterministic: true,
                    concurrentBuild: false
                );

            var compilation = CSharpCompilation.Create(
                assemblyName:
                    $"CodeverseProgram_{Guid.NewGuid():N}",
                syntaxTrees: new[] { syntaxTree },
                references: references,
                options: compilationOptions
            );

            using var assemblyStream = new MemoryStream();

            var emitResult = compilation.Emit(
                assemblyStream
            );

            var diagnostics = emitResult.Diagnostics
                .Where(d =>
                    d.Severity == DiagnosticSeverity.Error ||
                    d.Severity == DiagnosticSeverity.Warning
                )
                .Take(MaxDiagnostics)
                .Select(FormatDiagnostic)
                .ToArray();

            if (!emitResult.Success)
            {
                return new CSharpCompilationResult
                {
                    Success = false,
                    Diagnostics = diagnostics,
                    Error = diagnostics.Length > 0
                        ? string.Join("\n", diagnostics)
                        : "C# compilation failed."
                };
            }

            return new CSharpCompilationResult
            {
                Success = true,
                AssemblyBytes = assemblyStream.ToArray(),
                Diagnostics = diagnostics,
                Error = null
            };
        }
        catch (Exception error)
        {
            return new CSharpCompilationResult
            {
                Success = false,
                Error = $"{error.GetType().Name}: {error.Message}\n{error.StackTrace}"
            };
        }
    }

    private static string FormatDiagnostic(
        Diagnostic diagnostic
    )
    {
        var message = diagnostic.GetMessage();

        if (!diagnostic.Location.IsInSource)
        {
            return $"{diagnostic.Id}: {message}";
        }

        var position = diagnostic.Location
            .GetLineSpan()
            .StartLinePosition;

        return
            $"Line {position.Line + 1}, " +
            $"Column {position.Character + 1}: " +
            $"{diagnostic.Id}: {message}";
    }
}

