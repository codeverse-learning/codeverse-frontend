
using Microsoft.CodeAnalysis;
using System.Reflection;

namespace CodeverseCSharpRuntime.Services;

public sealed class ReferenceAssemblyProvider
{
    private const string ResourcePrefix =
        "CompilerReferences.";

    private static readonly string[] RequiredReferences =
    {
        "System.Runtime.dll",
        "System.Console.dll",
        "System.Collections.dll",
        "System.Linq.dll",
        "System.Runtime.Extensions.dll",
        "netstandard.dll"
    };

    private readonly Lazy<IReadOnlyList<MetadataReference>>
        _references = new(LoadReferences);

    public IReadOnlyList<MetadataReference> GetReferences()
    {
        return _references.Value;
    }

    private static IReadOnlyList<MetadataReference>
        LoadReferences()
    {
        var assembly =
            typeof(ReferenceAssemblyProvider).Assembly;

        var references =
            new List<MetadataReference>();

        foreach (var fileName in RequiredReferences)
        {
            var resourceName =
                ResourcePrefix + fileName;

            using var stream =
                assembly.GetManifestResourceStream(
                    resourceName
                );

            if (stream is null)
            {
                throw new InvalidOperationException(
                    $"Required compiler reference is missing: {fileName}"
                );
            }

            using var memoryStream =
                new MemoryStream();

            stream.CopyTo(memoryStream);

            var reference =
                MetadataReference.CreateFromImage(
                    memoryStream.ToArray(),
                    filePath: fileName
                );

            references.Add(reference);
        }

        return references.AsReadOnly();
    }

    public string[] GetAvailableReferenceNames()
    {
        return typeof(ReferenceAssemblyProvider)
            .Assembly
            .GetManifestResourceNames()
            .Where(name =>
                name.StartsWith(
                    ResourcePrefix,
                    StringComparison.Ordinal
                )
            )
            .Select(name =>
                name[ResourcePrefix.Length..]
            )
            .OrderBy(name => name)
            .ToArray();
    }
}
