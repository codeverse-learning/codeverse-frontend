import { validateCppSyntax } from "./cppSyntaxGuard";

import { parseCppSource } from "./cppParser";

const SUPPORTED_TYPES = new Set([
  "int",
  "short",
  "long",
  "long long",
  "unsigned",
  "unsigned int",
  "unsigned long",
  "unsigned long long",
  "float",
  "double",
  "long double",
  "char",
  "bool",
  "_Bool",
]);

const UNSUPPORTED_NODES = new Set([
  "goto_statement",
  "labeled_statement",
  "switch_statement",
  "case_statement",
  "pointer_declarator",
  "reference_declarator",
  "array_declarator",
  "class_specifier",
  "struct_specifier",
  "union_specifier",
  "template_declaration",
  "lambda_expression",
  "preproc_def",
  "preproc_function_def",
  "preproc_if",
  "preproc_ifdef",
  "preproc_call",
  "asm_statement",
]);

function lineOf(node) {
  return node.startPosition.row + 1;
}

function unsupported(node, message) {
  throw new Error(
    `Line ${lineOf(node)}: ${message}`
  );
}

function validateTree(node) {
  if (UNSUPPORTED_NODES.has(node.type)) {
    unsupported(
      node,
      `${node.type} is not supported by the current tracing engine.`
    );
  }

  for (const child of node.namedChildren) {
    validateTree(child);
  }
}

function readDeclaration(node) {
  const typeNode =
    node.childForFieldName("type");

  const type = typeNode?.text
    .trim()
    .replace(/\s+/g, " ");

  if (!SUPPORTED_TYPES.has(type)) {
    unsupported(
      node,
      "Only initialized primitive variables are supported."
    );
  }

  const declarations =
    node.namedChildren.filter(
      (child) =>
        child.type === "init_declarator" ||
        child.type === "identifier"
    );

  if (declarations.length !== 1) {
    unsupported(
      node,
      "Declare one variable per statement."
    );
  }

  const declaration = declarations[0];

  if (declaration.type !== "init_declarator") {
    unsupported(
      node,
      "Variables must be initialized."
    );
  }

  const identifier =
    declaration.childForFieldName("declarator");

  const value =
    declaration.childForFieldName("value");

  if (
    !identifier ||
    identifier.type !== "identifier" ||
    !value
  ) {
    unsupported(
      node,
      "Unsupported variable declaration."
    );
  }

  return {
    name: identifier.text,
    type,
  };
}

function traceStatement(line, variables) {
  const values = [...variables.values()];

  if (values.length > 50) {
    throw new Error(
      "Maximum tracked variable count exceeded."
    );
  }

  const statements = values.map(
    ({ name }) =>
      `cvtrace_value("${name}", (long double)(${name}));`
  );

  return [
    "",
    `cvtrace_begin(${line});`,
    ...statements,
    "cvtrace_end();",
    "",
  ].join("\n");
}

