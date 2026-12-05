/**
 * Live preview for HTML/CSS/JS workspaces.
 *
 * Builds one self-contained HTML document from a workspace's .html file by inlining the local
 * stylesheets (<link rel="stylesheet" href="...">) and scripts (<script src="...">) it references,
 * using each file's current content. The result is rendered by ExecutionPanel in
 * <iframe sandbox="allow-scripts ..."> via srcdoc, so the page gets an opaque origin and can't
 * touch this app's cookies, storage or tokens. A small bridge forwards the page's console output
 * and uncaught errors to the console panel.
 */

export const PREVIEW_MESSAGE_SOURCE = 'collabcode-preview';

const HTML_EXT = /\.html?$/i;

export function isHtmlFile(file) {
  return file?.type === 'file' && (file.language === 'html' || HTML_EXT.test(file.name || ''));
}

function isExternal(url) {
  return /^([a-z][a-z0-9+.-]*:|\/\/|#)/i.test(url.trim());
}

/** Full path of every file ("src/app.js"), following parentId through folders. */
export function buildPathIndex(files) {
  const byId = new Map(files.map((f) => [String(f.id || f._id), f]));
  const pathOf = new Map();
  const resolve = (file, depth = 0) => {
    const id = String(file.id || file._id);
    if (pathOf.has(id)) return pathOf.get(id);
    const parent = file.parentId ? byId.get(String(file.parentId)) : null;
    const path = parent && depth < 50 ? `${resolve(parent, depth + 1)}/${file.name}` : file.name;
    pathOf.set(id, path);
    return path;
  };
  files.forEach((f) => resolve(f));
  const byPath = new Map();
  files.forEach((f) => byPath.set(pathOf.get(String(f.id || f._id)), f));
  return { pathOf: (file) => pathOf.get(String(file.id || file._id)), byPath };
}

/** Resolves an href like "../css/site.css" against the folder of `fromPath`. */
function resolveRelative(fromPath, href) {
  const clean = href.split(/[?#]/)[0];
  const parts = clean.startsWith('/') ? [] : fromPath.split('/').slice(0, -1);
  for (const segment of clean.split('/')) {
    if (!segment || segment === '.') continue;
    if (segment === '..') parts.pop();
    else parts.push(decodeURIComponent(segment));
  }
  return parts.join('/');
}

/** Local files an HTML document links to, as workspace paths. */
export function referencedPaths(htmlPath, html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const refs = [];
  doc.querySelectorAll('link[rel~="stylesheet"][href], script[src]').forEach((el) => {
    const url = el.getAttribute('href') ?? el.getAttribute('src');
    if (url && !isExternal(url)) refs.push(resolveRelative(htmlPath, url));
  });
  return refs;
}

// Runs first inside the preview: forwards console output and uncaught errors to the app.
const BRIDGE = `(function () {
  var SOURCE = '${PREVIEW_MESSAGE_SOURCE}';
  function fmt(v) {
    if (typeof v === 'string') return v;
    if (v instanceof Error) return v.stack || (v.name + ': ' + v.message);
    try { return JSON.stringify(v, null, typeof v === 'object' && v ? 2 : undefined) ?? String(v); }
    catch (e) { return String(v); }
  }
  function send(stream, args) {
    try {
      parent.postMessage({ source: SOURCE, stream: stream, text: Array.prototype.map.call(args, fmt).join(' ') + '\\n' }, '*');
    } catch (e) {}
  }
  ['log', 'info', 'debug'].forEach(function (k) {
    var orig = console[k];
    console[k] = function () { send('stdout', arguments); return orig && orig.apply(console, arguments); };
  });
  ['warn', 'error'].forEach(function (k) {
    var orig = console[k];
    console[k] = function () { send('stderr', arguments); return orig && orig.apply(console, arguments); };
  });
  window.addEventListener('error', function (e) {
    // The stack uses each script's own line numbers (via sourceURL); e.lineno counts from the
    // top of the combined page, so it's only a fallback.
    if (e.error && e.error.stack) return send('stderr', [e.error.stack]);
    send('stderr', [e.message]);
  });
  window.addEventListener('unhandledrejection', function (e) { send('stderr', ['Uncaught (in promise) ' + fmt(e.reason)]); });
})();`;

/** A script's text must not close its own <script> element when inlined. */
function scriptSafe(text) {
  return text.replace(/<\/(script)/gi, '<\\/$1');
}

/**
 * Builds the preview document. `getContent(file)` returns a file's current text (may be async).
 * Missing local files are reported through `warnings` instead of failing the preview.
 */
export async function buildPreviewDocument({ htmlFile, files, getContent }) {
  const { pathOf, byPath } = buildPathIndex(files);
  const htmlPath = pathOf(htmlFile);
  const html = await getContent(htmlFile);
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const warnings = [];

  const bridge = doc.createElement('script');
  bridge.textContent = BRIDGE;
  doc.head.insertBefore(bridge, doc.head.firstChild);

  for (const link of doc.querySelectorAll('link[rel~="stylesheet"][href]')) {
    const href = link.getAttribute('href');
    if (isExternal(href)) continue;
    const file = byPath.get(resolveRelative(htmlPath, href));
    if (!file) {
      warnings.push(`Stylesheet not found in this workspace: ${href}`);
      continue;
    }
    const style = doc.createElement('style');
    style.setAttribute('data-file', href);
    style.textContent = await getContent(file);
    link.replaceWith(style);
  }

  for (const script of doc.querySelectorAll('script[src]')) {
    const src = script.getAttribute('src');
    if (isExternal(src)) continue;
    const file = byPath.get(resolveRelative(htmlPath, src));
    if (!file) {
      warnings.push(`Script not found in this workspace: ${src}`);
      continue;
    }
    const inline = doc.createElement('script');
    for (const attr of script.attributes) {
      if (attr.name !== 'src' && attr.name !== 'defer' && attr.name !== 'async') inline.setAttribute(attr.name, attr.value);
    }
    // Keeps line numbers in error messages pointing at the right file.
    inline.textContent = `${scriptSafe(await getContent(file))}\n//# sourceURL=${src.replace(/\s/g, '')}`;
    script.replaceWith(inline);
  }

  return { document: `<!DOCTYPE html>\n${doc.documentElement.outerHTML}`, warnings };
}
