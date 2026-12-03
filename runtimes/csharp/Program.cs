
using System.Runtime.InteropServices;

if (!RuntimeInformation.IsOSPlatform(
    OSPlatform.Create("BROWSER")))
{
    throw new PlatformNotSupportedException(
        "This runtime requires WebAssembly."
    );
}

Console.WriteLine(
    "Codeverse C# runtime initialized."
);
