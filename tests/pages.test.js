'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { load, walk } = require('./harness');

const PAYLOAD = '<img src=x onerror="window.__xss=1">';

function tagsIn(node) {
  const tags = [];
  walk(node, function(n) { tags.push(n.tagName); });
  return tags;
}

test('默认单位设置会同步到输入行标签', function() {
  const env = load({
    all: true,
    seed: {
      app_settings: JSON.stringify({
        defaultMassUnit: 'kg',
        defaultVolUnit: 'L',
        defaultConcUnit: 'mol/L'
      })
    }
  });
  env.sandbox.MolePage.init();
  assert.equal(env.document.getElementById('mole-mass-unit').textContent, 'kg');
  assert.equal(env.document.getElementById('prep-vol-unit').textContent, 'L');

  env.sandbox.MixPage.init();
  assert.equal(env.document.getElementById('mix-unit1').textContent, 'mol/L');
  assert.equal(env.document.getElementById('mix-unit2').textContent, 'mol/L');
  assert.equal(env.document.getElementById('mix-unit3').textContent, 'mol/L');
  assert.equal(env.document.getElementById('mix-vol-unit').textContent, 'L');

  env.sandbox.BufferPage.init();
  assert.equal(env.document.getElementById('buffer-vol-unit').textContent, 'L');

  const env2 = load({
    all: true,
    seed: { app_settings: JSON.stringify({ defaultConcUnit: '%(w/v)' }) }
  });
  env2.sandbox.MolePage.init();
  assert.equal(env2.document.getElementById('prep-conc-unit').textContent, '%(w/v)');

  const env3 = load({
    all: true,
    seed: { app_settings: JSON.stringify({ defaultConcUnit: 'ppm' }) }
  });
  env3.sandbox.MolePage.init();
  assert.equal(env3.document.getElementById('prep-conc-unit').textContent, 'mol/L');
});

test('培养基页: 默认 LB 100 mL 液体配方', function() {
  const env = load({ all: true });
  env.sandbox.MediaPage.init();

  assert.equal(env.document.getElementById('medium-sel-text').textContent, 'LB 液体培养基');
  const rows = env.document.getElementById('medium-components').children;
  assert.equal(rows.length, 3);
  assert.match(rows[0].textContent, /胰蛋白胨/);
  assert.match(rows[0].textContent, /1 g/);
  assert.match(rows[1].textContent, /500 mg/);
  assert.match(env.document.getElementById('medium-total').textContent, /100 mL/);
  assert.match(env.document.getElementById('medium-total').textContent, /不含琼脂/);
});

test('培养基页: 切换到固体后加入琼脂', function() {
  const env = load({ all: true });
  env.sandbox.MediaPage.init();
  const state = env.document.getElementById('medium-state');
  // harness 不解析 HTML，手动补上页面里的状态 chip
  const solid = env.document.createElement('span');
  solid.className = 'quick-chip';
  solid.setAttribute('data-value', 'solid');
  state.appendChild(solid);
  state.dispatch('click', { target: solid });

  const rows = env.document.getElementById('medium-components').children;
  assert.equal(rows.length, 4);
  assert.match(rows[3].textContent, /琼脂/);
  assert.match(rows[3].textContent, /1\.5 g/);
  assert.match(env.document.getElementById('medium-total').textContent, /含琼脂/);
});

test('抗生素页: 默认氨苄储备液与加入量', function() {
  const env = load({ all: true });
  env.sandbox.MediaPage.init();

  assert.equal(env.document.getElementById('antibiotic-sel-text').textContent, '氨苄青霉素 (Amp)');
  assert.match(env.document.getElementById('ab-mass').textContent, /1 g/);
  assert.match(env.document.getElementById('ab-add').textContent, /100 μL/);
  assert.match(env.document.getElementById('ab-per100').textContent, /100 μL/);
  assert.match(env.document.getElementById('ab-solvent').textContent, /无菌水/);
  assert.match(env.document.getElementById('ab-note').textContent, /工作浓度/);
});