export async function instrumentCppSource(
  language,
  source
) {
  // Keep source offsets predictable for
  // the initial instrumentation engine.
  if (/[^\x00-\x7F]/.test(source)) {
    throw new Error(
      "The current C/C++ tracer supports ASCII source code only."
    );
  }

  if (/\bcvtrace_\w*/.test(source)) {
    throw new Error(
      "Source contains a reserved tracing identifier."
    );
  }

  const parsed = await parseCppSource(
    language,
    source
  );

  try {
    if (parsed.errors.length > 0) {
      const error = parsed.errors[0];

      throw new Error(
        `Line ${error.line}: ${error.message}`
      );
    }

    validateCppSyntax(language, parsed.rootNode, source);
    validateTree(parsed.rootNode);

    const edits = [];

    function insert(position, text) {
      edits.push({
        position,
        text,
        order: edits.length,
      });
    }

    function addTrace(
      position,
      line,
      variables
    ) {
      insert(
        position,
        traceStatement(line, variables)
      );
    }

    function walkBlock(
      block,
      inheritedVariables
    ) {
      const variables = new Map(
        inheritedVariables
      );

      for (const statement of block.namedChildren) {
        walkStatement(statement, variables);
      }
    }

    function walkBranch(node, variables) {
      if (!node) return;

      if (node.type !== "compound_statement") {
        unsupported(
          node,
          "Use braces around control-flow bodies."
        );
      }

      addTrace(
        node.startIndex + 1,
        lineOf(node),
        variables
      );

      walkBlock(node, variables);
    }

    function walkStatement(node, variables) {
      switch (node.type) {
        case "comment":
          return;

        case "declaration": {
          const variable =
            readDeclaration(node);

          variables.set(
            variable.name,
            variable
          );

          addTrace(
            node.endIndex,
            lineOf(node),
            variables
          );

          return;
        }

        case "expression_statement":
          addTrace(
            node.endIndex,
            lineOf(node),
            variables
          );
          return;

        case "return_statement":
        case "break_statement":
        case "continue_statement":
          addTrace(
            node.startIndex,
            lineOf(node),
            variables
          );
          return;

        case "compound_statement":
          walkBlock(node, variables);
          return;

        case "if_statement": {
          addTrace(
            node.startIndex,
            lineOf(node),
            variables
          );

          walkBranch(
            node.childForFieldName("consequence"),
            variables
          );

          const alternative =
            node.childForFieldName("alternative");

          if (alternative) {
            const branch =
              alternative.type === "else_clause"
                ? alternative.namedChildren.find(
                    (child) =>
                      child.type !== "comment"
                  )
                : alternative;

            if (branch?.type === "if_statement") {
              // Wrap else-if to keep inserted
              // trace statements inside else.
              insert(branch.startIndex, "{\n");

              walkStatement(
                branch,
                new Map(variables)
              );

              insert(branch.endIndex, "\n}");
            } else {
              walkBranch(branch, variables);
            }
          }

          return;
        }

        case "for_statement": {
          const loopVariables =
            new Map(variables);

          const initializer =
            node.childForFieldName("initializer");

          if (initializer?.type === "declaration") {
            const variable =
              readDeclaration(initializer);

            loopVariables.set(
              variable.name,
              variable
            );
          }

          addTrace(
            node.startIndex,
            lineOf(node),
            variables
          );

          walkBranch(
            node.childForFieldName("body"),
            loopVariables
          );

          return;
        }

        case "while_statement":
        case "do_statement":
          addTrace(
            node.startIndex,
            lineOf(node),
            variables
          );

          walkBranch(
            node.childForFieldName("body"),
            variables
          );

          return;

        default:
          unsupported(
            node,
            "Unsupported statement in tracing mode."
          );
      }
    }

    let mainFound = false;

    for (const node of parsed.rootNode.namedChildren) {
      if (
        node.type === "comment" ||
        node.type === "preproc_include"
      ) {
        continue;
      }

      if (node.type !== "function_definition") {
        unsupported(
          node,
          "Only function definitions and includes are supported at file scope."
        );
      }

      const declarator =
        node.childForFieldName("declarator");

      const identifier =
        declarator?.childForFieldName("declarator");

      if (identifier?.text !== "main") {
        unsupported(
          node,
          "Custom functions are not supported in this initial tracing version."
        );
      }

      if (mainFound) {
        unsupported(
          node,
          "Only one main function is allowed."
        );
      }

      mainFound = true;

      const body =
        node.childForFieldName("body");

      if (!body) {
        unsupported(
          node,
          "Missing function body."
        );
      }

      walkBlock(body, new Map());
    }

    if (!mainFound) {
      throw new Error(
        "A main function is required."
      );
    }

    edits.sort(
      (a, b) =>
        b.position - a.position ||
        b.order - a.order
    );

    let instrumented = source;

    for (const edit of edits) {
      instrumented =
        instrumented.slice(0, edit.position) +
        edit.text +
        instrumented.slice(edit.position);
    }

    return {
      language,
      source: instrumented,
      instrumentationCount: edits.length,
    };

  } finally {
    parsed.dispose();
  }
}

