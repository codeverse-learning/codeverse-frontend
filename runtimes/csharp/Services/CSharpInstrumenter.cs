
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace CodeverseCSharpRuntime.Services;

public sealed class CSharpInstrumentationResult
{
    public bool Success { get; init; }

    public string? Source { get; init; }

    public string? Error { get; init; }
}

public sealed class CSharpInstrumenter
{
    private const int MaxSourceLength = 10000;

    private static readonly HashSet<string>
        SupportedTypes = new(StringComparer.Ordinal)
        {
            "int", "long", "short", "byte",
            "uint", "ulong", "ushort", "sbyte",
            "float", "double", "decimal",
            "bool", "char", "string"
        };

    public CSharpInstrumentationResult Instrument(
        string source
    )
    {
        try
        {
            if (string.IsNullOrWhiteSpace(source))
            {
                throw new InvalidOperationException(
                    "Source code cannot be empty."
                );
            }

            if (source.Length > MaxSourceLength)
            {
                throw new InvalidOperationException(
                    "Source code cannot exceed 10,000 characters."
                );
            }

            var tree = CSharpSyntaxTree.ParseText(
                source,
                new CSharpParseOptions(
                    LanguageVersion.CSharp13
                )
            );

            var root = tree.GetCompilationUnitRoot();

            var syntaxError = tree.GetDiagnostics()
                .FirstOrDefault(d =>
                    d.Severity == DiagnosticSeverity.Error
                );

            if (syntaxError is not null)
            {
                throw new InvalidOperationException(
                    syntaxError.ToString()
                );
            }

            if (root.DescendantTrivia()
                .Any(t => t.IsDirective))
            {
                throw new InvalidOperationException(
                    "Preprocessor directives are not supported."
                );
            }

            foreach (var token in root.DescendantTokens())
            {
                if (token.ValueText.StartsWith(
                    "__cvtrace",
                    StringComparison.OrdinalIgnoreCase))
                {
                    throw new InvalidOperationException(
                        "Reserved tracing identifier."
                    );
                }
            }

            CSharpSyntaxGuard.Validate(root);

            ValidateSyntax(root);

            var rewriter = new TraceRewriter();

            var instrumented = rewriter.Visit(root);

            return new CSharpInstrumentationResult
            {
                Success = true,
                Source = instrumented?
                    .NormalizeWhitespace()
                    .ToFullString()
            };
        }
        catch (Exception error)
        {
            return new CSharpInstrumentationResult
            {
                Success = false,
                Error = error.Message
            };
        }
    }

    private static void ValidateSyntax(
        CompilationUnitSyntax root
    )
    {
        foreach (var node in root.DescendantNodes())
        {
            if (node is
                UnsafeStatementSyntax or
                PointerTypeSyntax or
                StackAllocArrayCreationExpressionSyntax or
                LockStatementSyntax or
                GotoStatementSyntax or
                TryStatementSyntax or
                ThrowStatementSyntax or
                AwaitExpressionSyntax or
                AnonymousFunctionExpressionSyntax or
                LocalFunctionStatementSyntax or
                ObjectCreationExpressionSyntax or
                ImplicitObjectCreationExpressionSyntax or
                ArrayCreationExpressionSyntax or
                ImplicitArrayCreationExpressionSyntax or
                AttributeSyntax)
            {
                Reject(node, "Unsupported syntax.");
            }

            if (node is UsingDirectiveSyntax directive)
            {
                if (directive.Name?.ToString() != "System" ||
                    directive.Alias is not null ||
                    directive.StaticKeyword.RawKind != 0 ||
                    directive.GlobalKeyword.RawKind != 0)
                {
                    Reject(
                        node,
                        "Only 'using System;' is supported."
                    );
                }
            }

            if (node is InvocationExpressionSyntax call)
            {
                var target = call.Expression.ToString();

                if (target != "Console.WriteLine" &&
                    target != "Console.Write")
                {
                    Reject(
                        node,
                        "Only Console.Write and Console.WriteLine calls are supported."
                    );
                }
            }

            if (node is VariableDeclarationSyntax declaration)
            {
                if (!SupportedTypes.Contains(
                    declaration.Type.ToString()))
                {
                    Reject(
                        node,
                        "Use an explicit primitive variable type."
                    );
                }

                if (declaration.Variables.Count != 1 ||
                    declaration.Variables[0].Initializer is null)
                {
                    Reject(
                        node,
                        "Declare one initialized variable per statement."
                    );
                }
            }

            if (node is MethodDeclarationSyntax method)
            {
                if (method.Identifier.ValueText != "Main" ||
                    !method.Modifiers.Any(
                        SyntaxKind.StaticKeyword) ||
                    method.Body is null)
                {
                    Reject(
                        node,
                        "Only a static Main method is supported."
                    );
                }
            }
        }
    }

    private static void Reject(
        SyntaxNode node,
        string message
    )
    {
        var line = node.GetLocation()
            .GetLineSpan()
            .StartLinePosition.Line + 1;

        throw new InvalidOperationException(
            $"Line {line}: {message}"
        );
    }

