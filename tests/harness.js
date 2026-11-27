'use strict';

/**
 * 零依赖测试 harness：
 *  - 直接从 SoluCalc.html（本地）或 index.html（GitHub Pages 部署）抽取
 *    内联 <script>，放到 Node 的 vm 沙箱里执行。
 *  - 提供可配置的 localStorage 和最小 DOM stub，用于验证渲染路径不会把
 *    用户输入拼进 innerHTML。
 *  - 不引入 jsdom 等依赖，保持项目“一个 HTML 直接打开”的部署方式。
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const HTML_CANDIDATES = ['SoluCalc.html', 'index.html'];
const HTML_PATH = HTML_CANDIDATES
  .map(function(name) { return path.join(__dirname, '..', name); })
  .find(function(candidate) { return fs.existsSync(candidate); });

if (!HTML_PATH) {
  throw new Error('找不到 SoluCalc.html 或 index.html，无法加载应用脚本');
}

function extractScripts(html, testableOnly) {
  const re = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  const out = [];
  let m;
  while ((m = re.exec(html)) !== null) {
    const attrs = m[1] || '';
    const code = m[2] || '';
    if (/\bsrc\s*=/.test(attrs)) continue;
    if (testableOnly && !/data-test\s*=\s*["']core["']/.test(attrs)) continue;
    if (!code.trim()) continue;
    out.push({ attrs, code });
  }
  return out;
}

function createStorage(opts) {
  const options = opts || {};
  const mode = options.mode || 'ok'; // ok | write | unavailable
  const data = new Map(Object.entries(options.seed || {}));

  const deny = () => new Error('SecurityError: localStorage is not available');
  return {
    getItem: function(key) {
      if (mode === 'unavailable') throw deny();
      return data.has(key) ? data.get(key) : null;
    },
    setItem: function(key, value) {
      if (mode !== 'ok') throw new Error('QuotaExceededError');
      data.set(key, String(value));
    },
    removeItem: function(key) {
      if (mode !== 'ok') throw new Error('QuotaExceededError');
      data.delete(key);
    },
    key: function(i) { return Array.from(data.keys())[i] || null; },
    get length() { return data.size; },
    _data: data
  };
}

class FakeNode {
  constructor(tag) {
    this.tagName = String(tag || '').toUpperCase();
    this.children = [];
    this.parentNode = null;
    this._text = '';
    this._attrs = {};
    this._classes = new Set();
    this._listeners = {};
    this._innerHTMLSets = [];
    this.style = {};
    this.value = '';
    this.files = undefined;
    this.id = '';
    const self = this;
    this.classList = {
      add: function() {
        for (let i = 0; i < arguments.length; i++) self._classes.add(String(arguments[i]));
      },
      remove: function() {
        for (let i = 0; i < arguments.length; i++) self._classes.delete(String(arguments[i]));
      },
      toggle: function(name, force) {
        const has = self._classes.has(name);
        const on = force === undefined ? !has : !!force;
        if (on) self._classes.add(name); else self._classes.delete(name);
        return on;
      },
      contains: function(name) { return self._classes.has(name); }
    };
  }
  get className() { return Array.from(this._classes).join(' '); }
  set className(value) {
    this._classes = new Set(String(value || '').split(/\s+/).filter(Boolean));
  }
  get childNodes() { return this.children; }
  get firstChild() { return this.children[0] || null; }
  get textContent() {
    return this._text + this.children.map(function(c) { return c.textContent; }).join('');
  }
  set textContent(value) {
    this._text = (value === null || value === undefined) ? '' : String(value);
    this.children = [];
  }
  get innerHTML() { return ''; }
  set innerHTML(value) {
    this._innerHTMLSets.push(String(value));
    this.children = [];
    this._text = '';
  }
  appendChild(node) {
    if (!node) throw new Error('appendChild(null)');
    node.parentNode = this;
    this.children.push(node);
    return node;
  }
  removeChild(node) {
    const i = this.children.indexOf(node);
    if (i >= 0) this.children.splice(i, 1);
    node.parentNode = null;
    return node;
  }
  remove() {
    if (this.parentNode) this.parentNode.removeChild(this);
  }
  setAttribute(key, value) { this._attrs[key] = String(value); }
  getAttribute(key) {
    return Object.prototype.hasOwnProperty.call(this._attrs, key) ? this._attrs[key] : null;
  }
  removeAttribute(key) { delete this._attrs[key]; }
  addEventListener(type, fn) {
    (this._listeners[type] = this._listeners[type] || []).push(fn);
  }
  removeEventListener(type, fn) {
    const list = this._listeners[type] || [];
    const i = list.indexOf(fn);
    if (i >= 0) list.splice(i, 1);
  }
  dispatch(type, event) {
    const ev = event || {};
    ev.type = type;
    ev.target = ev.target || this;
    ev.stopPropagation = ev.stopPropagation || function() { ev._stopped = true; };
    (this._listeners[type] || []).slice().forEach(function(fn) { fn.call(this, ev); }, this);
    return ev;
  }
  click() { return this.dispatch('click'); }
  querySelectorAll() { return []; }
  querySelector() { return null; }
  closest(selector) {
    if (!selector || selector.charAt(0) !== '.') return null;
    let node = this;
    const cls = selector.slice(1);
    while (node) {
      if (node.classList && node.classList.contains(cls)) return node;
      node = node.parentNode;
    }
    return null;
  }
  focus() {}
  select() {}
  scrollIntoView() {}
}

function createDocument() {
  const byId = new Map();
  const doc = {
    _byId: byId,
    createElement: function(tag) { return new FakeNode(tag); },
    createTextNode: function(text) {
      const node = new FakeNode('#text');
      node.textContent = text;
      return node;
    },
    getElementById: function(id) {
      if (!byId.has(id)) {
        const node = new FakeNode('div');
        node.id = id;
        byId.set(id, node);
      }
      return byId.get(id);
    },
    querySelectorAll: function() { return []; },
    querySelector: function() { return null; },
    addEventListener: function() {},
    removeEventListener: function() {},
    execCommand: function() { return true; },
    body: new FakeNode('body'),
    documentElement: new FakeNode('html')
  };
  return doc;
}

function load(options) {
  const opts = options || {};
  const all = opts.all !== false; // 默认加载所有脚本（页面测试）；core-only 时传 all:false
  const html = fs.readFileSync(HTML_PATH, 'utf8');
  const blocks = extractScripts(html, !all);
  const document = createDocument();
  const localStorage = createStorage({ mode: opts.storage || 'ok', seed: opts.seed });
  const sandbox = {
    console: console,
    document: document,
    localStorage: localStorage,
    navigator: {},
    setTimeout: setTimeout,
    clearTimeout: clearTimeout,
    setInterval: setInterval,
    clearInterval: clearInterval
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  blocks.forEach(function(block, i) {
    vm.runInContext(block.code, sandbox, { filename: path.basename(HTML_PATH) + '#inline-script-' + (i + 1) });
  });
  return {
    sandbox: sandbox,
    document: document,
    localStorage: localStorage,
    blocks: blocks,
    html: html
  };
}

function walk(node, visit) {
  visit(node);
  node.children.forEach(function(child) { walk(child, visit); });
}

module.exports = { load, extractScripts, walk, FakeNode, HTML_PATH };