test('抗生素页: 输入错误时显示错误并隐藏结果', function() {
  const env = load({ all: true });
  env.sandbox.MediaPage.init();
  const el = env.document.getElementById('antibiotic-stock-conc');
  el.value = '0';
  el.dispatch('input', { target: el });

  assert.equal(env.document.getElementById('antibiotic-result').style.display, 'none');
  assert.match(env.document.getElementById('antibiotic-error').textContent, /储备液浓度/);
});

test('溶液配制: 化合物选择器包含自定义试剂并可选中', function() {
  const env = load({
    all: true,
    seed: {
      custom_reagents: JSON.stringify([{ name: '自定义酶', formula: '', molarMass: 123.4 }])
    }
  });
  env.sandbox.MolePage.init();

  let captured = null;
  env.sandbox.UI.showObjPicker = function(title, items, current, keyFn, nameFn, detailFn, onSelect) {
    captured = { title: title, items: items, onSelect: onSelect };
  };
  env.document.getElementById('compound-select-row').dispatch('click');

  assert.ok(captured, '应打开化合物选择器');
  const custom = captured.items.filter(function(i) { return i.custom; });
  assert.equal(custom.length, 1);
  assert.equal(custom[0].name, '自定义酶');
  assert.equal(custom[0].molarMass, 123.4);

  captured.onSelect(custom[0]);
  assert.equal(env.document.getElementById('compound-sel-text').textContent, '自定义酶');
  assert.equal(env.document.getElementById('prep-molar-mass-display').textContent, '123.4');
});

test('溶液配制: 新添加的自定义试剂立即出现在选择器中', function() {
  const env = load({ all: true });
  env.sandbox.Storage.addCustomReagent({ name: '新试剂A', molarMass: 200 });

  let captured = null;
  env.sandbox.UI.showObjPicker = function(title, items, current, keyFn, nameFn, detailFn, onSelect) {
    captured = { items: items };
  };
  env.sandbox.MolePage.init();
  env.document.getElementById('compound-select-row').dispatch('click');

  assert.ok(captured.items.some(function(i) { return i.custom && i.name === '新试剂A'; }));
});

test('持久化: 自定义试剂写入后重新打开仍存在', function() {
  const first = load({ all: true });
  first.sandbox.Storage.addCustomReagent({ name: '跨会话试剂', molarMass: 321 });
  assert.ok(first.localStorage._data.has('custom_reagents'), '应写入 localStorage');

  const reopened = load({
    all: true,
    seed: { custom_reagents: first.localStorage.getItem('custom_reagents') }
  });
  const list = reopened.sandbox.Storage.getCustomReagents();
  assert.equal(list.length, 1);
  assert.equal(list[0].name, '跨会话试剂');
  assert.equal(list[0].molarMass, 321);
});

test('试剂库: 自定义试剂名以文本渲染，不进入 innerHTML/属性/标签', function() {
  const env = load({
    all: true,
    seed: {
      custom_reagents: JSON.stringify([{ name: PAYLOAD, formula: '', molarMass: 100 }])
    }
  });
  env.sandbox.ReagentsPage.onShow();

  const list = env.document.getElementById('reagent-custom-list');
  assert.equal(list.children.length, 1);
  assert.ok(list.textContent.indexOf(PAYLOAD) >= 0, '名称应按原文本显示');
  assert.equal(tagsIn(list).indexOf('IMG'), -1, '不应生成 IMG 元素');
  assert.deepEqual(list._innerHTMLSets, [], '列表渲染不得写入 innerHTML');
  assert.equal(env.sandbox.window.__xss, undefined);

  // 摩尔质量写在数字属性中，且可被读取
  assert.equal(list.children[0].getAttribute('data-molarmass'), '100');
});

