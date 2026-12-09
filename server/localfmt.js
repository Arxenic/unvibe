// Pure helpers for finding code projects on this computer. No imports, no file access, so they are easy to test.

// A file or folder with one of these names marks a project, and says what kind.
export const MARKERS = {
  '.git': 'Git', 'package.json': 'Node', 'deno.json': 'Deno', 'pyproject.toml': 'Python', 'requirements.txt': 'Python',
  'Cargo.toml': 'Rust', 'go.mod': 'Go', 'pom.xml': 'Java', 'build.gradle': 'Java', 'build.gradle.kts': 'Kotlin',
  'composer.json': 'PHP', 'Gemfile': 'Ruby', 'pubspec.yaml': 'Dart', 'Package.swift': 'Swift', 'mix.exs': 'Elixir',
};

const CODE_EXT = new Set(('js jsx mjs cjs ts tsx mts py rb php go rs java kt kts cs swift dart vue svelte astro html css scss sass less ' +
  'sql prisma graphql gql htm erb blade sh ps1 lua ex exs c h cpp hpp cc m scala r jl zig').split(' ')); // keep in step with LANG in scan.js (a test checks)

// Folders that are never worth walking into when looking for projects.
export const SKIP_NAMES = new Set(['node_modules', 'dist', 'build', 'out', 'target', 'vendor', 'venv', 'env', '__pycache__', 'Pods',
  'bin', 'obj', 'coverage', 'tmp', 'Library', 'Applications', 'Movies', 'Music', 'Pictures', 'AppData', 'Windows', 'Program Files']);

export const isCodeFile = (name) => {
  const i = String(name).lastIndexOf('.');
  return i > 0 && CODE_EXT.has(name.slice(i + 1).toLowerCase());
};

// Project kinds ("Git", "Node", …) for the names found in one folder, in a stable order, without repeats.
// (Own properties only: a folder called "constructor" must not count as a marker.)
export const markersIn = (names) => [...new Set((names || []).filter((n) => Object.hasOwn(MARKERS, n)).map((n) => MARKERS[n]))];

// A folder counts as a project if it has a marker, or at least 3 code files sitting directly in it.
export const looksLikeProject = (markers, codeFiles) => (markers?.length || 0) > 0 || codeFiles >= 3;

// Short, honest wording for the list.
// `incomplete` means the count stopped early (folders too deep, too many files, or one could not be opened), so
// "none found" is not the same as "none".
export function labelFor(markers, codeFiles, incomplete = false) {
  if (codeFiles > 0) return `${codeFiles}${codeFiles >= 300 || incomplete ? '+' : ''} code file${codeFiles === 1 && !incomplete ? '' : 's'}`;
  if (incomplete) return 'No code files in the first few folders';
  return markers?.length ? 'No code files found' : 'No code found';
}

// Paths compare exactly on Linux, where ~/Code and ~/code can be different folders; Windows and macOS ignore case.
const norm = (p, ci = false) => { const x = String(p).replace(/\\/g, '/').replace(/\/+$/, ''); return ci ? x.toLowerCase() : x; };

// Folders that must never be offered as a place to search: the disk root, the home folder itself (too broad,
// and it holds app data), and system folders.
export function forbiddenRoot(p, home, platform = 'linux') {
  const ci = platform !== 'linux';
  const x = norm(p, ci), h = norm(home, ci);
  if (!x || x === h || /^[a-z]:$/i.test(x)) return true;
  if (h && x.startsWith(h + '/')) return false; // anything inside your own home folder is yours
  const sys = platform === 'win32'
    ? ['c:/windows', 'c:/program files', 'c:/program files (x86)', 'c:/programdata']
    : ['/system', '/usr', '/etc', '/var', '/bin', '/sbin', '/library', '/private', '/dev', '/proc', '/sys', '/opt', '/applications'];
  return sys.some((s) => x === s || x.startsWith(s + '/'));
}

// True when `p` is `root` or inside it.
// `ci`: compare ignoring case (Windows, macOS). Off by default so Linux folders that differ only by case stay different.
export const isInside = (p, root, ci = false) => { const a = norm(p, ci), b = norm(root, ci); return a === b || a.startsWith(b + '/'); };

// "/Users/me/Projects/app" -> "~/Projects/app"
export function pretty(p, home) {
  const a = String(p), h = String(home).replace(/[\\/]+$/, '');
  return a === h ? '~' : a.startsWith(h + '/') || a.startsWith(h + '\\') ? '~' + a.slice(h.length).replace(/\\/g, '/') : a;
}

// The folder names we suggest searching in, in the order we show them.
export const SUGGESTED_FOLDERS = ['Developer', 'Projects', 'Code', 'code', 'dev', 'src', 'repos', 'GitHub', 'Sites', 'workspace', 'Documents', 'Desktop'];
