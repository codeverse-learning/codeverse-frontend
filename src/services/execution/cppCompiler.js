import {
  compile,
  Clang,
  LLD,
  setUpSysroot,
} from "browsercc";

import sysrootUrl from "browsercc/dist/sysroot.tar?url";

const MAX_GENERATED_CODE_LENGTH = 500000;

let sysrootPromise = null;

async function getSysroot() {
  if (!sysrootPromise) {
    sysrootPromise = fetch(sysrootUrl)
      .then((response) => {
        if (!response.ok) {
          throw new Error(
            `Sysroot download failed: HTTP ${response.status}`
          );
        }

        return response.arrayBuffer();
      })
      .catch((error) => {
        sysrootPromise = null;
        throw error;
      });
  }

  return sysrootPromise;
}

function readInvocation(stderr, key) {
  const line = stderr
    .split("\n")
    .find((item) => item.includes(key));

  if (!line) {
    throw new Error(
      `Compiler invocation not found: ${key}`
    );
  }

  const matches = line.match(/"([^"]*)"/g);

  if (!matches) {
    throw new Error(
      "Invalid compiler invocation."
    );
  }

  const args = matches
    .map((item) => item.slice(1, -1))
    .slice(1);

  const outputIndex = args.indexOf("-o");

  if (
    outputIndex === -1 ||
    !args[outputIndex + 1]
  ) {
    throw new Error(
      "Compiler output path was not found."
    );
  }

  return {
    args,
    outputFileName: args[outputIndex + 1],
  };
}

async function compileC(source) {
  const fileName = "main.c";

  let driverOutput = "";
  let diagnostics = "";

  const driver = await Clang({
    thisProgram: "clang",

    printErr: (data) => {
      driverOutput += data + "\n";
    },
  });

  driver.FS.writeFile(fileName, source);

  driver.FS.mkdirTree("/lib/wasm32-wasi");
  driver.FS.mkdirTree("/include");

  driver.FS.writeFile(
    "/lib/wasm32-wasi/crt1-command.o",
    new Uint8Array(0)
  );

  driver.FS.writeFile(
    "/lib/wasm32-wasi/crt1-reactor.o",
    new Uint8Array(0)
  );

  const driverExitCode = driver.callMain([
    "-x",
    "c",
    "-std=c17",
    "-O0",
    fileName,
    "-###",
  ]);

  if (driverExitCode !== 0) {
    return {
      compileOutput: driverOutput,
      module: null,
    };
  }

  const compilerInvocation =
    readInvocation(driverOutput, "-cc1");

  const linkerInvocation =
    readInvocation(driverOutput, "wasm-ld");

  const sysroot = await getSysroot();

  const clang = await Clang({
    thisProgram: "clang",

    printErr: (data) => {
      diagnostics += data + "\n";
    },
  });

  setUpSysroot(clang, sysroot);

  clang.FS.writeFile(fileName, source);

  const compilerExitCode = clang.callMain(
    compilerInvocation.args
  );

  if (compilerExitCode !== 0) {
    return {
      compileOutput: diagnostics,
      module: null,
    };
  }

  const objectFile = clang.FS.readFile(
    compilerInvocation.outputFileName,
    {
      encoding: "binary",
    }
  );

  const linker = await LLD({
    thisProgram: "wasm-ld",

    printErr: (data) => {
      diagnostics += data + "\n";
    },
  });

  setUpSysroot(linker, sysroot);

  linker.FS.writeFile(
    compilerInvocation.outputFileName,
    objectFile
  );

  const linkerExitCode = linker.callMain(
    linkerInvocation.args
  );

  if (linkerExitCode !== 0) {
    return {
      compileOutput: diagnostics,
      module: null,
    };
  }

  const binary = linker.FS.readFile(
    linkerInvocation.outputFileName,
    {
      encoding: "binary",
    }
  );

  return {
    compileOutput: diagnostics,
    module: await WebAssembly.compile(binary),
  };
}

export async function compileCppProgram(
  language,
  source
) {
  if (!["c", "cpp"].includes(language)) {
    throw new Error(
      "Unsupported compiler language."
    );
  }

  if (
    typeof source !== "string" ||
    !source.trim()
  ) {
    throw new Error(
      "Source code cannot be empty."
    );
  }

  if (
    source.length >
    MAX_GENERATED_CODE_LENGTH
  ) {
    throw new Error(
      "Generated tracing program is too large."
    );
  }

  try {
    let result;

    if (language === "c") {
      result = await compileC(source);
    } else {
      result = await compile({
        source,
        fileName: "main.cpp",
        flags: [
          "-std=c++20",
          "-O0",
          "-fno-exceptions",
        ],
      });
    }

    const diagnostics = String(
      result.compileOutput || ""
    ).slice(0, 20000);

    if (!result.module) {
      return {
        language,
        success: false,
        module: null,
        diagnostics,

        error:
          diagnostics ||
          `${language.toUpperCase()} compilation failed.`,
      };
    }

    return {
      language,
      success: true,
      module: result.module,
      diagnostics,
      error: null,
    };

  } catch (error) {
    throw new Error(
      `${language.toUpperCase()} compiler failed: ${
        error?.message || error
      }`
    );
  }
}