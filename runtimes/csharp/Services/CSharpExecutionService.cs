
using System.Reflection;
using System.Text;
using System.Text.Json;
using System.Globalization;

namespace CodeverseCSharpRuntime.Services;

public sealed class CSharpTraceStep
{
    public int StepNumber { get; init; }

    public int LineNumber { get; init; }

    public string Event { get; init; } = "line";

    public Dictionary<string, string> Variables
        { get; init; } = new();

    public string Output { get; init; } = "";

    public string Explanation { get; init; } = "";
}

public sealed class CSharpExecutionResult
{
    public string Language { get; init; } = "csharp";

    public bool Success { get; init; }

    public List<CSharpTraceStep> Steps
        { get; init; } = new();

    public string Output { get; init; } = "";

    public string? Error { get; init; }
}

public sealed class CSharpExecutionService
{
    private const int MaxOutputLength = 10000;
    private const int MaxSteps = 500;
    private const int MaxErrorLength = 2000;
    private const int MaxTraceLineLength = 100000;

    private const string TracePrefix =
        "__CODEVERSE_CSHARP_TRACE__:";

    private static readonly object ExecutionLock = new();

    private readonly CSharpCompiler _compiler;

    private readonly ReferenceAssemblyProvider _references;

    private readonly CSharpInstrumenter _instrumenter;

    public CSharpExecutionService(
        CSharpCompiler compiler,
        ReferenceAssemblyProvider references
    )
    {
        _compiler = compiler;
        _references = references;
        _instrumenter = new CSharpInstrumenter();
    }

    public CSharpExecutionResult Execute(string source)
    {
        lock (ExecutionLock)
        {
            return ExecuteInternal(source);
        }
    }

    private CSharpExecutionResult ExecuteInternal(
        string source
    )
    {
        var steps = new List<CSharpTraceStep>();

        using var outputWriter =
            new BoundedOutputWriter();

        var originalOut = Console.Out;
        var originalError = Console.Error;

        try
        {
            if (string.IsNullOrWhiteSpace(source))
            {
                return Failure(
                    "Source code cannot be empty.",
                    steps,
                    ""
                );
            }

            if (source.Length > 10000)
            {
                return Failure(
                    "Source code cannot exceed 10,000 characters.",
                    steps,
                    ""
                );
            }

            CSharpSemanticGuard.Validate(
                source,
                _references.GetReferences()
            );

            var instrumented =
                _instrumenter.Instrument(source);

            if (
                !instrumented.Success ||
                instrumented.Source is null
            )
            {
                return Failure(
                    instrumented.Error ??
                    "Source instrumentation failed.",
                    steps,
                    ""
                );
            }

            var program =
                CSharpTraceRuntime.CreateTraceProgram(
                    instrumented.Source
                );

            var compilation = _compiler.Compile(
                program,
                _references.GetReferences()
            );

            if (
                !compilation.Success ||
                compilation.AssemblyBytes is null
            )
            {
                return Failure(
                    compilation.Error ??
                    "Compilation failed.",
                    steps,
                    ""
                );
            }

            using var traceWriter =
                new TraceOutputWriter(
                    steps,
                    outputWriter
                );

            Console.SetOut(outputWriter);
            Console.SetError(traceWriter);

            var assembly = Assembly.Load(
                compilation.AssemblyBytes
            );

            var entryPoint = assembly.EntryPoint;

            if (entryPoint is null)
            {
                throw new InvalidOperationException(
                    "A valid Main method is required."
                );
            }

            var parameters =
                entryPoint.GetParameters();

            object?[]? arguments;

            if (parameters.Length == 0)
            {
                arguments = null;
            }
            else if (
                parameters.Length == 1 &&
                parameters[0].ParameterType ==
                    typeof(string[])
            )
            {
                arguments = new object?[]
                {
                    Array.Empty<string>()
                };
            }
            else
            {
                throw new InvalidOperationException(
                    "Unsupported Main method signature."
                );
            }

            var returnValue = entryPoint.Invoke(
                null,
                arguments
            );

            if (returnValue is Task)
            {
                throw new InvalidOperationException(
                    "Asynchronous entry points are not supported."
                );
            }

            if (returnValue is int exitCode &&
                exitCode != 0)
            {
                return Failure(
                    $"Program exited with code {exitCode}.",
                    steps,
                    outputWriter.GetOutput()
                );
            }

            return new CSharpExecutionResult
            {
                Success = true,
                Steps = steps,
                Output = outputWriter.GetOutput(),
                Error = null
            };
        }
        catch (TargetInvocationException error)
        {
            return Failure(
                error.InnerException?.Message ??
                error.Message,
                steps,
                outputWriter.GetOutput()
            );
        }
        catch (Exception error)
        {
            return Failure(
                error.Message,
                steps,
                outputWriter.GetOutput()
            );
        }
        finally
        {
            Console.SetOut(originalOut);
            Console.SetError(originalError);
        }
    }

