// Tests for check-site.mjs: one good fixture site, one fault at a time, and the real site.
// Run with: node --test scripts/check-site.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkSite, RISK_LINES, USAGE_STRINGS, pngSize, textOf, textsWithClass } from './check-site.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function png(width, height, last = 0) {
  const bytes = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(bytes, 0);
  bytes.writeUInt32BE(13, 8);
  bytes.write('IHDR', 12, 'ascii');
  bytes.writeUInt32BE(width, 16);
  bytes.writeUInt32BE(height, 20);
  bytes[32] = last; // a different last byte makes a different picture of the same size
  return bytes;
}

function layout(body) {
  return `<!doctype html><html lang="en"><head><title>Lungan</title></head><body>
<header><a class="brand" href="index.html"><img src="images/icon.png" alt="" width="32" height="32">Lungan</a>
<nav><a href="support.html">Support</a><a href="privacy.html">Privacy</a></nav></header>
<main>${body}</main>
<footer><p><a href="index.html">Home</a></p></footer></body></html>`;
}

const GOOD_INDEX = `<h1 id="top">Lungan</h1>
${RISK_LINES.map((line) => `<p class="risk"><strong>${line.replace("'", '&rsquo;')}</strong></p>`).join('\n')}
<p><a href="privacy.html#usage-data">Usage</a> <a href="#top">Top</a></p>
<picture><source srcset="screenshots/web/mac/01-dark.png" media="(prefers-color-scheme: dark)">
<img src="screenshots/web/mac/01.png" alt="The library" width="1200" height="750"></picture>`;

const GOOD_PRIVACY = `<h2 id="usage-data">Usage Data</h2>
<ul>${USAGE_STRINGS.map((line) => `<li class="usage">${line}</li>`).join('')}</ul>`;

/** A small site that passes every check, with `changes` written over it ({ file: contents | null }). */
function makeSite(changes = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'lungan-site-'));
  const site = path.join(dir, 'lungan-app');
  const files = {
    'index.html': layout(GOOD_INDEX),
    'privacy.html': layout(GOOD_PRIVACY),
    'support.html': layout('<h1 id="support">Support</h1>'),
    'images/icon.png': png(128, 128),
    'screenshots/web/mac/01.png': png(1200, 750),
    'screenshots/web/mac/01-dark.png': png(1200, 750, 1),
    ...changes,
  };
  for (const [name, contents] of Object.entries(files)) {
    if (contents === null) continue;
    mkdirSync(path.dirname(path.join(site, name)), { recursive: true });
    writeFileSync(path.join(site, name), contents);
  }
  return { dir, site };
}

/** A fake Lungan repository next to the site. */
function makeAppRepo(dir, { templates = { 'A.txt': 'a' }, spec, project } = {}) {
  const app = path.join(dir, 'Lungan');
  mkdirSync(path.join(app, 'LunganCore', 'Templates'), { recursive: true });
  mkdirSync(path.join(app, 'plans'), { recursive: true });
  for (const [name, contents] of Object.entries(templates)) writeFileSync(path.join(app, 'LunganCore', 'Templates', name), contents);
  writeFileSync(path.join(app, 'plans', 'build-lungan.md'), spec ?? RISK_LINES.map((l) => `- ${l}`).join('\n'));
  writeFileSync(path.join(app, 'project.yml'), project ?? USAGE_STRINGS.map((l, i) => `KEY${i}: "${l}"`).join('\n'));
  return app;
}

