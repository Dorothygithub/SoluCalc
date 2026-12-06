'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./harness');

function core() {
  return load({ all: false }).sandbox;
}

function close(actual, expected, eps, label) {
  assert.ok(Math.abs(actual - expected) <= (eps || 1e-9),
    (label || 'value') + ': expected ~' + expected + ', got ' + actual);
}

test('培养基: LB 1 L 液体配方', function() {
  const M = core().MediaCalc;
  const r = M.calculateMedium({ mediumKey: 'lb', volume: '1', volumeUnit: 'L', solid: false });
  assert.equal(r.error, null);
  assert.equal(r.components.length, 3);
  close(r.components[0].required, 10, 1e-9, '胰蛋白胨');
  close(r.components[1].required, 5, 1e-9, '酵母提取物');
  close(r.components[2].required, 10, 1e-9, 'NaCl');
  assert.equal(r.solid, false);
});

test('培养基: LB 100 mL 固体培养基额外加琼脂', function() {
  const M = core().MediaCalc;
  const r = M.calculateMedium({ mediumKey: 'lb', volume: '100', volumeUnit: 'mL', solid: true });
  assert.equal(r.error, null);
  assert.equal(r.components.length, 4);
  close(r.components[0].required, 1, 1e-9);
  close(r.components[1].required, 0.5, 1e-9);
  close(r.components[2].required, 1, 1e-9);
  close(r.components[3].required, 1.5, 1e-9, '琼脂');
  assert.equal(r.components[3].name, '琼脂');
});

test('培养基: 支持 mL/L 组分（TB 甘油）', function() {
  const M = core().MediaCalc;
  const r = M.calculateMedium({ mediumKey: 'tb', volume: '500', volumeUnit: 'mL', solid: false });
  assert.equal(r.error, null);
  const glycerol = r.components.filter(function(c) { return c.name === '甘油'; })[0];
  assert.equal(glycerol.unit, 'mL/L');
  close(glycerol.required, 2, 1e-9);
});

test('培养基: 体积校验与未知培养基', function() {
  const M = core().MediaCalc;
  assert.match(M.calculateMedium({ mediumKey: 'lb', volume: '0', volumeUnit: 'mL' }).error, /体积/);
  assert.match(M.calculateMedium({ mediumKey: 'lb', volume: '-1', volumeUnit: 'mL' }).error, /体积/);
  assert.match(M.calculateMedium({ mediumKey: 'lb', volume: 'abc', volumeUnit: 'mL' }).error, /体积/);
  assert.match(M.calculateMedium({ mediumKey: 'nope', volume: '100', volumeUnit: 'mL' }).error, /选择培养基/);
});

test('抗生素: 氨苄储备液称量与加入量', function() {
  const M = core().MediaCalc;
  const r = M.calculateAntibiotic({
    antibioticKey: 'amp',
    stockConc: '100', stockVol: '10',
    workingConc: '100', mediumVol: '100', mediumVolUnit: 'mL'
  });
  assert.equal(r.error, null);
  close(r.massMg, 1000, 1e-9, '称取 1 g');
  close(r.addVolMl, 0.1, 1e-12, '100 µL');
  close(r.per100Ml, 0.1, 1e-12);
});

test('抗生素: 不同工作浓度与培养基体积', function() {
  const M = core().MediaCalc;
  const r = M.calculateAntibiotic({
    antibioticKey: 'kan',
    stockConc: '50', stockVol: '5',
    workingConc: '50', mediumVol: '200', mediumVolUnit: 'mL'
  });
  assert.equal(r.error, null);
  close(r.massMg, 250, 1e-9);
  close(r.addVolMl, 0.2, 1e-12);
  close(r.per100Ml, 0.1, 1e-12);
});

test('抗生素: 培养基体积支持 L', function() {
  const M = core().MediaCalc;
  const r = M.calculateAntibiotic({
    antibioticKey: 'amp',
    stockConc: '100', stockVol: '10',
    workingConc: '100', mediumVol: '1', mediumVolUnit: 'L'
  });
  assert.equal(r.error, null);
  close(r.mediumVolMl, 1000, 1e-9);
  close(r.addVolMl, 1, 1e-12);
});

test('抗生素: 拒绝工作浓度高于储备液与非正数', function() {
  const M = core().MediaCalc;
  const base = {
    antibioticKey: 'amp', stockConc: '100', stockVol: '10',
    workingConc: '100', mediumVol: '100', mediumVolUnit: 'mL'
  };
  const run = function(over) {
    return M.calculateAntibiotic(Object.assign({}, base, over)).error;
  };
  assert.match(run({ workingConc: '200000' }), /高于储备液/);
  assert.match(run({ stockConc: '0' }), /储备液浓度/);
  assert.match(run({ stockVol: '0' }), /配制体积/);
  assert.match(run({ workingConc: '-1' }), /工作浓度/);
  assert.match(run({ mediumVol: '0' }), /培养基体积/);
  assert.match(run({ antibioticKey: 'nope' }), /选择抗生素/);
});

test('抗生素: 加入量超过培养基 5% 时给出警告', function() {
  const M = core().MediaCalc;
  const r = M.calculateAntibiotic({
    antibioticKey: 'tet',
    stockConc: '1', stockVol: '1',
    workingConc: '100', mediumVol: '100', mediumVolUnit: 'mL'
  });
  assert.equal(r.error, null);
  close(r.addVolMl, 10, 1e-9);
  assert.ok(r.warnings.some(function(w) { return /5%/.test(w); }));
});

test('数据集: 培养基与抗生素条目齐全且键唯一', function() {
  const M = core().MediaCalc;
  assert.ok(M.MEDIA.length >= 8);
  assert.ok(M.ANTIBIOTICS.length >= 8);
  const keys = M.MEDIA.map(function(m) { return m.key; }).concat(M.ANTIBIOTICS.map(function(a) { return a.key; }));
  assert.equal(new Set(keys).size, keys.length);
  M.MEDIA.forEach(function(m) {
    assert.ok(m.components.length > 0, m.key + ' 应有组分');
    assert.ok(m.components.every(function(c) { return c.amount > 0 && (c.unit === 'g/L' || c.unit === 'mL/L'); }));
  });
  M.ANTIBIOTICS.forEach(function(a) {
    assert.ok(a.stockConc > 0 && a.working > 0, a.key);
    assert.ok(a.solvent && a.storage && a.note, a.key);
  });
});