    private sealed class TraceRewriter
        : CSharpSyntaxRewriter
    {
        private Dictionary<string, string> _variables =
            new(StringComparer.Ordinal);

        private static int LineOf(SyntaxNode node)
        {
            return node.GetLocation()
                .GetLineSpan()
                .StartLinePosition.Line + 1;
        }

        private StatementSyntax CreateTrace(int line)
        {
            if (_variables.Count > 50)
            {
                throw new InvalidOperationException(
                    "Maximum tracked variable count exceeded."
                );
            }

            var names = string.Join(
                ", ",
                _variables.Keys.Select(name =>
                    SymbolDisplay.FormatLiteral(name, true)
                )
            );

            var values = string.Join(
                ", ",
                _variables.Values.Select(name =>
                    $"(object?)({name})"
                )
            );

            return SyntaxFactory.ParseStatement(
                $"__cvtrace.Record(" +
                $"{line}, " +
                $"new string[] {{ {names} }}, " +
                $"new object?[] {{ {values} }});"
            );
        }

        private void Register(
            VariableDeclarationSyntax declaration
        )
        {
            foreach (var variable in declaration.Variables)
            {
                _variables[
                    variable.Identifier.ValueText
                ] = variable.Identifier.Text;
            }
        }

        public override SyntaxNode? VisitBlock(
            BlockSyntax node
        )
        {
            var previous = _variables;

            _variables = new Dictionary<string, string>(
                previous,
                StringComparer.Ordinal
            );

            try
            {
                var statements = new List<StatementSyntax>();

                foreach (var statement in node.Statements)
                {
                    if (statement is
                        ReturnStatementSyntax or
                        BreakStatementSyntax or
                        ContinueStatementSyntax)
                    {
                        statements.Add(
                            CreateTrace(LineOf(statement))
                        );

                        statements.Add(statement);
                        continue;
                    }

                    if (statement is LocalDeclarationStatementSyntax local)
                    {
                        statements.Add(local);

                        Register(local.Declaration);

                        statements.Add(
                            CreateTrace(LineOf(local))
                        );

                        continue;
                    }

                    if (statement is ExpressionStatementSyntax)
                    {
                        statements.Add(statement);

                        statements.Add(
                            CreateTrace(LineOf(statement))
                        );

                        continue;
                    }

                    if (statement is
                        IfStatementSyntax or
                        ForStatementSyntax or
                        WhileStatementSyntax or
                        DoStatementSyntax or
                        BlockSyntax)
                    {
                        statements.Add(
                            CreateTrace(LineOf(statement))
                        );

                        statements.Add(
                            (StatementSyntax)Visit(statement)!
                        );

                        continue;
                    }

                    Reject(
                        statement,
                        "Unsupported statement in tracing mode."
                    );
                }

                return node.WithStatements(
                    SyntaxFactory.List(statements)
                );
            }
            finally
            {
                _variables = previous;
            }
        }

        private BlockSyntax InstrumentBody(
            StatementSyntax statement
        )
        {
            if (statement is not BlockSyntax block)
            {
                Reject(
                    statement,
                    "Use braces around control-flow bodies."
                );

                throw new InvalidOperationException();
            }

            var entryTrace = CreateTrace(
                LineOf(statement)
            );

            var rewritten =
                (BlockSyntax)VisitBlock(block)!;

            return rewritten.WithStatements(
                rewritten.Statements.Insert(
                    0,
                    entryTrace
                )
            );
        }

        public override SyntaxNode? VisitForStatement(
            ForStatementSyntax node
        )
        {
            var previous = _variables;

            _variables = new Dictionary<string, string>(
                previous,
                StringComparer.Ordinal
            );

            try
            {
                if (node.Declaration is not null)
                {
                    Register(node.Declaration);
                }

                return node.WithStatement(
                    InstrumentBody(node.Statement)
                );
            }
            finally
            {
                _variables = previous;
            }
        }

        public override SyntaxNode? VisitWhileStatement(
            WhileStatementSyntax node
        )
        {
            return node.WithStatement(
                InstrumentBody(node.Statement)
            );
        }

        public override SyntaxNode? VisitDoStatement(
            DoStatementSyntax node
        )
        {
            return node.WithStatement(
                InstrumentBody(node.Statement)
            );
        }

        public override SyntaxNode? VisitIfStatement(
            IfStatementSyntax node
        )
        {
            var rewritten = node.WithStatement(
                InstrumentBody(node.Statement)
            );

            if (node.Else is not null)
            {
                var alternative = node.Else.Statement;

                StatementSyntax body =
                    alternative is IfStatementSyntax nested
                        ? (StatementSyntax)VisitIfStatement(nested)!
                        : InstrumentBody(alternative);

                rewritten = rewritten.WithElse(
                    node.Else.WithStatement(body)
                );
            }

            return rewritten;
        }
    }
}
