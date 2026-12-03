
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace CodeverseCSharpRuntime.Services;

public static class CSharpSyntaxGuard
{
    private static readonly HashSet<SyntaxKind> AllowedKinds =
        new()
        {
            SyntaxKind.CompilationUnit,
            SyntaxKind.UsingDirective,
            SyntaxKind.ClassDeclaration,
            SyntaxKind.MethodDeclaration,
            SyntaxKind.ParameterList,
            SyntaxKind.Block,

            SyntaxKind.LocalDeclarationStatement,
            SyntaxKind.VariableDeclaration,
            SyntaxKind.VariableDeclarator,
            SyntaxKind.EqualsValueClause,
            SyntaxKind.PredefinedType,

            SyntaxKind.IdentifierName,
            SyntaxKind.NumericLiteralExpression,
            SyntaxKind.StringLiteralExpression,
            SyntaxKind.CharacterLiteralExpression,
            SyntaxKind.TrueLiteralExpression,
            SyntaxKind.FalseLiteralExpression,

            SyntaxKind.ExpressionStatement,
            SyntaxKind.ParenthesizedExpression,

            SyntaxKind.SimpleAssignmentExpression,
            SyntaxKind.AddAssignmentExpression,
            SyntaxKind.SubtractAssignmentExpression,
            SyntaxKind.MultiplyAssignmentExpression,
            SyntaxKind.DivideAssignmentExpression,
            SyntaxKind.ModuloAssignmentExpression,

            SyntaxKind.AddExpression,
            SyntaxKind.SubtractExpression,
            SyntaxKind.MultiplyExpression,
            SyntaxKind.DivideExpression,
            SyntaxKind.ModuloExpression,

            SyntaxKind.EqualsExpression,
            SyntaxKind.NotEqualsExpression,
            SyntaxKind.LessThanExpression,
            SyntaxKind.LessThanOrEqualExpression,
            SyntaxKind.GreaterThanExpression,
            SyntaxKind.GreaterThanOrEqualExpression,

            SyntaxKind.LogicalAndExpression,
            SyntaxKind.LogicalOrExpression,
            SyntaxKind.LogicalNotExpression,

            SyntaxKind.UnaryPlusExpression,
            SyntaxKind.UnaryMinusExpression,

            SyntaxKind.PreIncrementExpression,
            SyntaxKind.PreDecrementExpression,
            SyntaxKind.PostIncrementExpression,
            SyntaxKind.PostDecrementExpression,

            SyntaxKind.IfStatement,
            SyntaxKind.ElseClause,
            SyntaxKind.ForStatement,
            SyntaxKind.WhileStatement,
            SyntaxKind.DoStatement,

            SyntaxKind.ReturnStatement,
            SyntaxKind.BreakStatement,
            SyntaxKind.ContinueStatement,

            SyntaxKind.InvocationExpression,
            SyntaxKind.SimpleMemberAccessExpression,
            SyntaxKind.ArgumentList,
            SyntaxKind.Argument
        };

    private static readonly HashSet<string> AllowedTypes =
        new(StringComparer.Ordinal)
        {
            "int", "long", "short", "byte",
            "uint", "ulong", "ushort", "sbyte",
            "float", "double", "decimal",
            "bool", "char"
        };

    public static void Validate(
        CompilationUnitSyntax root
    )
    {
        if (root.Members.Count != 1 ||
            root.Members[0] is not ClassDeclarationSyntax type)
        {
            Reject(
                root,
                "Use a single Program class with a static Main method."
            );

            return;
        }

        if (
            type.Identifier.ValueText != "Program" ||
            type.BaseList is not null ||
            type.TypeParameterList is not null ||
            type.Members.Count != 1 ||
            type.Members[0] is not MethodDeclarationSyntax method
        )
        {
            Reject(
                type,
                "Only a Program class containing Main is supported."
            );

            return;
        }

        if (type.Modifiers.Any(token =>
            !token.IsKind(SyntaxKind.PublicKeyword) &&
            !token.IsKind(SyntaxKind.InternalKeyword) &&
            !token.IsKind(SyntaxKind.StaticKeyword)))
        {
            Reject(type, "Unsupported class modifier.");
        }

        if (
            method.Identifier.ValueText != "Main" ||
            method.ReturnType.ToString() != "void" ||
            method.ParameterList.Parameters.Count != 0 ||
            method.TypeParameterList is not null ||
            method.Body is null ||
            !method.Modifiers.Any(SyntaxKind.StaticKeyword)
        )
        {
            Reject(
                method,
                "Use static void Main() with a method body."
            );
        }

        if (method.Modifiers.Any(token =>
            !token.IsKind(SyntaxKind.PublicKeyword) &&
            !token.IsKind(SyntaxKind.PrivateKeyword) &&
            !token.IsKind(SyntaxKind.StaticKeyword)))
        {
            Reject(method, "Unsupported method modifier.");
        }

        foreach (var node in root.DescendantNodesAndSelf())
        {
            if (!AllowedKinds.Contains(node.Kind()))
            {
                Reject(
                    node,
                    $"Unsupported syntax: {node.Kind()}."
                );
            }

            if (node is VariableDeclarationSyntax declaration)
            {
                if (!AllowedTypes.Contains(
                    declaration.Type.ToString()))
                {
                    Reject(
                        declaration,
                        "Only primitive numeric, boolean and character variables are supported."
                    );
                }
            }

            if (node is InvocationExpressionSyntax call)
            {
                var target = call.Expression.ToString();

                if (
                    target != "Console.WriteLine" &&
                    target != "Console.Write"
                )
                {
                    Reject(
                        call,
                        "Unsupported method call."
                    );
                }

                if (call.ArgumentList.Arguments.Count > 1)
                {
                    Reject(
                        call,
                        "Console methods support one argument in tracing mode."
                    );
                }
            }

            if (node is MemberAccessExpressionSyntax member)
            {
                if (
                    member.Parent is not InvocationExpressionSyntax callParent ||
                    callParent.Expression != member ||
                    (
                        member.ToString() != "Console.WriteLine" &&
                        member.ToString() != "Console.Write"
                    )
                )
                {
                    Reject(
                        member,
                        "Unsupported member access."
                    );
                }
            }

            if (node is LiteralExpressionSyntax literal &&
                literal.IsKind(SyntaxKind.StringLiteralExpression))
            {
                if (literal.Token.ValueText.Length > 1000)
                {
                    Reject(
                        literal,
                        "String literals cannot exceed 1,000 characters."
                    );
                }

                if (
                    literal.Parent is not ArgumentSyntax argument ||
                    argument.Parent?.Parent
                        is not InvocationExpressionSyntax invocation ||
                    (
                        invocation.Expression.ToString()
                            != "Console.WriteLine" &&
                        invocation.Expression.ToString()
                            != "Console.Write"
                    )
                )
                {
                    Reject(
                        literal,
                        "String literals are supported only as direct console arguments."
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
}