test('试剂库: 预设列表正常渲染并支持搜索', function() {
  const env = load({ all: true });
  env.sandbox.ReagentsPage.init();
  const preset = env.document.getElementById('reagent-preset-list');
  assert.ok(preset.children.length > 10);
  assert.equal(preset.children[0].getAttribute('data-molarmass'), '58.44');

  const search = env.document.getElementById('reagent-search');
  search.value = 'Tris';
  search.dispatch('input', { target: search });
  const text = preset.textContent;
  assert.ok(text.indexOf('Tris碱') >= 0);
  assert.ok(text.indexOf('氯化钠') < 0);
});

test('试剂库: 删除按钮通过闭包传名，不使用 data-name 属性', function() {
  const env = load({
    all: true,
    seed: { custom_reagents: JSON.stringify([{ name: 'X' + PAYLOAD, formula: '', molarMass: 100 }]) }
  });
  env.sandbox.ReagentsPage.onShow();
  const list = env.document.getElementById('reagent-custom-list');
  const del = list.children[0].children[1].children[1];
  assert.equal(del.textContent, '删除');
  assert.equal(del.getAttribute('data-name'), null);
});

test('摩尔历史: 恶意 compound 名以文本渲染，不进入 innerHTML', function() {
  const env = load({
    all: true,
    seed: {
      hist_mole: JSON.stringify([{
        type: 'prep', compound: PAYLOAD, molarMass: 100,
        concValue: 1, concUnit: 'mol/L', volValue: 10, volUnit: 'mL',
        massDisplay: '1', massUnit: 'g'
      }])
    }
  });
  env.sandbox.MolePage.init();
  env.document.getElementById('mole-history-toggle').dispatch('click');

  const list = env.document.getElementById('mole-history-list');
  assert.equal(list.children.length, 1);
  assert.ok(list.textContent.indexOf(PAYLOAD) >= 0);
  assert.equal(tagsIn(list).indexOf('IMG'), -1);
  assert.deepEqual(list._innerHTMLSets, []);
});

test('摩尔历史: 字段缺失时显示 ? 而不是 undefined/null', function() {
  const env = load({
    all: true,
    seed: { hist_mole: JSON.stringify([{ type: 'mole', massValue: null, molarMass: 58, moleValue: null }]) }
  });
  env.sandbox.MolePage.init();
  env.document.getElementById('mole-history-toggle').dispatch('click');
  const text = env.document.getElementById('mole-history-list').textContent;
  assert.ok(text.indexOf('undefined') < 0);
  assert.ok(text.indexOf('null') < 0);
  assert.ok(text.indexOf('?') >= 0);
});

test('混合历史: 恶意单位以文本渲染，回填时回退到合法单位', function() {
  const env = load({
    all: true,
    seed: {
      hist_mix: JSON.stringify([{
        c1: 10, unit1: PAYLOAD, c2: 0, unit2: '%', c3: 5, unit3: '%',
        v3: 10, volUnit: PAYLOAD
      }])
    }
  });
  env.sandbox.MixPage.init();
  env.sandbox.MixPage.onShow();
  env.document.getElementById('mix-history-toggle').dispatch('click');

  const list = env.document.getElementById('mix-history-list');
  assert.ok(list.textContent.indexOf(PAYLOAD) >= 0, '历史摘要按文本显示原始单位');
  assert.equal(tagsIn(list).indexOf('IMG'), -1);
  assert.deepEqual(list._innerHTMLSets, []);

  const item = list.children[0];
  list.dispatch('click', { target: item });
  assert.equal(env.document.getElementById('mix-unit1').textContent, '%(w/v)');
  assert.equal(env.document.getElementById('mix-vol-unit').textContent, 'mL');
});

test('UI 选择器: 恶意名称通过 textContent 渲染', function() {
  const env = load({ all: true });
  env.sandbox.UI.showObjPicker('选择', [{ name: PAYLOAD, detail: PAYLOAD }], null,
    function(item) { return item.name; },
    function(item) { return item.name; },
    'detail',
    function() {});

  const list = env.document.getElementById('picker-list');
  assert.equal(list.children.length, 1);
  assert.ok(list.textContent.indexOf(PAYLOAD) >= 0);
  assert.equal(tagsIn(list).indexOf('IMG'), -1);
  assert.deepEqual(list._innerHTMLSets, []);
});

