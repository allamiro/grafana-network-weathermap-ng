// Editor copy (#722). An issue number such as "(#273)" in a tooltip means
// nothing to the person reading it, and help that runs to one long sentence
// is hard to follow in a tooltip. These read the source, where the copy is.
import fs from 'fs';
import path from 'path';

const srcDir = path.join(__dirname, '..');

// Plugin source, without tests and test helpers.
const sourceFiles = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      return entry.name === 'test' ? [] : sourceFiles(full);
    }
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [full] : [];
  });

// A quoted string with "(#<number>)" in it.
const ISSUE_IN_STRING = /(['"`])((?:(?!\1)[^\\]|\\.)*?\(#\d+\)(?:(?!\1)[^\\]|\\.)*?)\1/;

test('no string the plugin shows carries an issue number', () => {
  const found: string[] = [];
  for (const file of sourceFiles(srcDir)) {
    fs.readFileSync(file, 'utf8')
      .split('\n')
      .forEach((line, i) => {
        // Comments may cite issues: only code is read.
        const code = line.replace(/^\s*(\*|\/\/|\{\/\*).*$/, '').replace(/\s\/\/\s.*$/, '');
        const match = code.match(ISSUE_IN_STRING);
        if (match) {
          found.push(`${path.relative(srcDir, file)}:${i + 1}: ${match[0]}`);
        }
      });
  }
  expect(found).toEqual([]);
});

const source = (file: string) => fs.readFileSync(path.join(__dirname, file), 'utf8');

test('the Link Name example fits its box: "e.g. VPN 1"', () => {
  expect(source('LinkForm.tsx')).toContain("placeholder={'e.g. VPN 1'}");
});

test('the Port Labels Outside Parallel Links help is short sentences', () => {
  const panelForm = source('PanelForm.tsx');
  const at = panelForm.indexOf('label="Port Labels Outside Parallel Links"');
  const help = panelForm.slice(at).match(/tooltip=\{\s*'([^']+)'/)?.[1];
  expect(help).toBeDefined();
  const sentences = help!.split(/(?<=\.)\s+/);
  expect(sentences.length).toBeGreaterThan(1);
  for (const sentence of sentences) {
    expect(sentence.split(/\s+/).length).toBeLessThanOrEqual(20);
  }
});
