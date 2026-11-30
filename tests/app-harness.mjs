import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const publicDir = fileURLToPath(new URL('../public/', import.meta.url));

export function createApp() {
  const elements = new Map(), storage = new Map(), handlers = new Map();
  const element = id => {
    if (!elements.has(id)) elements.set(id, {
      id, innerHTML: '', textContent: '', className: '', scrollTop: 0, isConnected: true,
      dataset: {}, style: {}, focus() {}, addEventListener() {}, contains() { return false; },
      setAttribute() {}, removeAttribute() {}, getAttribute() { return 'false'; }, querySelectorAll() { return []; },
      classList: { toggle() {} },
    });
    return elements.get(id);
  };
  const context = vm.createContext({
    console, URL, Blob, TextEncoder, TextDecoder, setTimeout, clearTimeout,
    navigator: {}, location: { hash: '#inbox' }, requestAnimationFrame() { return 1; },
    FormData: class extends Map { constructor(form) { super(Object.entries(form.fields || {})); } },
    localStorage: { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value), removeItem: key => storage.delete(key) },
    document: {
      getElementById: element, querySelector() { return null; }, fonts: { ready: { then() {} } },
      addEventListener(type, handler) { if (!handlers.has(type)) handlers.set(type, []); handlers.get(type).push(handler); },
    },
    window: { matchMedia() { return { matches: false, addEventListener() {} }; }, addEventListener() {}, scrollY: 0, scrollTo() {} },
  });
  const html = readFileSync(publicDir + 'index.html', 'utf8');
  for (const [, file] of html.matchAll(/<script src="([^"]+)"><\/script>/g)) {
    vm.runInContext(readFileSync(publicDir + file, 'utf8'), context, { filename: file });
  }
  const inline = html.match(/<script>\s*([\s\S]*?)<\/script>/)[1];
  // Exercise real production functions and event registration without starting browser I/O.
  vm.runInContext(inline.slice(0, inline.indexOf("window.addEventListener('hashchange', route);")), context, { filename: 'index.html' });
  return {
    context, storage, elements, handlers,
    run: source => vm.runInContext(source, context),
    json: source => JSON.parse(vm.runInContext(`JSON.stringify(${source})`, context)),
    fire(type, event) { for (const handler of handlers.get(type) || []) handler(event); },
  };
}
