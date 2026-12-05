import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve, relative } from "node:path";
import ts from "typescript";
import { expect, it } from "vitest";

it("los módulos del servidor no tienen dependencias circulares de ejecución", () => {
  const root = resolve("apps/web/src");
  const walk = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(join(dir, e.name)) : e.name.endsWith(".ts") ? [join(dir, e.name)] : []);
  const files = walk(root), known = new Set(files), graph = new Map<string, string[]>();
  for (const file of files) {
    const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true), dependencies: string[] = [];
    for (const node of source.statements) {
      if (!ts.isImportDeclaration(node) && !ts.isExportDeclaration(node)) continue;
      if (!node.moduleSpecifier || !ts.isStringLiteral(node.moduleSpecifier)) continue;
      if (ts.isImportDeclaration(node) && (node.importClause?.isTypeOnly || node.importClause?.namedBindings && ts.isNamedImports(node.importClause.namedBindings) && !node.importClause.name && node.importClause.namedBindings.elements.every(e => e.isTypeOnly))) continue;
      if (ts.isExportDeclaration(node) && node.isTypeOnly) continue;
      const spec = node.moduleSpecifier.text;
      const base = spec.startsWith("@/") ? join(root, spec.slice(2)) : spec.startsWith(".") ? resolve(dirname(file), spec) : null;
      const dependency = base && [base, `${base}.ts`, join(base, "index.ts")].find(p => known.has(p));
      if (dependency) dependencies.push(dependency);
    }
    graph.set(file, dependencies);
  }
  const done = new Set<string>(), stack: string[] = [], cycles: string[] = [];
  function visit(file: string) {
    if (stack.includes(file)) { cycles.push([...stack.slice(stack.indexOf(file)), file].map(f => relative(root, f)).join(" → ")); return; }
    if (done.has(file)) return;
    stack.push(file); (graph.get(file) ?? []).forEach(visit); stack.pop(); done.add(file);
  }
  files.forEach(visit);
  expect(cycles).toEqual([]);
});
