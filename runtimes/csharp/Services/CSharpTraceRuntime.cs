
namespace CodeverseCSharpRuntime.Services;

public static class CSharpTraceRuntime
{
    public const int MaxGeneratedSourceLength = 500000;

    public static string CreateTraceProgram(
        string instrumentedSource
    )
    {
        if (string.IsNullOrWhiteSpace(instrumentedSource))
        {
            throw new InvalidOperationException(
                "Instrumented source cannot be empty."
            );
        }

        var program =
            instrumentedSource +
            "\n\n" +
            RuntimeSource;

        if (program.Length > MaxGeneratedSourceLength)
        {
            throw new InvalidOperationException(
                "Generated tracing program is too large."
            );
        }

        return program;
    }

    private const string RuntimeSource = """
internal static class __cvtrace
{
    private const int MaxSteps = 500;
    private const int MaxVariables = 50;
    private const int MaxValueLength = 200;
    private const int MaxOutputLength = 10000;

    private static int _stepNumber = 0;

    public static void Record(
        int lineNumber,
        string[] names,
        object?[] values
    )
    {
        if (_stepNumber >= MaxSteps)
        {
            throw new System.InvalidOperationException(
                "Maximum execution steps exceeded."
            );
        }

        if (
            names.Length != values.Length ||
            names.Length > MaxVariables
        )
        {
            throw new System.InvalidOperationException(
                "Invalid trace variable data."
            );
        }

        _stepNumber++;

        var json =
            new System.Text.StringBuilder();

        json.Append("{\"stepNumber\":");
        json.Append(_stepNumber);

        json.Append(",\"lineNumber\":");
        json.Append(lineNumber);

        json.Append(",\"variables\":{");

        for (int i = 0; i < names.Length; i++)
        {
            if (i > 0)
            {
                json.Append(",");
            }

            AppendJsonString(json, names[i]);
            json.Append(":");

            var value = FormatValue(values[i]);

            AppendJsonString(json, value);
        }

        json.Append("}}");

        System.Console.Out.Flush();

        System.Console.Error.WriteLine(
            "__CODEVERSE_CSHARP_TRACE__:" +
            json.ToString()
        );

        System.Console.Error.Flush();
    }

    private static string FormatValue(object? value)
    {
        string result;

        if (value is null)
        {
            result = "null";
        }
        else if (value is bool boolean)
        {
            result = boolean ? "true" : "false";
        }
        else if (value is string text)
        {
            result = text;
        }
        else if (value is char character)
        {
            result = character.ToString();
        }
        else if (
            value is byte ||
            value is sbyte ||
            value is short ||
            value is ushort ||
            value is int ||
            value is uint ||
            value is long ||
            value is ulong ||
            value is float ||
            value is double ||
            value is decimal
        )
        {
            result = System.Convert.ToString(
                value,
                System.Globalization.CultureInfo
                    .InvariantCulture
            ) ?? "";
        }
        else
        {
            result = "[Unsupported value]";
        }

        if (result.Length > MaxValueLength)
        {
            result =
                result.Substring(
                    0,
                    MaxValueLength - 3
                ) + "...";
        }

        return result;
    }

    private static void AppendJsonString(
        System.Text.StringBuilder builder,
        string value
    )
    {
        builder.Append('"');

        foreach (char character in value)
        {
            switch (character)
            {
                case '"':
                    builder.Append("\\\"");
                    break;

                case '\\':
                    builder.Append("\\\\");
                    break;

                case '\n':
                    builder.Append("\\n");
                    break;

                case '\r':
                    builder.Append("\\r");
                    break;

                case '\t':
                    builder.Append("\\t");
                    break;

                case '\b':
                    builder.Append("\\b");
                    break;

                case '\f':
                    builder.Append("\\f");
                    break;

                default:
                    if (
                        character < 32 ||
                        char.IsSurrogate(character)
                    )
                    {
                        builder.Append("\\u");

                        builder.Append(
                            ((int)character).ToString("x4")
                        );
                    }
                    else
                    {
                        builder.Append(character);
                    }

                    break;
            }
        }

        builder.Append('"');
    }
}
""";
}
