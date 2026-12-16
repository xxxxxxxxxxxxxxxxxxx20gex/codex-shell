import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import ts from "typescript";
import { expect, it } from "vitest";

// Compile the documented external package, then give the host only its emitted types.
it("resolves the public plugin types from a standalone declaration without losing prop checks", () => {
  const example = readFileSync("docs/plugin-development.md", "utf8").split("```tsx")[1].split("```")[0];
  const config = ts.readConfigFile("tsconfig.json", ts.sys.readFile);
  const { options } = ts.convertCompilerOptionsFromJson(config.config.compilerOptions, process.cwd());
  function compile(entry: string, files: Record<string, string>, settings: ts.CompilerOptions) {
    const host = ts.createCompilerHost(settings);
    const read = host.readFile, exists = host.fileExists;
    host.readFile = path => files[resolve(path)] ?? read(path);
    host.fileExists = path => resolve(path) in files || exists(path);
    const program = ts.createProgram([entry], settings, host);
    let declaration = "";
    const result = program.emit(undefined, (path, text) => {
      if (path.endsWith(".d.ts")) declaration = text;
    });
    const diagnostics = [...ts.getPreEmitDiagnostics(program), ...result.diagnostics];
    expect(ts.formatDiagnostics(diagnostics, host)).toBe("");
    return declaration;
  }

  const source = resolve("notes.tsx");
  const declaration = compile(source, { [source]: example }, {
    ...options, types: [], paths: { "@xizhou/plugin-api": [resolve("src/plugins/api")] },
    noEmit: false, declaration: true, emitDeclarationOnly: true,
  });
  expect(declaration).toContain("@xizhou/plugin-api");
  const consumer = resolve("consumer.ts");
  compile(consumer, {
    [resolve("notes.d.ts")]: declaration,
    [consumer]: `
      import { notes } from "./notes";
      import { lazy } from "react";
      import type { ShellPlugin } from "./src/plugins/api";
      notes satisfies ShellPlugin;
      notes.page.Panel({ onClose() {} });
      // @ts-expect-error the public API must not degrade to any
      notes.page.Panel({ notValid: true });
      const load = async () => ({ default: notes.page.Panel });
      const page = { ...notes.page, Panel: { load } };
      ({ ...notes, page }) satisfies ShellPlugin;
      // @ts-expect-error a shared React.lazy instance would cache a failed attempt
      ({ ...notes, page: { ...page, Panel: lazy(load) } }) satisfies ShellPlugin;
    `,
  }, { ...options, types: [], skipLibCheck: false });
}, 20000);
