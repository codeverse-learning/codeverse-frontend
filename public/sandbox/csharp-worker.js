const APP_ORIGIN =
  "https://codeverse-olive-three.vercel.app";

const RUNTIME_BASE =
  `${APP_ORIGIN}/runtimes/csharp/_framework/`;

const MAX_CODE_LENGTH = 10000;
const MAX_OUTPUT_LENGTH = 10000;
const MAX_STEPS = 500;

let started = false;
let finished = false;
let runtimePromise = null;

let currentStage = "Worker startup";

function sendStatus(message, phase) {
  if (finished) return;

  self.postMessage({
    type: "STATUS",
    language: "csharp",
    message,
    phase,
  });
}

function sendError(error) {
  if (finished) return;

  finished = true;

  self.postMessage({
    type: "ERROR",
    language: "csharp",
    error: `${currentStage}: ${
      error?.message || error
    }`.slice(0, 2000),
  });
}

self.addEventListener("unhandledrejection", (event) => {
  event.preventDefault();
  sendError(event.reason);
});

self.addEventListener("error", (event) => {
  event.preventDefault();

  sendError(
    event.message ||
    "Unexpected C# worker error."
  );
});

function validateResourceUrl(resource) {
  const url = new URL(
    resource,
    RUNTIME_BASE
  );

  if (
    url.origin !== APP_ORIGIN ||
    !url.href.startsWith(RUNTIME_BASE) ||
    url.username ||
    url.password
  ) {
    throw new Error(
      "Unexpected C# runtime resource URL."
    );
  }

  return url.href;
}

async function initializeRuntime() {
  if (!runtimePromise) {
    runtimePromise = (async () => {
      currentStage = "Loading runtime manifest";

      const response = await fetch(
        `${RUNTIME_BASE}runtime-manifest.json`,
        {
          mode: "cors",
          credentials: "omit",
          redirect: "error",
        }
      );

      if (!response.ok) {
        throw new Error(
          `Manifest HTTP ${response.status}`
        );
      }

      const manifest = await response.json();

      if (
        manifest.language !== "csharp" ||
        manifest.framework !== "net8.0" ||
        manifest.loader !== "dotnet.js" ||
        manifest.bootConfig !== "blazor.boot.json"
      ) {
        throw new Error(
          "Invalid .NET 8 runtime configuration."
        );
      }

      currentStage = "Importing .NET 8 loader";

      const loader = await import(
        validateResourceUrl(manifest.loader)
      );

      if (!loader.dotnet) {
        throw new Error(
          ".NET runtime loader export was not found."
        );
      }

      currentStage = "Configuring .NET 8 runtime";

      currentStage = "Downloading .NET 8 boot configuration";

        const bootResponse = await fetch(
        `${RUNTIME_BASE}blazor.boot.json`,
        {
            mode: "cors",
            credentials: "omit",
            redirect: "error",
            cache: "no-store",
        }
        );

        if (!bootResponse.ok) {
        throw new Error(
            `Boot configuration HTTP ${bootResponse.status}`
        );
        }

        const bootConfig = await bootResponse.json();

        if (!bootConfig || !bootConfig.resources) {
        throw new Error(
            "Invalid .NET 8 boot configuration."
        );
        }

        currentStage = "Configuring .NET 8 runtime";

        let builder = loader.dotnet
        .withDiagnosticTracing(false)
        .withConfig(bootConfig);

      if (
        typeof builder.withResourceLoader ===
        "function"
      ) {
        builder = builder.withResourceLoader(
          (
            type,
            name,
            defaultUri,
            integrity
          ) => {
            return validateResourceUrl(defaultUri);
          }
        );
      }

      currentStage = "Initializing .NET 8 WebAssembly";

      sendStatus(
        "Loading .NET 8 WebAssembly runtime...",
        "INITIALIZING"
      );

      const runtime = await builder.create();

      currentStage = "Reading runtime configuration";

      const config = runtime.getConfig();

      const assemblyName =
        config.mainAssemblyName ||
        "CodeverseCSharpRuntime";

      currentStage = "Loading C# execution bridge";

      const assemblyExports =
        await runtime.getAssemblyExports(
          assemblyName
        );

      const bridge =
        assemblyExports.CodeverseCSharpRuntime
          ?.Services
          ?.CSharpRuntimeBridge;

      if (
        !bridge ||
        typeof bridge.Execute !== "function" ||
        typeof bridge.GetRuntimeInfo !== "function"
      ) {
        throw new Error(
          "C# execution bridge exports were not found."
        );
      }

      return bridge;
    })();
  }

  return runtimePromise;
}

