using System.Runtime.InteropServices;

if (!OperatingSystem.IsBrowser())
{
    throw new PlatformNotSupportedException(
        "This runtime requires WebAssembly."
    );
}

Console.WriteLine(
    "Codeverse C# runtime initialized."
);

// Keep the runtime active for JavaScript interop.
await Task.Delay(Timeout.Infinite);