if (!OperatingSystem.IsBrowser())
{
    throw new PlatformNotSupportedException(
        "This runtime requires WebAssembly."
    );
}

Console.WriteLine(
    "Codeverse C# runtime initialized."
);