function validateResult(result) {
  if (
    !result ||
    result.language !== "csharp" ||
    typeof result.success !== "boolean" ||
    typeof result.output !== "string" ||
    result.output.length > MAX_OUTPUT_LENGTH ||
    !Array.isArray(result.steps) ||
    result.steps.length > MAX_STEPS ||
    !(
      result.error === null ||
      (
        typeof result.error === "string" &&
        result.error.length <= 2000
      )
    )
  ) {
    throw new Error(
      "Invalid C# execution result."
    );
  }

  for (let i = 0; i < result.steps.length; i++) {
    const step = result.steps[i];

    if (
      !step ||
      step.stepNumber !== i + 1 ||
      !Number.isInteger(step.lineNumber) ||
      step.lineNumber < 1 ||
      step.event !== "line" ||
      typeof step.output !== "string" ||
      step.output.length > MAX_OUTPUT_LENGTH ||
      typeof step.explanation !== "string" ||
      step.explanation.length > 500 ||
      !step.variables ||
      typeof step.variables !== "object" ||
      Array.isArray(step.variables)
    ) {
      throw new Error(
        "Invalid C# execution snapshot."
      );
    }

    const variables = Object.entries(
      step.variables
    );

    if (
      variables.length > 50 ||
      variables.some(
        ([name, value]) =>
          !/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(name) ||
          typeof value !== "string" ||
          value.length > 200
      )
    ) {
      throw new Error(
        "Invalid C# variable snapshot."
      );
    }
  }

  return result;
}

self.addEventListener(
  "message",
  async (event) => {
    const data = event.data;

    if (
      !data ||
      data.type !== "EXECUTE" ||
      started ||
      finished
    ) {
      return;
    }

    started = true;

    try {
      currentStage = "Validating source code";

      if (data.language !== "csharp") {
        throw new Error(
          "Unsupported programming language."
        );
      }

      if (
        typeof data.code !== "string" ||
        !data.code.trim() ||
        data.code.length > MAX_CODE_LENGTH
      ) {
        throw new Error(
          "Invalid C# source code."
        );
      }

      sendStatus(
        "Initializing C# WebAssembly runtime...",
        "INITIALIZING"
      );

      const bridge = await initializeRuntime();

      currentStage = "Preparing C# compiler";

      sendStatus(
        "Preparing Roslyn compiler...",
        "COMPILING"
      );

      const runtimeInfo = JSON.parse(
        bridge.GetRuntimeInfo()
      );

      if (
        runtimeInfo.language !== "csharp" ||
        !String(runtimeInfo.version).startsWith("8.")
      ) {
        throw new Error(
          "Unexpected C# runtime version."
        );
      }

      currentStage = "Compiling and executing C#";

      sendStatus(
        "Executing C# code...",
        "EXECUTING"
      );

      const rawResult = bridge.Execute(data.code);

      currentStage = "Validating execution result";

      const result = validateResult(
        JSON.parse(rawResult)
      );

      if (finished) return;

      finished = true;

      self.postMessage({
        type: "RESULT",
        language: "csharp",
        result,
      });

    } catch (error) {
      sendError(error);
    }
  }
);

self.postMessage({
  type: "READY",
  languages: ["csharp"],
});