    private static CSharpExecutionResult Failure(
        string error,
        List<CSharpTraceStep> steps,
        string output
    )
    {
        return new CSharpExecutionResult
        {
            Success = false,
            Steps = steps,
            Output = output,
            Error = error.Length > MaxErrorLength
                ? error[..MaxErrorLength]
                : error
        };
    }

    private sealed class BoundedOutputWriter
        : TextWriter
    {
        private readonly StringBuilder _buffer = new();

        public override Encoding Encoding =>
            Encoding.UTF8;

        public override IFormatProvider FormatProvider =>
            CultureInfo.InvariantCulture;

        public override void Write(char value)
        {
            EnsureCapacity(1);

            _buffer.Append(value);
        }

        public override void Write(string? value)
        {
            if (value is null)
                return;

            EnsureCapacity(value.Length);

            _buffer.Append(value);
        }

        public override void Write(
            char[] buffer,
            int index,
            int count
        )
        {
            EnsureCapacity(count);

            _buffer.Append(
                buffer,
                index,
                count
            );
        }

        public override void Write(
            ReadOnlySpan<char> buffer
        )
        {
            EnsureCapacity(buffer.Length);

            _buffer.Append(buffer);
        }

        private void EnsureCapacity(int length)
        {
            if (
                length >
                MaxOutputLength - _buffer.Length
            )
            {
                throw new InvalidOperationException(
                    "Maximum output limit exceeded."
                );
            }
        }

        public string GetOutput()
        {
            return _buffer.ToString();
        }
    }

    private sealed class TraceOutputWriter
        : TextWriter
    {
        private readonly List<CSharpTraceStep> _steps;

        private readonly BoundedOutputWriter _output;

        private readonly StringBuilder _line = new();

        public TraceOutputWriter(
            List<CSharpTraceStep> steps,
            BoundedOutputWriter output
        )
        {
            _steps = steps;
            _output = output;
        }

        public override Encoding Encoding =>
            Encoding.UTF8;

        public override void Write(char value)
        {
            if (value == '\n')
            {
                ProcessLine(
                    _line.ToString().TrimEnd('\r')
                );

                _line.Clear();

                return;
            }

            if (_line.Length >= MaxTraceLineLength)
            {
                throw new InvalidOperationException(
                    "Maximum trace data limit exceeded."
                );
            }

            _line.Append(value);
        }

        public override void Write(string? value)
        {
            if (value is null)
                return;

            foreach (char character in value)
            {
                Write(character);
            }
        }

        public override void WriteLine(string? value)
        {
            Write(value);
            Write('\n');
        }

        private void ProcessLine(string line)
        {
            if (!line.StartsWith(
                TracePrefix,
                StringComparison.Ordinal
            ))
            {
                return;
            }

            if (_steps.Count >= MaxSteps)
            {
                throw new InvalidOperationException(
                    "Maximum execution steps exceeded."
                );
            }

            var payload =
                line[TracePrefix.Length..];

            using var document =
                JsonDocument.Parse(payload);

            var root = document.RootElement;

            var stepNumber = root
                .GetProperty("stepNumber")
                .GetInt32();

            var lineNumber = root
                .GetProperty("lineNumber")
                .GetInt32();

            if (
                stepNumber != _steps.Count + 1 ||
                lineNumber < 1
            )
            {
                throw new InvalidOperationException(
                    "Invalid trace sequence."
                );
            }

            var variables =
                new Dictionary<string, string>(
                    StringComparer.Ordinal
                );

            foreach (
                var variable in root
                    .GetProperty("variables")
                    .EnumerateObject()
            )
            {
                if (variables.Count >= 50)
                {
                    throw new InvalidOperationException(
                        "Maximum variable count exceeded."
                    );
                }

                var value =
                    variable.Value.GetString() ?? "";

                if (value.Length > 200)
                {
                    throw new InvalidOperationException(
                        "Invalid trace variable value."
                    );
                }

                variables.Add(
                    variable.Name,
                    value
                );
            }

            _steps.Add(new CSharpTraceStep
            {
                StepNumber = stepNumber,
                LineNumber = lineNumber,
                Event = "line",
                Variables = variables,
                Output = _output.GetOutput(),
                Explanation =
                    $"Execution snapshot at line {lineNumber}."
            });
        }
    }
}
