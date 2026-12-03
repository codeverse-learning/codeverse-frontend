
using System.Runtime.InteropServices.JavaScript;
using System.Text.Json;

namespace CodeverseCSharpRuntime.Services;

public static partial class CSharpRuntimeBridge
{
    private static readonly ReferenceAssemblyProvider
        References = new();

    private static readonly CSharpCompiler
        Compiler = new();

    private static readonly CSharpExecutionService
        ExecutionService = new(
            Compiler,
            References
        );

    private static readonly JsonSerializerOptions
        JsonOptions = new()
        {
            PropertyNamingPolicy =
                JsonNamingPolicy.CamelCase
        };

    [JSExport]
    public static string GetRuntimeInfo()
    {
        return JsonSerializer.Serialize(
            new
            {
                language = "csharp",
                runtime = ".NET WebAssembly",
                version = Environment.Version.ToString(),
                compiler = "Roslyn",
                maxCodeLength = 10000,
                maxSteps = 500,
                maxOutputLength = 10000,
                references =
                    References.GetAvailableReferenceNames()
            },
            JsonOptions
        );
    }

    [JSExport]
    public static string Execute(string source)
    {
        try
        {
            var result =
                ExecutionService.Execute(source);

            return JsonSerializer.Serialize(
                result,
                JsonOptions
            );
        }
        catch (Exception error)
        {
            var message = error.Message;

            if (message.Length > 2000)
            {
                message = message[..2000];
            }

            return JsonSerializer.Serialize(
                new CSharpExecutionResult
                {
                    Success = false,
                    Output = "",
                    Error = message
                },
                JsonOptions
            );
        }
    }
}
