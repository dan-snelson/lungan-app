// The site's checks (plans/public-site.md, "Checks", in the Lungan repository). No dependencies.
//
//   node scripts/check-site.mjs     prints every problem and exits 1 if there is one
//   node --test scripts/check-site.test.mjs    runs the tests, which use these checks
//
// The exact strings below are copied from the Lungan repository: the risk lines from
// plans/build-lungan.md and the usage strings from project.yml. When the Lungan repository is
// next to this one (../Lungan), the checks also confirm that those sources still say the same,
// and that templates/ matches LunganCore/Templates byte for byte.

import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const RISK_LINES = [
  'Paper keeps your place even if the device fails.',
  'The scroll keeps moving if you ad-lib or pause.',
  'If the app loses the words, it stays on the last good line until you move it.',
];

export const USAGE_STRINGS = [
  'Lungan uses the microphone to follow along in your script. Audio stays on this device.',
  'Lungan turns your voice into text on this device to keep your place. What you say is not saved.',
];

const ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘',
  rdquo: '”', ldquo: '“', hellip: '…', mdash: '—', ndash: '–', rarr: '→', middot: '·',
  copy: '©', trade: '™',
};

export function decodeEntities(text) {
  return text.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (match, name) => {
    if (name[0] === '#') {
      const code = name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
      return String.fromCodePoint(code);
    }
    return ENTITIES[name.toLowerCase()] ?? match;
  });
}

