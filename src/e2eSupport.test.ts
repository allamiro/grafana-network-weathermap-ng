// Every Playwright spec must take `test` from tests/support.ts (#558). Its page
// fixture starts each test on a blank page, which keeps Grafana's chunk-error
// redirect from hijacking the test's first navigation in Firefox and WebKit.
// A spec that imports plugin-e2e's `test` directly passes in Chromium and
// fails in the other two: tests/sliders.spec.ts did, until this check.
import fs from 'fs';
import path from 'path';
import ts from 'typescript';

const testsDir = path.join(__dirname, '..', 'tests');

const specFiles = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      return specFiles(full);
    }
    return entry.name.endsWith('.spec.ts') ? [full] : [];
  });

/** The module each import of the name `test` comes from. */
const testImports = (file: string) => {
  const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest);
  return source.statements.filter(ts.isImportDeclaration).flatMap((decl) => {
    const bindings = decl.importClause?.namedBindings;
    const named = bindings && ts.isNamedImports(bindings) ? bindings.elements : [];
    // `import { test }` and `import { test as t }` both take the module's test.
    const importsTest = named.some((el) => (el.propertyName ?? el.name).text === 'test');
    return importsTest ? [(decl.moduleSpecifier as ts.StringLiteral).text] : [];
  });
};

const specs = specFiles(testsDir);

test('there are specs to check', () => {
  expect(specs.length).toBeGreaterThan(0);
});

test.each(specs.map((file) => [path.relative(testsDir, file), file]))('%s takes test from ./support', (_, file) => {
  const support = path.relative(path.dirname(file), path.join(testsDir, 'support'));
  const expected = support.startsWith('.') ? support : `./${support}`;
  expect(testImports(file)).toEqual([expected]);
});
