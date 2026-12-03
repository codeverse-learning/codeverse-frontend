
import {
  Parser,
  Language,
} from "web-tree-sitter";

import parserWasmUrl from
  "web-tree-sitter/tree-sitter.wasm?url";

import cWasmUrl from
  "tree-sitter-wasms/out/tree-sitter-c.wasm?url";

import cppWasmUrl from
  "tree-sitter-wasms/out/tree-sitter-cpp.wasm?url";

const MAX_CODE_LENGTH = 10000;

const GRAMMAR_URLS = {
  c: cWasmUrl,
  cpp: cppWasmUrl,
};

let initializationPromise = null;

const loadedLanguages = new Map();

function initializeParser() {
  if (!initializationPromise) {
    initializationPromise = Parser.init({
      locateFile() {
        return parserWasmUrl;
      },
    }).catch((error) => {
      initializationPromise = null;
      throw error;
    });
  }

  return initializationPromise;
}

async function loadLanguage(language) {
  if (
    !Object.prototype.hasOwnProperty.call(
      GRAMMAR_URLS,
      language
    )
  ) {
    throw new Error(
      "Unsupported parser language."
    );
  }

  await initializeParser();

  if (!loadedLanguages.has(language)) {
    const grammar = await Language.load(
      GRAMMAR_URLS[language]
    );

    loadedLanguages.set(
      language,
      grammar
    );
  }

  return loadedLanguages.get(language);
}

function findSyntaxErrors(node, errors) {
  if (errors.length >= 10) return;

  if (
    node.type === "ERROR" ||
    node.isMissing
  ) {
    errors.push({
      line: node.startPosition.row + 1,
      column: node.startPosition.column + 1,
      message: node.isMissing
        ? `Missing ${node.type}.`
        : "Invalid or unsupported syntax.",
    });
  }

  for (const child of node.children) {
    findSyntaxErrors(child, errors);

    if (errors.length >= 10) break;
  }
}

export async function parseCppSource(
  language,
  source
) {
  if (
    typeof source !== "string" ||
    !source.trim()
  ) {
    throw new Error(
      "Source code cannot be empty."
    );
  }

  if (source.length > MAX_CODE_LENGTH) {
    throw new Error(
      "Source code cannot exceed 10,000 characters."
    );
  }

  const grammar =
    await loadLanguage(language);

  const parser = new Parser();

  let tree = null;

  try {
    parser.setLanguage(grammar);

    tree = parser.parse(source);

    if (!tree) {
      throw new Error(
        "Unable to parse source code."
      );
    }

    const errors = [];

    if (tree.rootNode.hasError) {
      findSyntaxErrors(
        tree.rootNode,
        errors
      );
    }

    return {
      language,
      tree,
      rootNode: tree.rootNode,
      errors,

      dispose() {
        if (tree) {
          tree.delete();
          tree = null;
        }
      },
    };

  } catch (error) {
    if (tree) {
      tree.delete();
    }

    throw error;

  } finally {
    parser.delete();
  }
}