function problemsFor(changes, options = { appRepo: null }) {
  const { dir, site } = makeSite(changes);
  try {
    return checkSite(site, options).problems;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function assertOneProblem(problems, pattern) {
  assert.equal(problems.length, 1, `expected one problem, got:\n${problems.join('\n')}`);
  assert.match(problems[0], pattern);
}

test('the good fixture site passes', () => {
  assert.deepEqual(problemsFor({}), []);
});

test('a link to a missing file fails', () => {
  assertOneProblem(problemsFor({ 'support.html': layout('<a href="missing.html">x</a>') }), /support\.html: href="missing\.html" points at a file that does not exist/);
});

test('a missing image fails', () => {
  assertOneProblem(problemsFor({ 'support.html': layout('<img src="images/none.png" alt="" width="1" height="1">') }), /src="images\/none\.png" points at a file that does not exist/);
});

test('an anchor that is not on the page fails, on this page and another', () => {
  assertOneProblem(problemsFor({ 'support.html': layout('<a href="#nowhere">x</a>') }), /#nowhere, which is not on support\.html/);
  assertOneProblem(problemsFor({ 'support.html': layout('<a href="privacy.html#nowhere">x</a>') }), /#nowhere, which is not on privacy\.html/);
});

test('a percent-encoded link to a file with a space passes', () => {
  assert.deepEqual(problemsFor({
    'support.html': layout('<a href="templates/Lungan%20Template.txt" download>t</a>'),
    'templates/Lungan Template.txt': 'x',
  }), []);
});

test('external links are not checked', () => {
  assert.deepEqual(problemsFor({ 'support.html': layout('<a href="https://example.com/x#y">x</a> <a href="mailto:a@b.c">m</a>') }), []);
});

test('an image without alt fails', () => {
  assertOneProblem(problemsFor({ 'support.html': layout('<img src="images/icon.png" width="32" height="32">') }), /has no alt/);
});

test('an image without width and height fails', () => {
  assertOneProblem(problemsFor({ 'support.html': layout('<img src="images/icon.png" alt="">') }), /has no width and height/);
});

test('a page without the header, nav, brand link, or footer fails', () => {
  const page = '<!doctype html><html><body><main>x</main></body></html>';
  const problems = problemsFor({ 'support.html': page });
  assert.ok(problems.some((p) => /support\.html: no <header>/.test(p)), problems.join('\n'));
  assert.ok(problems.some((p) => /support\.html: no <footer>/.test(p)), problems.join('\n'));
  assertOneProblem(problemsFor({ 'support.html': layout('x').replace(/<nav>[\s\S]*?<\/nav>/, '') }), /the header has no <nav>/);
  assertOneProblem(problemsFor({ 'support.html': layout('x').replace('class="brand" ', '') }), /no brand link to index\.html/);
});

test('a missing index.html or privacy.html fails', () => {
  const noIndex = problemsFor({ 'index.html': null });
  assert.ok(noIndex.some((p) => /^index\.html: missing/.test(p)), noIndex.join('\n'));
  const noPrivacy = problemsFor({ 'privacy.html': null, 'index.html': layout(GOOD_INDEX.replace('privacy.html#usage-data', '#top')) });
  assert.ok(noPrivacy.some((p) => /^privacy\.html: missing/.test(p)), noPrivacy.join('\n'));
});

test('the word recording fails in any case', () => {
  assertOneProblem(problemsFor({ 'support.html': layout('No Recording here.') }), /support\.html: contains "recording"/);
  assertOneProblem(problemsFor({ 'support.html': layout('<img src="images/icon.png" alt="RECORDING" width="32" height="32">') }), /contains "recording"/);
});

test('a risk line that differs by a character fails', () => {
  const changed = GOOD_INDEX.replace('even if the device fails.', 'even if the device fails!');
  const problems = problemsFor({ 'index.html': layout(changed) });
  assert.equal(problems.length, 2, problems.join('\n'));
  assert.match(problems[0], /the risk line "Paper keeps your place even if the device fails\." is missing or differs/);
  assert.match(problems[1], /is marked as a risk line but is not one of the spec's/);
});

test('a missing risk line fails', () => {
  const missing = GOOD_INDEX.replace(/<p class="risk"><strong>The scroll[^<]*<\/strong><\/p>/, '');
  assertOneProblem(problemsFor({ 'index.html': layout(missing) }), /"The scroll keeps moving if you ad-lib or pause\." is missing or differs/);
});

test('a usage string that differs by a character fails', () => {
  const changed = GOOD_PRIVACY.replace('Audio stays on this device.', 'Audio stays on this device');
  const problems = problemsFor({ 'privacy.html': layout(changed) });
  assert.equal(problems.length, 2, problems.join('\n'));
  assert.match(problems[0], /privacy\.html: the usage string "Lungan uses the microphone/);
});

test('a web screenshot whose pixels differ from its attributes fails', () => {
  assertOneProblem(problemsFor({ 'screenshots/web/mac/01.png': png(1440, 900) }), /01\.png is 1440 x 900, but the page says 1200 x 750/);
});

test('a dark-mode source whose pixels differ from its img fails', () => {
  assertOneProblem(problemsFor({ 'screenshots/web/mac/01-dark.png': png(1200, 751) }), /01-dark\.png is 1200 x 751, but the page says 1200 x 750/);
});

test('a dark-mode source that is the same image as its img fails', () => {
  assertOneProblem(problemsFor({ 'screenshots/web/mac/01-dark.png': png(1200, 750) }), /01-dark\.png is the same image as screenshots\/web\/mac\/01\.png/);
});

test('a store screenshot loaded by a page fails, in src and in srcset', () => {
  assertOneProblem(problemsFor({
    'support.html': layout('<img src="screenshots/mac/01.png" alt="" width="1440" height="900">'),
    'screenshots/mac/01.png': png(1440, 900),
  }), /support\.html: screenshots\/mac\/01\.png is a store screenshot/);
  assertOneProblem(problemsFor({
    'index.html': layout(GOOD_INDEX.replace('srcset="screenshots/web/mac/01-dark.png"', 'srcset="screenshots/mac/01-dark.png"')),
    'screenshots/mac/01-dark.png': png(2560, 1600),
  }), /index\.html: screenshots\/mac\/01-dark\.png is a store screenshot/);
});

test('a link to a store screenshot is not a page loading it', () => {
  assert.deepEqual(problemsFor({
    'support.html': layout('<a href="screenshots/mac/01.png">Full size</a>'),
    'screenshots/mac/01.png': png(1440, 900),
  }), []);
});

test('a web screenshot that is not a PNG fails', () => {
  assertOneProblem(problemsFor({ 'screenshots/web/mac/01.png': 'not a png' }), /01\.png is not a PNG/);
});

test('templates are compared with the Lungan repository next to the site', () => {
  const { dir, site } = makeSite({ 'templates/A.txt': 'a', 'templates/B.txt': 'b' });
  try {
    makeAppRepo(dir, { templates: { 'A.txt': 'a', 'B.txt': 'B', 'C.txt': 'c' } });
    const { problems, notes } = checkSite(site);
    assert.deepEqual(notes, []);
    assert.deepEqual(problems, [
      'templates/B.txt: differs from LunganCore/Templates/B.txt',
      'templates/C.txt: missing (it is in LunganCore/Templates)',
    ]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a template that is not in the Lungan repository fails', () => {
  const { dir, site } = makeSite({ 'templates/A.txt': 'a', 'templates/Old.txt': 'o' });
  try {
    makeAppRepo(dir);
    assert.deepEqual(checkSite(site).problems, ['templates/Old.txt: not in LunganCore/Templates']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a risk line or usage string that changed in the Lungan repository fails', () => {
  const { dir, site } = makeSite({ 'templates/A.txt': 'a' });
  try {
    makeAppRepo(dir, { spec: 'nothing here', project: 'nothing here' });
    const { problems } = checkSite(site);
    assert.equal(problems.length, RISK_LINES.length + USAGE_STRINGS.length, problems.join('\n'));
    assert.ok(problems.every((p) => /no longer in (plans\/build-lungan\.md|project\.yml)/.test(p)), problems.join('\n'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('without the Lungan repository the comparison is skipped with a note', () => {
  const { dir, site } = makeSite();
  try {
    const { problems, notes } = checkSite(site);
    assert.deepEqual(problems, []);
    assert.equal(notes.length, 1);
    assert.match(notes[0], /not next to this one/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('helpers: entities, nested elements, and PNG headers', () => {
  assert.equal(textOf('<strong>A&rsquo;s &amp; B&#8230;</strong>\n  C'), 'A’s & B… C');
  assert.deepEqual(textsWithClass('<ul><li class="x y">one</li><li>two</li><li class="y">three</li></ul>', 'y'), ['one', 'three']);
  const { dir } = makeSite();
  try {
    const file = path.join(dir, 'p.png');
    writeFileSync(file, png(460, 1000));
    assert.deepEqual(pngSize(file), { width: 460, height: 1000 });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the real site passes', (t) => {
  const { problems, notes } = checkSite(REPO);
  for (const note of notes) t.diagnostic(note);
  assert.deepEqual(problems, []);
});
