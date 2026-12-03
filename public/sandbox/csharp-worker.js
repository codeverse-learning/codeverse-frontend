
const APP_ORIGIN =
  "https://codeverse-olive-three.vercel.app";

const RUNTIME_BASE =
  `${APP_ORIGIN}/runtimes/csharp/_framework/`;

const MAX_CODE_LENGTH = 10000;
const MAX_OUTPUT_LENGTH = 10000;
const MAX_STEPS = 500;

let started = false;
let runtimePromise = null;

function sendStatus(message, phase) {
  self.postMessage({
    type: "STATUS",
    language: "csharp",
    message,
    phase,
  });
}

async function initializeRuntime() {
  if (!runtimePromise) {
    runtimePromise = (async () => {
      const response = await fetch(
        `${RUNTIME_BASE}runtime-manifest.json`,
        {
          credentials: "omit",
          redirect: "error",
        }
      );

      if (!response.ok) {
        throw new Error(
          "C# runtime manifest is unavailable."
        );
      }

      const manifest = await response.json();

      if (
        typeof manifest.loader !== "string" ||
        !/^dotnet\.[a-zA-Z0-9_-]+\.js$/.test(
          manifest.loader
        )
      ) {
        throw new Error(
          "Invalid C# runtime configuration."
        );
      }

      const loader = await import(
        `${RUNTIME_BASE}${manifest.loader}`
      );

      if (!loader.dotnet) {
        throw new Error(
          "Unable to load the .NET runtime."
        );
      }

      const runtime = await loader.dotnet
        .withDiagnosticTracing(false)
        .create();

      const config = runtime.getConfig();

      const exports =
        await runtime.getAssemblyExports(
          config.mainAssemblyName
        );

      const bridge =
        exports.CodeverseCSharpRuntime
          ?.Services
          ?.CSharpRuntimeBridge;

      if (
        !bridge ||
        typeof bridge.Execute !== "function" ||
        typeof bridge.GetRuntimeInfo !== "function"
      ) {
        throw new Error(
          "C# execution bridge is unavailable."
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

    const variables =
      Object.entries(step.variables);

    if (
      variables.length > 50 ||
      variables.some(
        ([name, value]) =>
          typeof name !== "string" ||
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
      started
    ) {
      return;
    }

    started = true;

    try {
      if (data.language !== "csharp") {
        throw new Error(
          "Unsupported programming language."
        );
      }

      if (
        typeof data.code !== "string" ||
        !data.code.trim()
      ) {
        throw new Error(
          "Source code cannot be empty."
        );
      }

      if (data.code.length > MAX_CODE_LENGTH) {
        throw new Error(
          "Source code cannot exceed 10,000 characters."
        );
      }

      sendStatus(
        "Initializing C# WebAssembly runtime...",
        "INITIALIZING"
      );

      const bridge =
        await initializeRuntime();

      sendStatus(
        "Preparing C# compiler...",
        "COMPILING"
      );

      const runtimeInfo = JSON.parse(
        bridge.GetRuntimeInfo()
      );

      if (runtimeInfo.language !== "csharp") {
        throw new Error(
          "Invalid C# runtime information."
        );
      }

      sendStatus(
        "Executing C# code...",
        "EXECUTING"
      );

      const result = validateResult(
        JSON.parse(
          bridge.Execute(data.code)
        )
      );

      self.postMessage({
        type: "RESULT",
        language: "csharp",
        result,
      });

    } catch (error) {
      self.postMessage({
        type: "ERROR",
        language: "csharp",
        error: String(
          error?.message || error
        ).slice(0, 2000),
      });
    }
  }
);

self.postMessage({
  type: "READY",
  languages: ["csharp"],
});
