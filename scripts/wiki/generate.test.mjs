//
//  generate.test.mjs
//  Tests for generate.mjs. Run with:  node --test scripts/wiki/
//
//  The fixture (fixtures/HelpView.sample.swift) is a small HelpView that uses every helper the
//  generator reads, Swift string escapes, a multi-line literal, inline Markdown, and AppLinks.
//  The expected Markdown below is exact.
//

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as G from './generate.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixturePath = path.join(here, 'fixtures', 'HelpView.sample.swift');
const fixture = fs.readFileSync(fixturePath, 'utf8');

const SITE = 'https://dan-snelson.github.io/lungan-app/';
const DISCUSSIONS = 'https://github.com/dan-snelson/lungan-app/discussions';

const expected = {
	'Home.md': [
		'## What it is',
		'',
		'A *tool* for "quotable" speeches.',
		'',
		'## Help',
		'',
		'- [Getting a speech in](Getting-A-Speech-In)',
		'- [iCloud Sync](iCloud-Sync)',
		'',
		'## Links',
		'',
		`- [Lungan web site](${SITE})`,
		`- [Support](${SITE}support.html)`,
		'',
		'Read the [Privacy Policy](https://example.com/privacy.html).',
		'',
		'[Lungan](https://example.com/) on GitHub.com',
		'',
	].join('\n'),
	'Getting-A-Speech-In.md': [
		'## Import',
		'',
		'1. Tap + (on a Mac, the **+** button).',
		'2. Save.',
		'',
		'- See [the site](https://example.com/) — it’s free.',
		'- A back\\slash and a tab:\there.',
		'',
		'<!-- -->',
		'',
		'- A second list right after the first.',
		'- \\+ and - change the text size.',
		'',
		'## Short form',
		'',
		'One paragraph only.',
		'',
		'## Details',
		'',
		'### What gets filled in',
		'',
		'First line of a multi-line literal,',
		'second line joined to this one.',
		'',
		'> **Note:** Never changes the schedule.',
		'',
	].join('\n'),
	'iCloud-Sync.md': 'Speeches sync through iCloud.\n',
	'_Sidebar.md': [
		'- [Home](Home)',
		'- [Getting a speech in](Getting-A-Speech-In)',
		'- [iCloud Sync](iCloud-Sync)',
		`- [Discussions](${DISCUSSIONS})`,
		'',
	].join('\n'),
	'_Footer.md': `Generated from the app's in-app Help. Do not edit on GitHub. [Lungan web site](${SITE}) · [Discussions](${DISCUSSIONS})\n`,
};

test('fixture generates the exact Markdown for every page', () => {
	const files = G.generate(fixture);
	assert.deepEqual(Object.keys(files).sort(), Object.keys(expected).sort());
	for (const [name, content] of Object.entries(expected)) assert.equal(files[name], content, name);
});

/** Replace one line of the fixture and expect generation to fail on that line. */
function withLine(find, replace) {
	assert.ok(fixture.includes(find), `fixture contains ${find}`);
	return fixture.replace(find, replace);
}
const lineOf = (source, text) => source.split('\n').findIndex((l) => l.includes(text)) + 1;

test('an unknown helper fails and names the line', () => {
	const source = withLine('note("Never changes the schedule.")', 'callout("Never changes the schedule.")');
	assert.throws(() => G.generate(source), (error) => {
		assert.ok(error instanceof G.GenerateError);
		assert.equal(error.line, lineOf(source, 'callout('));
		assert.match(error.message, /unknown helper or view "callout"/);
		return true;
	});
});

test('string interpolation in Help content fails', () => {
	const source = withLine('"Save.",', '"Save \\(count).",');
	assert.throws(() => G.generate(source), /line \d+: string interpolation/);
});

test('linkingTo must name an address in AppLinks', () => {
	const source = withLine('linkingTo: AppLinks.website)', 'linkingTo: AppLinks.support)');
	assert.throws(() => G.generate(source), /line \d+: AppLinks\.support not found/);
	assert.throws(() => G.generate(withLine('AppLinks.website)', 'website)')), /linkingTo must be AppLinks/);
	assert.throws(() => G.generate(withLine('[Lungan](website)', 'Lungan')), /has no Markdown link/);
});

test('ForEach fails', () => {
	const source = withLine('Divider()', 'ForEach(items, id: \\.self) { item in Text(item) }');
	assert.throws(() => G.generate(source), /unknown helper or view "ForEach"/);
});

test('#if around Help content fails', () => {
	const source = withLine('                    Divider()', '                    #if os(macOS)\n                    Divider()\n                    #endif');
	assert.throws(() => G.generate(source), /conditional compilation/);
});

test('helpers outside a section fail', () => {
	const source = withLine('paragraph("[Lungan]', 'subhead("Stray")\n                paragraph("[Lungan]');
	assert.throws(() => G.generate(source), /subhead outside a section/);
});

test('page names', () => {
	assert.equal(G.pageName('Getting a speech in'), 'Getting-A-Speech-In');
	assert.equal(G.pageName('iCloud Sync'), 'iCloud-Sync');
	assert.equal(G.pageName('Settings and iCloud'), 'Settings-And-iCloud');
});

test('main writes the pages, replaces old ones, and writes nothing on failure', () => {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wiki-generate-'));
	try {
		const out = path.join(dir, 'wiki');
		fs.mkdirSync(out);
		fs.writeFileSync(path.join(out, 'Old-Page.md'), 'stale\n');
		const args = ['--source', fixturePath, '--out', out];
		const log = console.log;
		console.log = () => {};
		try {
			G.main(args);
		} finally {
			console.log = log;
		}
		const expectedFiles = Object.keys(expected).sort();
		assert.deepEqual(fs.readdirSync(out).sort(), expectedFiles);
		assert.equal(fs.readFileSync(path.join(out, 'Home.md'), 'utf8'), expected['Home.md']);

		const broken = path.join(dir, 'Broken.swift');
		fs.writeFileSync(broken, withLine('note("Never changes the schedule.")', 'callout("x")'));
		assert.throws(() => G.main(['--source', broken, '--out', out]), /Broken\.swift: line \d+: unknown helper/);
		assert.deepEqual(fs.readdirSync(out).sort(), expectedFiles);
	} finally {
		fs.rmSync(dir, { recursive: true, force: true });
	}
});
