
export const LANGUAGE_REGISTRY = {
  python: {
    id: "python",
    label: "Python",
    engine: "browser",
    enabled: true,
    workerFile: "python-worker.js",
    sandboxFile: "python-sandbox.html",
    initializationTimeout: 120000,
    executionTimeout: 15000,
    maxCodeLength: 10000,
    maxSteps: 501,
  },

  javascript: {
    id: "javascript",
    label: "JavaScript",
    engine: "browser",
    enabled: true,
    workerFile: "javascript-worker.js",
    sandboxFile: "execution-sandbox.html",
    initializationTimeout: 30000,
    executionTimeout: 15000,
    maxCodeLength: 10000,
    maxSteps: 501,
  },

  java: {
    id: "java",
    label: "Java",
    engine: "browser",
    enabled: true,
    runtimeUrl:
      "https://codeverse-java-worker.vercel.app/runtime.html",
    initializationTimeout: 120000,
    executionTimeout: 20000,
    maxCodeLength: 10000,
    maxSteps: 500,
  },

  c: {
    id: "c",
    label: "C",
    engine: "browser",
    enabled: false,
    sandboxFile: "cpp-runtime-sandbox.html",
    initializationTimeout: 180000,
    executionTimeout: 15000,
    maxCodeLength: 10000,
    maxSteps: 501,
  },

  cpp: {
    id: "cpp",
    label: "C++",
    engine: "browser",
    enabled: false,
    sandboxFile: "cpp-runtime-sandbox.html",
    initializationTimeout: 180000,
    executionTimeout: 15000,
    maxCodeLength: 10000,
    maxSteps: 501,
  },

  csharp: {
    id: "csharp",
    label: "C#",
    engine: "browser",
    enabled: false,
    workerFile: "csharp-worker.js",
    sandboxFile: "csharp-runtime-sandbox.html",
    initializationTimeout: 185000,
    executionTimeout: 65000,
    maxCodeLength: 10000,
    maxSteps: 500,
  },

  php: {
    id: "php",
    label: "PHP",
    engine: "browser",
    enabled: true,
    sandboxFile: "php-runtime-sandbox.html",
    initializationTimeout: 120000,
    executionTimeout: 15000,
    maxCodeLength: 10000,
    maxSteps: 501,
  },

  dart: {
    id: "dart",
    label: "Dart",
    engine: "server",
    enabled: false,
  },
};

export function getLanguageConfig(language) {
  const key = String(language || "")
    .trim()
    .toLowerCase();

  return Object.prototype.hasOwnProperty.call(
    LANGUAGE_REGISTRY,
    key
  )
    ? LANGUAGE_REGISTRY[key]
    : null;
}

export function isLanguageAvailable(language) {
  return getLanguageConfig(language)?.enabled === true;
}

export function getAvailableLanguages() {
  return Object.values(LANGUAGE_REGISTRY).filter(
    (language) => language.enabled
  );
}