/** The visible text of an HTML fragment, with entities decoded and white space collapsed. */
export function textOf(html) {
  return decodeEntities(html.replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim();
}

/** The value of one attribute in a tag, or undefined. */
export function attr(tag, name) {
  const match = tag.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'));
  if (!match) return undefined;
  return match[1] ?? match[2] ?? match[3];
}

/** The text of every element whose class list holds `className`. */
export function textsWithClass(html, className) {
  // Each opening tag is looked at on its own, so an element inside another one is found too. The
  // text runs to the first closing tag of the same name, which is enough for p, li, and span.
  const texts = [];
  for (const match of html.matchAll(/<([a-z][a-z0-9]*)\b[^>]*>/gi)) {
    const classes = (attr(match[0], 'class') ?? '').split(/\s+/);
    if (!classes.includes(className)) continue;
    const start = match.index + match[0].length;
    const end = html.toLowerCase().indexOf(`</${match[1].toLowerCase()}>`, start);
    texts.push(textOf(end === -1 ? html.slice(start) : html.slice(start, end)));
  }
  return texts;
}

/** Width and height from a PNG's IHDR chunk, or undefined when the file is not a PNG. */
export function pngSize(file) {
  const bytes = readFileSync(file);
  const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (bytes.length < 24 || signature.some((b, i) => bytes[i] !== b)) return undefined;
  if (bytes.toString('ascii', 12, 16) !== 'IHDR') return undefined;
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

function ids(html) {
  return new Set([...html.matchAll(/\sid\s*=\s*"([^"]*)"/gi)].map((m) => m[1]));
}

function isExternal(url) {
  return /^([a-z][a-z0-9+.-]*:|\/\/)/i.test(url);
}

/** The Lungan repository next to `root`, or undefined. */
export function findAppRepo(root) {
  for (const name of ['Lungan', 'lungan']) {
    const dir = path.resolve(root, '..', name);
    if (existsSync(path.join(dir, 'LunganCore', 'Templates'))) return dir;
  }
  return undefined;
}

/**
 * Runs every check on the site in `root`. `appRepo` is the Lungan repository, or null to skip the
 * comparisons with it; by default it is looked for next to `root`.
 * Returns `{ problems, notes }`: each problem is a string that names the file.
 */
export function checkSite(root, { appRepo } = {}) {
  const problems = [];
  const notes = [];
  if (appRepo === undefined) appRepo = findAppRepo(root);

  for (const required of ['index.html', 'privacy.html']) {
    if (!existsSync(path.join(root, required))) problems.push(`${required}: missing (the app links to it)`);
  }

  const pages = readdirSync(root).filter((name) => name.endsWith('.html')).sort();
  const pageIds = new Map();
  const sources = new Map();
  for (const name of pages) {
    const html = readFileSync(path.join(root, name), 'utf8');
    sources.set(name, html);
    pageIds.set(name, ids(html));
  }

  for (const [name, html] of sources) {
    // Shared layout.
    const header = html.match(/<header\b[^>]*>([\s\S]*?)<\/header>/i);
    if (!header) problems.push(`${name}: no <header>`);
    else {
      if (!/<nav\b/i.test(header[1])) problems.push(`${name}: the header has no <nav>`);
      if (!/<a\b[^>]*class="brand"[^>]*href="index\.html"|<a\b[^>]*href="index\.html"[^>]*class="brand"/i.test(header[1])) {
        problems.push(`${name}: the header has no brand link to index.html`);
      }
    }
    if (!/<footer\b[^>]*>[\s\S]*?<\/footer>/i.test(html)) problems.push(`${name}: no <footer>`);

    // Words the site must never use.
    if (/recording/i.test(html)) problems.push(`${name}: contains "recording"`);

    // Local links and anchors.
    for (const match of html.matchAll(/<[a-z][^>]*\s(href|src|srcset)\s*=\s*"([^"]*)"/gi)) {
      const values = match[1].toLowerCase() === 'srcset'
        ? match[2].split(',').map((part) => part.trim().split(/\s+/)[0])
        : [match[2]];
      for (const value of values) {
        if (!value || isExternal(value)) continue;
        const [beforeHash, hash] = value.split('#');
        const target = decodeURIComponent(beforeHash.split('?')[0]);
        const targetName = target === '' ? name : path.posix.normalize(target);
        if (target !== '' && !existsSync(path.join(root, targetName))) {
          problems.push(`${name}: ${match[1]}="${value}" points at a file that does not exist`);
          continue;
        }
        if (hash !== undefined && hash !== '') {
          const anchors = pageIds.get(targetName);
          if (!anchors) problems.push(`${name}: ${match[1]}="${value}" has an anchor on a file that is not a page`);
          else if (!anchors.has(hash)) problems.push(`${name}: ${match[1]}="${value}" points at #${hash}, which is not on ${targetName}`);
        }
      }
    }

    // Images: alt, size, and the true size of web screenshots.
    for (const match of html.matchAll(/<img\b[^>]*>/gi)) {
      const tag = match[0];
      const src = attr(tag, 'src') ?? '(no src)';
      if (attr(tag, 'alt') === undefined) problems.push(`${name}: <img src="${src}"> has no alt`);
      const width = attr(tag, 'width');
      const height = attr(tag, 'height');
      if (width === undefined || height === undefined) problems.push(`${name}: <img src="${src}"> has no width and height`);
    }
    const sized = [];
    for (const picture of html.matchAll(/<picture\b[^>]*>([\s\S]*?)<\/picture>/gi)) {
      const img = picture[1].match(/<img\b[^>]*>/i);
      if (!img) continue;
      for (const source of picture[1].matchAll(/<source\b[^>]*>/gi)) {
        for (const part of (attr(source[0], 'srcset') ?? '').split(',')) {
          sized.push({ src: part.trim().split(/\s+/)[0], width: attr(img[0], 'width'), height: attr(img[0], 'height') });
        }
      }
    }
    for (const match of html.matchAll(/<img\b[^>]*>/gi)) {
      sized.push({ src: attr(match[0], 'src'), width: attr(match[0], 'width'), height: attr(match[0], 'height') });
    }
    for (const { src, width, height } of sized) {
      if (!src || !decodeURIComponent(src).startsWith('screenshots/web/')) continue;
      const file = path.join(root, decodeURIComponent(src));
      if (!existsSync(file)) continue; // reported as a broken link above
      const size = pngSize(file);
      if (!size) problems.push(`${name}: ${src} is not a PNG`);
      else if (String(size.width) !== width || String(size.height) !== height) {
        problems.push(`${name}: ${src} is ${size.width} x ${size.height}, but the page says ${width} x ${height}`);
      }
    }

    // Pages load the smaller copies in screenshots/web/, never the store screenshots.
    for (const match of html.matchAll(/<(?:img|source)\b[^>]*>/gi)) {
      const values = [attr(match[0], 'src'), ...(attr(match[0], 'srcset') ?? '').split(',').map((part) => part.trim().split(/\s+/)[0])];
      for (const value of values) {
        if (!value || isExternal(value)) continue;
        const target = path.posix.normalize(decodeURIComponent(value.split(/[?#]/)[0]));
        if (target.startsWith('screenshots/') && !target.startsWith('screenshots/web/')) {
          problems.push(`${name}: ${value} is a store screenshot; load its copy in screenshots/web/`);
        }
      }
    }

    // A dark-mode source must be another picture than its img, or dark mode shows the light one.
    for (const picture of html.matchAll(/<picture\b[^>]*>([\s\S]*?)<\/picture>/gi)) {
      const img = picture[1].match(/<img\b[^>]*>/i);
      const src = img && attr(img[0], 'src');
      if (!src || isExternal(src)) continue;
      const imgFile = path.join(root, decodeURIComponent(src));
      if (!existsSync(imgFile)) continue; // reported as a broken link above
      const imgBytes = readFileSync(imgFile);
      for (const source of picture[1].matchAll(/<source\b[^>]*>/gi)) {
        for (const part of (attr(source[0], 'srcset') ?? '').split(',')) {
          const value = part.trim().split(/\s+/)[0];
          if (!value || isExternal(value) || value === src) continue;
          const file = path.join(root, decodeURIComponent(value));
          if (existsSync(file) && readFileSync(file).equals(imgBytes)) {
            problems.push(`${name}: ${value} is the same image as ${src}, so dark mode shows the light picture`);
          }
        }
      }
    }
  }

  // The risk lines, word for word.
  if (sources.has('index.html')) {
    const found = textsWithClass(sources.get('index.html'), 'risk');
    for (const line of RISK_LINES) {
      if (!found.includes(line)) problems.push(`index.html: the risk line "${line}" is missing or differs`);
    }
    for (const text of found) {
      if (!RISK_LINES.includes(text)) problems.push(`index.html: "${text}" is marked as a risk line but is not one of the spec's`);
    }
  }

  // The usage strings, word for word.
  if (sources.has('privacy.html')) {
    const found = textsWithClass(sources.get('privacy.html'), 'usage');
    for (const line of USAGE_STRINGS) {
      if (!found.includes(line)) problems.push(`privacy.html: the usage string "${line}" is missing or differs`);
    }
    for (const text of found) {
      if (!USAGE_STRINGS.includes(text)) problems.push(`privacy.html: "${text}" is marked as a usage string but is not one of project.yml's`);
    }
  }

  // The Lungan repository: the sources of the strings above, and the templates.
  if (!appRepo) {
    notes.push('The Lungan repository is not next to this one, so templates/ and the exact strings were not compared with it.');
  } else {
    const spec = path.join(appRepo, 'plans', 'build-lungan.md');
    if (existsSync(spec)) {
      const text = readFileSync(spec, 'utf8');
      for (const line of RISK_LINES) {
        if (!text.includes(line)) problems.push(`check-site.mjs: the risk line "${line}" is no longer in plans/build-lungan.md`);
      }
    }
    const project = path.join(appRepo, 'project.yml');
    if (existsSync(project)) {
      const text = readFileSync(project, 'utf8');
      for (const line of USAGE_STRINGS) {
        if (!text.includes(`"${line}"`)) problems.push(`check-site.mjs: the usage string "${line}" is no longer in project.yml`);
      }
    }
    const appTemplates = path.join(appRepo, 'LunganCore', 'Templates');
    const siteTemplates = path.join(root, 'templates');
    const appFiles = readdirSync(appTemplates).filter((f) => !f.startsWith('.') && statSync(path.join(appTemplates, f)).isFile());
    const siteFiles = existsSync(siteTemplates)
      ? readdirSync(siteTemplates).filter((f) => !f.startsWith('.') && statSync(path.join(siteTemplates, f)).isFile())
      : [];
    for (const file of appFiles) {
      if (!siteFiles.includes(file)) problems.push(`templates/${file}: missing (it is in LunganCore/Templates)`);
      else if (!readFileSync(path.join(appTemplates, file)).equals(readFileSync(path.join(siteTemplates, file)))) {
        problems.push(`templates/${file}: differs from LunganCore/Templates/${file}`);
      }
    }
    for (const file of siteFiles) {
      if (!appFiles.includes(file)) problems.push(`templates/${file}: not in LunganCore/Templates`);
    }
  }

  return { problems, notes };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const { problems, notes } = checkSite(root);
  for (const note of notes) console.log(`note: ${note}`);
  for (const problem of problems) console.error(problem);
  if (problems.length) process.exit(1);
  console.log('The site checks passed.');
}
