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

test('抗生素: 氨苄储备液称量与加入量', function() {
  const A = core().AntibioticCalc;
  const r = A.calculateAntibiotic({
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
  const A = core().AntibioticCalc;
  const r = A.calculateAntibiotic({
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
  const A = core().AntibioticCalc;
  const r = A.calculateAntibiotic({
    antibioticKey: 'amp',
    stockConc: '100', stockVol: '10',
    workingConc: '100', mediumVol: '1', mediumVolUnit: 'L'
  });
  assert.equal(r.error, null);
  close(r.mediumVolMl, 1000, 1e-9);
  close(r.addVolMl, 1, 1e-12);
});

test('抗生素: 拒绝工作浓度高于储备液与非正数', function() {
  const A = core().AntibioticCalc;
  const base = {
    antibioticKey: 'amp', stockConc: '100', stockVol: '10',
    workingConc: '100', mediumVol: '100', mediumVolUnit: 'mL'
  };
  const run = function(over) {
    return A.calculateAntibiotic(Object.assign({}, base, over)).error;
  };
  assert.match(run({ workingConc: '200000' }), /高于储备液/);
  assert.match(run({ stockConc: '0' }), /储备液浓度/);
  assert.match(run({ stockVol: '0' }), /配制体积/);
  assert.match(run({ workingConc: '-1' }), /工作浓度/);
  assert.match(run({ mediumVol: '0' }), /培养基体积/);
  assert.match(run({ antibioticKey: 'nope' }), /选择抗生素/);
});

test('抗生素: 加入量超过培养基 5% 时给出警告', function() {
  const A = core().AntibioticCalc;
  const r = A.calculateAntibiotic({
    antibioticKey: 'tet',
    stockConc: '1', stockVol: '1',
    workingConc: '100', mediumVol: '100', mediumVolUnit: 'mL'
  });
  assert.equal(r.error, null);
  close(r.addVolMl, 10, 1e-9);
  assert.ok(r.warnings.some(function(w) { return /5%/.test(w); }));
});

test('抗生素数据集: 条目齐全、键唯一、字段完整', function() {
  const A = core().AntibioticCalc;
  assert.ok(A.ANTIBIOTICS.length >= 8);
  const keys = A.ANTIBIOTICS.map(function(a) { return a.key; });
  assert.equal(new Set(keys).size, keys.length);
  A.ANTIBIOTICS.forEach(function(a) {
    assert.ok(a.stockConc > 0 && a.working > 0, a.key);
    assert.ok(a.solvent && a.storage && a.note, a.key);
    assert.ok(a.sterilization, a.key);
  });
});