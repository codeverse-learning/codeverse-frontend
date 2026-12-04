
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace CodeverseCSharpRuntime.Services;

public static class CSharpSemanticGuard
{
    private static readonly HashSet<SpecialType>
        AllowedTypes = new()
        {
            SpecialType.System_Boolean,
            SpecialType.System_Char,
            SpecialType.System_SByte,
            SpecialType.System_Byte,
            SpecialType.System_Int16,
            SpecialType.System_UInt16,
            SpecialType.System_Int32,
            SpecialType.System_UInt32,
            SpecialType.System_Int64,
            SpecialType.System_UInt64,
            SpecialType.System_Single,
            SpecialType.System_Double,
            SpecialType.System_Decimal
        };

    public static void Validate(
        string source,
        IEnumerable<MetadataReference> references
    )
    {
        var tree = CSharpSyntaxTree.ParseText(
            source,
            new CSharpParseOptions(
                LanguageVersion.CSharp13
            ),
            path: "Program.cs"
        );

        var root = tree.GetCompilationUnitRoot();

        CSharpSyntaxGuard.Validate(root);

        var compilation = CSharpCompilation.Create(
            "CodeverseValidation",
            new[] { tree },
            references,
            new CSharpCompilationOptions(
                OutputKind.ConsoleApplication,
                allowUnsafe: false,
                checkOverflow: true,
                concurrentBuild: false
            )
        );

        var errors = GetCompilationDiagnostics(compilation)
            .Where(d =>
                d.Severity == DiagnosticSeverity.Error
            )
            .Take(10)
            .ToArray();

        if (errors.Length > 0)
        {
            throw new InvalidOperationException(
                string.Join(
                    "\n",
                    errors.Select(d => d.ToString())
                )
            );
        }

        var model = compilation.GetSemanticModel(tree);

        var consoleType =
            compilation.GetTypeByMetadataName(
                "System.Console"
            );

        if (consoleType is null)
        {
            throw new InvalidOperationException(
                "Required Console reference is unavailable."
            );
        }

        foreach (var node in root.DescendantNodes())
        {
            if (node is VariableDeclaratorSyntax variable)
            {
                var symbol =
                    model.GetDeclaredSymbol(variable)
                    as ILocalSymbol;

                if (
                    symbol is null ||
                    !AllowedTypes.Contains(
                        symbol.Type.SpecialType
                    ) ||
                    symbol.RefKind != RefKind.None
                )
                {
                    Reject(
                        variable,
                        "Unsupported variable type."
                    );
                }
            }

            if (node is InvocationExpressionSyntax call)
            {
                var method =
                    model.GetSymbolInfo(call).Symbol
                    as IMethodSymbol;

                if (
                    method is null ||
                    !method.IsStatic ||
                    !SymbolEqualityComparer.Default.Equals(
                        method.ContainingType,
                        consoleType
                    ) ||
                    (
                        method.Name != "WriteLine" &&
                        method.Name != "Write"
                    )
                )
                {
                    Reject(
                        call,
                        "Only standard Console output methods are allowed."
                    );
                }

                foreach (
                    var argument in call.ArgumentList.Arguments
                )
                {
                    var argumentType = model
                        .GetTypeInfo(argument.Expression)
                        .Type;

                    if (
                        argumentType is null ||
                        (
                            !AllowedTypes.Contains(
                                argumentType.SpecialType
                            ) &&
                            argumentType.SpecialType !=
                                SpecialType.System_String
                        )
                    )
                    {
                        Reject(
                            argument,
                            "Unsupported Console argument."
                        );
                    }
                }
            }

            if (node is IdentifierNameSyntax identifier)
            {
                var symbol =
                    model.GetSymbolInfo(identifier).Symbol;

                if (symbol is ILocalSymbol local)
                {
                    if (!AllowedTypes.Contains(
                        local.Type.SpecialType
                    ))
                    {
                        Reject(
                            identifier,
                            "Unsupported local variable."
                        );
                    }

                    continue;
                }

                if (
                    symbol is INamespaceSymbol ns &&
                    ns.ToDisplayString() == "System" &&
                    identifier.Parent is UsingDirectiveSyntax
                )
                {
                    continue;
                }

                if (
                    symbol is INamedTypeSymbol namedType &&
                    SymbolEqualityComparer.Default.Equals(
                        namedType,
                        consoleType
                    ) &&
                    identifier.Parent
                        is MemberAccessExpressionSyntax access &&
                    access.Expression == identifier
                )
                {
                    continue;
                }

                if (
                    symbol is IMethodSymbol consoleMethod &&
                    SymbolEqualityComparer.Default.Equals(
                        consoleMethod.ContainingType,
                        consoleType
                    ) &&
                    identifier.Parent
                        is MemberAccessExpressionSyntax member &&
                    member.Name == identifier &&
                    member.Parent
                        is InvocationExpressionSyntax invocation &&
                    invocation.Expression == member
                )
                {
                    continue;
                }

                Reject(
                    identifier,
                    "Unsupported identifier or external API."
                );
            }

            if (node is AssignmentExpressionSyntax assignment)
            {
                if (
                    model.GetSymbolInfo(
                        assignment.Left
                    ).Symbol is not ILocalSymbol
                )
                {
                    Reject(
                        assignment,
                        "Assignments must target local variables."
                    );
                }
            }

            if (node is ExpressionSyntax expression)
            {
                var type = model.GetTypeInfo(expression).Type;

                if (
                    type?.SpecialType ==
                        SpecialType.System_String &&
                    expression is not LiteralExpressionSyntax
                )
                {
                    Reject(
                        expression,
                        "Dynamic string expressions are not supported."
                    );
                }
            }
        }
    }

    private static Diagnostic[] GetCompilationDiagnostics(
        CSharpCompilation compilation
    )
    {
        try
        {
            return compilation.GetDiagnostics().ToArray();
        }
        catch (Exception error)
        {
            throw new InvalidOperationException(
                $"Roslyn diagnostics: {error.GetType().Name}: " +
                $"{error.Message}\n{error.StackTrace}",
                error
            );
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
}