test('混合结果页: 计算后显示真实物料衡算误差而不是无条件 ✓', function() {
  const env = load({ all: true });
  env.sandbox.MixPage.init();
  const set = function(id, value) {
    const el = env.document.getElementById(id);
    el.value = value;
    el.dispatch('input', { target: el });
  };
  set('mix-c1', '10');
  set('mix-c2', '0');
  set('mix-c3', '2');
  set('mix-v3', '100');

  const verify = env.document.getElementById('mix-verify');
  assert.match(verify.textContent, /物料衡算通过/);
  assert.match(verify.textContent, /相对误差/);
  assert.equal(verify.className.indexOf('verify-pass') >= 0, true);
  assert.match(env.document.getElementById('mix-verify-note').textContent, /显示体积/);
});

function selectBuffer(env, name) {
  let captured = null;
  env.sandbox.UI.showObjPicker = function(title, items, current, keyFn, nameFn, detailFn, onSelect) {
    captured = { items: items, onSelect: onSelect };
  };
  env.document.getElementById('buffer-select-row').dispatch('click');
  assert.ok(captured, '应打开缓冲对选择器');
  const preset = captured.items.filter(function(i) { return i.name === name; })[0];
  assert.ok(preset, '找不到预设 ' + name);
  captured.onSelect(preset);
}

function fillBuffer(env, values) {
  Object.keys(values).forEach(function(id) {
    const el = env.document.getElementById(id);
    el.value = String(values[id]);
    el.dispatch('input', { target: el });
  });
}

test('缓冲液页: 柠檬酸盐不输出加液体积并给出原因', function() {
  const env = load({ all: true });
  env.sandbox.BufferPage.init();
  selectBuffer(env, '柠檬酸盐 (pKa2)');
  fillBuffer(env, { 'buffer-totalConc': 0.1, 'buffer-vol': 100, 'buffer-targetPh': 5 });

  assert.equal(env.document.getElementById('buffer-result-area').style.display, 'none');
  const error = env.document.getElementById('buffer-error');
  assert.equal(error.style.display, 'block');
  assert.match(error.textContent, /不提供加液体积/);
  assert.match(error.textContent, /三元酸/);
  assert.match(env.document.getElementById('buffer-support-note').textContent, /三元酸/);
});

test('缓冲液页: 醋酸体系正常输出加液体积与体积校正提示', function() {
  const env = load({ all: true });
  env.sandbox.BufferPage.init();
  selectBuffer(env, '醋酸/醋酸钠');
  fillBuffer(env, { 'buffer-totalConc': 0.1, 'buffer-vol': 100, 'buffer-targetPh': 4.0 });

  assert.equal(env.document.getElementById('buffer-result-area').style.display, 'block');
  assert.equal(env.document.getElementById('buffer-error').style.display, 'none');
  const vol = env.document.getElementById('br-vol').textContent;
  assert.match(vol, /mL/);
  assert.match(env.document.getElementById('buffer-warning').textContent, /定容/);
  assert.match(env.document.getElementById('buffer-start-hint').textContent, /冰醋酸|醋酸钠/);
});

test('缓冲液页: 质量百分比密度未收录时显示近似说明', function() {
  const env = load({ all: true });
  env.sandbox.BufferPage.init();
  selectBuffer(env, '醋酸/醋酸钠');
  fillBuffer(env, { 'buffer-totalConc': 0.1, 'buffer-vol': 100, 'buffer-targetPh': 4.0 });

  // 切到 % 单位并输入 37%（HCl 未收录 37%，最近档 36%）
  env.document.getElementById('buffer-regulator-unit').dispatch('click');
  const conc = env.document.getElementById('buffer-regulatorConc');
  conc.value = '37';
  conc.dispatch('input', { target: conc });

  assert.match(env.document.getElementById('buffer-density-note').textContent, /近似/);
  assert.match(env.document.getElementById('buffer-converted-val').textContent, /≈/);
  assert.match(env.document.getElementById('br-vol').textContent, /≈/);
});
