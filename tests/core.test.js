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

// ---------------------------------------------------------------- Units

test('Units: 严格数字解析', function() {
  const u = core().Units;
  assert.equal(u.parseNumber('1.5e-3'), 0.0015);
  assert.equal(u.parseNumber(' 42 '), 42);
  assert.equal(u.parseNumber(7), 7);
  assert.ok(Number.isNaN(u.parseNumber('')));
  assert.ok(Number.isNaN(u.parseNumber('abc')));
  assert.ok(Number.isNaN(u.parseNumber('12abc')));
  assert.ok(Number.isNaN(u.parseNumber('0x10')));
  assert.ok(Number.isNaN(u.parseNumber('1e999')));
  assert.ok(Number.isNaN(u.parseNumber(null)));
  assert.ok(Number.isNaN(u.parseNumber(Infinity)));
});

test('Units: 质量/摩尔/体积换算与 μmol', function() {
  const u = core().Units;
  close(u.toGrams('1', 'kg'), 1000);
  close(u.toGrams('500', 'mg'), 0.5);
  close(u.toMol('1', 'μmol'), 1e-6);
  close(u.toMol('2', 'mmol'), 0.002);
  close(u.toLiter('250', 'mL'), 0.25);
  close(u.toLiter('100', 'uL'), 1e-4);
  assert.ok(Number.isNaN(u.toGrams('-1', 'g')));
  assert.ok(Number.isNaN(u.toGrams('1', 'lb')));
  assert.ok(Number.isNaN(u.toMol('1', 'mol/L')));
});

// ---------------------------------------------------------------- 摩尔计算

test('摩尔计算: 已知质量与摩尔质量求摩尔数', function() {
  const C = core().Calc;
  const r = C.moleCalcFromTwo({ massValue: '58.44', massUnit: 'g', molarMass: '58.44', moleValue: '', moleUnit: 'mol' });
  assert.equal(r.error, null);
  assert.equal(r.moleDisplay, '1');
  assert.match(r.formula, /n = m \/ M/);
});

test('摩尔计算: 已知摩尔数与摩尔质量求质量（mg）', function() {
  const C = core().Calc;
  const r = C.moleCalcFromTwo({ massValue: '', massUnit: 'mg', molarMass: '58.44', moleValue: '1', moleUnit: 'mmol' });
  close(Number(r.massDisplay), 58.44, 1e-6);
  assert.equal(r.error, null);
});

test('摩尔计算: 已知质量与摩尔数求摩尔质量', function() {
  const C = core().Calc;
  const r = C.moleCalcFromTwo({ massValue: '5', massUnit: 'g', molarMass: '', moleValue: '0.1', moleUnit: 'mol' });
  close(Number(r.molarMassDisplay), 50, 1e-9);
});

test('摩尔计算: 拒绝负数、零/负摩尔质量与非法字符', function() {
  const C = core().Calc;
  assert.match(C.moleCalcFromTwo({ massValue: '-1', massUnit: 'g', molarMass: '58', moleValue: '', moleUnit: 'mol' }).error, /质量不能为负/);
  assert.match(C.moleCalcFromTwo({ massValue: '1', massUnit: 'g', molarMass: '-58', moleValue: '', moleUnit: 'mol' }).error, /摩尔质量/);
  assert.match(C.moleCalcFromTwo({ massValue: '1', massUnit: 'g', molarMass: '0', moleValue: '', moleUnit: 'mol' }).error, /摩尔质量/);
  assert.match(C.moleCalcFromTwo({ massValue: '', massUnit: 'g', molarMass: '58', moleValue: '-1', moleUnit: 'mmol' }).error, /摩尔数不能为负/);
  assert.match(C.moleCalcFromTwo({ massValue: '1abc', massUnit: 'g', molarMass: '58', moleValue: '', moleUnit: 'mol' }).error, /有效的数字/);
  assert.match(C.moleCalcFromTwo({ massValue: '0', massUnit: 'g', molarMass: '', moleValue: '0.1', moleUnit: 'mol' }).error, /质量为 0/);
  assert.match(C.moleCalcFromTwo({ massValue: '5', massUnit: 'g', molarMass: '', moleValue: '0', moleUnit: 'mol' }).error, /摩尔数为 0/);
});

test('摩尔计算: 仅一项输入时不报错也不输出结果', function() {
  const C = core().Calc;
  const r = C.moleCalcFromTwo({ massValue: '1', massUnit: 'g', molarMass: '', moleValue: '', moleUnit: 'mol' });
  assert.equal(r.error, null);
  assert.equal(r.moleDisplay, '');
});

// ---------------------------------------------------------------- 溶液混合

test('混合: 基本稀释与未舍入物料衡算', function() {
  const C = core().Calc;
  const r = C.mixCalculate('10', '%', '0', '%', '2', '%', '100', 'mL', 3);
  assert.equal(r.error, undefined);
  close(r.V1, 20, 1e-9);
  close(r.V2, 80, 1e-9);
  assert.equal(r.verification.passed, true);
  assert.ok(r.verification.relError < 1e-12);
  assert.equal(r.displayVerification.passed, true);
});

test('混合: 从稀溶液浓缩（目标在两种原液之间）', function() {
  const C = core().Calc;
  const r = C.mixCalculate('0', '%', '10', '%', '8', '%', '100', 'mL', 3);
  close(r.V1, 20, 1e-9);
  close(r.V2, 80, 1e-9);
  assert.equal(r.verification.passed, true);
});

test('混合: 等浓度原液等体积混合 + 警告', function() {
  const C = core().Calc;
  const r = C.mixCalculate('5', '%', '5', '%', '5', '%', '100', 'mL', 3);
  close(r.V1, 50, 1e-9);
  assert.match(r.warning, /等体积/);
  assert.equal(r.verification.passed, true);
});

test('混合: 等浓度原液无法配成不同浓度', function() {
  const C = core().Calc;
  assert.match(C.mixCalculate('5', '%', '5', '%', '6', '%', '100', 'mL').error, /相同浓度/);
});

test('混合: 目标超出原液范围时报错', function() {
  const C = core().Calc;
  assert.match(C.mixCalculate('10', '%', '8', '%', '12', '%', '100', 'mL').error, /超出/);
});

test('混合: 拒绝负浓度、负/零体积、非法数字和单位不一致', function() {
  const C = core().Calc;
  assert.match(C.mixCalculate('-1', '%', '10', '%', '5', '%', '100', 'mL').error, /负数/);
  assert.match(C.mixCalculate('10', '%', '-1', '%', '5', '%', '100', 'mL').error, /负数/);
  assert.match(C.mixCalculate('10', '%', '0', '%', '-5', '%', '100', 'mL').error, /负数/);
  assert.match(C.mixCalculate('10', '%', '0', '%', '5', '%', '0', 'mL').error, /大于 0/);
  assert.match(C.mixCalculate('10', '%', '0', '%', '5', '%', '-10', 'mL').error, /不能为负数/);
  assert.match(C.mixCalculate('abc', '%', '0', '%', '5', '%', '100', 'mL').error, /有效的数值/);
  assert.match(C.mixCalculate('1e999', '%', '0', '%', '5', '%', '100', 'mL').error, /有效的数值/);
  assert.match(C.mixCalculate('10', '%', '0', 'mol/L', '5', '%', '100', 'mL').error, /同一种单位/);
});

test('混合: 显示舍入边界（0 位小数会把 0.01 mL 舍成 0）', function() {
  const C = core().Calc;
  const coarse = C.mixCalculate('100', '%', '0', '%', '1', '%', '1', 'mL', 0);
  assert.equal(coarse.verification.passed, true, '未舍入模型校验应通过');
  assert.equal(coarse.displayVerification.passed, false, '按 0 位小数取液应无法通过 0.5% 容差');
  close(coarse.V1, 0.01, 1e-12);

  const fine = C.mixCalculate('100', '%', '0', '%', '1', '%', '1', 'mL', 3);
  assert.equal(fine.displayVerification.passed, true, '3 位小数应能通过');
});

test('混合: verifyMassBalance 直接测试', function() {
  const C = core().Calc;
  const ok = C.verifyMassBalance(10, 0, 2, 0.02, 0.08, 0.1, 1e-9);
  assert.equal(ok.passed, true);
  close(ok.molTarget, 0.2, 1e-12);
  const bad = C.verifyMassBalance(10, 0, 2, 0.03, 0.07, 0.1, 1e-9);
  assert.equal(bad.passed, false);
  assert.ok(bad.relError > 0.1);
});

// ---------------------------------------------------------------- 缓冲液

test('缓冲液: 预设支持范围元数据', function() {
  const B = core().BufferCalc;
  assert.equal(B.getPresetSupport('醋酸/醋酸钠').modeB, true);
  assert.equal(B.getPresetSupport('磷酸盐 (pKa2)').modeB, true);
  assert.equal(B.getPresetSupport('磷酸盐 (pKa1)').modeB, false);
  assert.equal(B.getPresetSupport('磷酸盐 (pKa3)').modeB, false);
  assert.equal(B.getPresetSupport('柠檬酸盐 (pKa2)').modeB, false);
  assert.equal(B.getPresetSupport('甘氨酸 (pKa1)').modeB, false);
  assert.match(B.getPresetSupport('柠檬酸盐 (pKa2)').reason, /三元酸/);
  assert.match(B.getPresetSupport('磷酸盐 (pKa1)').reason, /游离 H⁺/);
  assert.equal(B.getPresetSupport(null).modeB, true, '自定义 pKa 仍按单质子模型可用');
  assert.ok(B.getPresetSupport('Tris/Tris-HCl').notes.some(function(n) { return /温度/.test(n); }));
});

test('缓冲液: MOPS 预设支持定量加液', function() {
  const B = core().BufferCalc;
  const support = B.getPresetSupport('MOPS');
  assert.equal(support.modeB, true);
  assert.match(support.pair, /MOPS/);
  const r = B.calcBufferAdjust({
    totalConc: 100, volume: 100, pKa: 7.2, targetPh: 7.5,
    regulatorConc: 1, startMode: 'base', presetName: 'MOPS'
  });
  assert.equal(r.error, null);
  assert.equal(r.regulatorType, 'acid');
  close(r.regulatorVolMl, 100 * 100 / 1000 / (1 + Math.pow(10, 0.3)), 1e-6);
});

test('缓冲液: 弱酸/弱碱调节剂被禁止用于定量加液', function() {
  const B = core().BufferCalc;
  assert.equal(B.isRegulatorUsable('HCl'), true);
  assert.equal(B.isRegulatorUsable('NaOH'), true);
  assert.equal(B.isRegulatorUsable('冰醋酸'), false);
  assert.equal(B.isRegulatorUsable('浓磷酸'), false);
  assert.equal(B.isRegulatorUsable('浓氨水'), false);
  assert.equal(B.recommendRegulator('醋酸/醋酸钠', 4.0, 4.76).chemical, 'HCl');
  assert.equal(B.recommendRegulator('醋酸/醋酸钠', 5.0, 4.76).chemical, 'NaOH');
});

test('缓冲液: 等摩尔起始、目标 pH = pKa → 无需调节', function() {
  const B = core().BufferCalc;
  const r = B.calcBufferAdjust({
    totalConc: 100, volume: 100, pKa: 4.76, targetPh: 4.76,
    regulatorConc: 1, startMode: 'equimolar'
  });
  assert.equal(r.error, null);
  close(r.regulatorVolMl, 0, 1e-12);
  assert.equal(r.regulatorType, 'none');
  assert.equal(r.quality, 'good');
  assert.equal(r.dilutionPercent, 0);
});

test('缓冲液: 纯碱起始加酸（醋酸 0.1 M, 100 mL, pH 4.0）', function() {
  const B = core().BufferCalc;
  const r = B.calcBufferAdjust({
    totalConc: 100, volume: 100, pKa: 4.76, targetPh: 4.0,
    regulatorConc: 1, startMode: 'base'
  });
  assert.equal(r.error, null);
  // ratio = 10^-0.76 = 0.17378; HA = 10/1.17378 = 8.519 mmol
  close(r.regulatorVolMl, 8.519, 0.002);
  assert.equal(r.regulatorType, 'acid');
  assert.ok(r.dilutionPercent > 0.5);
  assert.ok(r.warnings.some(function(w) { return /定容/.test(w); }));
  close(r.concentrationIfNotMadeUp, 100 * 100 / (100 + 8.519), 0.01);
});

test('缓冲液: 目标体积是最终定容体积（手算案例）', function() {
  const B = core().BufferCalc;
  // 0.1 M 醋酸/醋酸钠（等摩尔），最终定容 100 mL，目标 pH 4.0。
  // 总醋酸 10 mmol；目标 HA = 10 × 0.8519 = 8.519 mmol，A⁻ = 1.481 mmol；
  // 起始 HA = 5 mmol，需 HCl 3.519 mmol，即 1 M HCl 3.519 mL。
  const r = B.calcBufferAdjust({
    totalConc: 100, volume: 100, pKa: 4.76, targetPh: 4.0,
    regulatorConc: 1, startMode: 'equimolar', presetName: '醋酸/醋酸钠'
  });
  assert.equal(r.error, null);
  close(r.regulatorVolMl, 3.519, 0.002);
  close(r.targetHA, 8.519, 0.002);
  close(r.targetA, 1.481, 0.002);
  close(r.targetHA / r.targetA, 5.753, 0.01);

  // 如果先配 100 mL 缓冲液再加 3.519 mL HCl 且不定容：
  // 终体积 103.519 mL，缓冲对浓度 = 10 mmol / 103.519 mL = 96.60 mM；
  // HA/A⁻ 比例不变，理想 pH 仍为 4.0，但缓冲容量下降。
  close(r.finalVolumeMl, 103.519, 0.01);
  close(r.concentrationIfNotMadeUp, 96.60, 0.02);
  assert.ok(r.dilutionPercent > 3 && r.dilutionPercent < 4);
  assert.match(r.warnings.join(' '), /定容至目标体积/);
});

test('缓冲液: 纯酸起始加碱', function() {
  const B = core().BufferCalc;
  const r = B.calcBufferAdjust({
    totalConc: 100, volume: 100, pKa: 4.76, targetPh: 5.5,
    regulatorConc: 1, startMode: 'acid'
  });
  assert.equal(r.error, null);
  assert.equal(r.regulatorType, 'base');
  close(r.regulatorVolMl, 10 - 10 / (1 + Math.pow(10, 5.5 - 4.76)), 1e-6);
});

test('缓冲液: 所需体积超过目标体积时拒绝计算', function() {
  const B = core().BufferCalc;
  const r = B.calcBufferAdjust({
    totalConc: 100, volume: 5, pKa: 4.76, targetPh: 3.0,
    regulatorConc: 0.01, startMode: 'base'
  });
  assert.match(r.error, /超过目标体积/);
});

test('缓冲液: 核心函数在指定不支持预设时也拒绝输出加液量', function() {
  const B = core().BufferCalc;
  const base = {
    totalConc: 100, volume: 100, pKa: 4.76, targetPh: 5.0,
    regulatorConc: 1, startMode: 'equimolar'
  };
  const citrate = B.calcBufferAdjust(Object.assign({}, base, { presetName: '柠檬酸盐 (pKa2)' }));
  assert.match(citrate.error, /不提供该体系的加液体积/);
  const p3 = B.calcBufferAdjust(Object.assign({}, base, { pKa: 12.33, targetPh: 12.5, presetName: '磷酸盐 (pKa3)' }));
  assert.match(p3.error, /不提供该体系的加液体积/);
  const acetate = B.calcBufferAdjust(Object.assign({}, base, { presetName: '醋酸/醋酸钠' }));
  assert.equal(acetate.error, null);
});

test('缓冲液: 拒绝弱酸/弱碱调节剂', function() {
  const B = core().BufferCalc;
  const r = B.calcBufferAdjust({
    totalConc: 100, volume: 100, pKa: 7.21, targetPh: 6.5,
    regulatorConc: 1, startMode: 'base', regulatorChemical: '浓磷酸'
  });
  assert.match(r.error, /三元酸/);
});

test('缓冲液: 输入校验（负值、越界 pH/pKa、未知起始状态）', function() {
  const B = core().BufferCalc;
  const base = { totalConc: 100, volume: 100, pKa: 4.76, targetPh: 4.76, regulatorConc: 1, startMode: 'equimolar' };
  const run = function(over) { return B.calcBufferAdjust(Object.assign({}, base, over)).error; };
  assert.match(run({ totalConc: -1 }), /总浓度/);
  assert.match(run({ volume: 0 }), /总体积/);
  assert.match(run({ pKa: -1 }), /pKa/);
  assert.match(run({ pKa: 20 }), /pKa/);
  assert.match(run({ targetPh: 15 }), /目标 pH/);
  assert.match(run({ targetPh: -0.1 }), /目标 pH/);
  assert.match(run({ regulatorConc: 0 }), /调节剂浓度/);
  assert.match(run({ startMode: 'whatever' }), /起始状态/);
  assert.match(run({ totalConc: 'abc' }), /总浓度/);
  assert.match(run({ targetPh: '1e999' }), /目标 pH/);
});

test('缓冲液: 游离 H⁺/OH⁻ 过高时拒绝或警告', function() {
  const B = core().BufferCalc;
  const base = {
    totalConc: 100, volume: 100, pKa: 12.5, targetPh: 13,
    regulatorConc: 1, startMode: 'equimolar'
  };
  const blocked = B.calcBufferAdjust(base);
  assert.match(blocked.error, /游离 H⁺\/OH⁻/);
  assert.match(blocked.error, /不可靠/);

  const dilute = B.calcBufferAdjust({
    totalConc: 10, volume: 100, pKa: 9.78, targetPh: 10.8,
    regulatorConc: 1, startMode: 'base', presetName: '甘氨酸-NaOH (pKa2)'
  });
  assert.equal(dilute.error, null);
  assert.ok(dilute.warnings.some(function(w) { return /游离 H⁺\/OH⁻/.test(w); }));
});

test('缓冲液: 弱缓冲范围给出质量标记与警告', function() {
  const B = core().BufferCalc;
  const weak = B.calcBufferAdjust({ totalConc: 100, volume: 100, pKa: 4.76, targetPh: 6.0, regulatorConc: 1, startMode: 'equimolar' });
  assert.equal(weak.quality, 'weak');
  assert.ok(weak.warnings.length >= 1);
  const outside = B.calcBufferAdjust({ totalConc: 100, volume: 100, pKa: 4.76, targetPh: 7.5, regulatorConc: 1, startMode: 'equimolar' });
  assert.equal(outside.quality, 'outside');
  assert.ok(outside.warnings.some(function(w) { return /超出常用缓冲范围/.test(w); }));
});

test('缓冲液: 模式 A 用浓度比求 pH', function() {
  const B = core().BufferCalc;
  close(B.calcPhFromConcentrations(1, 1, 7).pH, 7, 1e-12);
  close(B.calcPhFromConcentrations(1, 10, 7).pH, 8, 1e-12);
  assert.match(B.calcPhFromConcentrations(0, 1, 7).error, /\[HA\]/);
  assert.match(B.calcPhFromConcentrations(1, 0, 7).error, /\[A⁻\]/);
  assert.match(B.calcPhFromConcentrations(1, 1, 20).error, /pKa/);
});

// ---------------------------------------------------------------- 密度查表

test('密度: 精确命中返回 exact', function() {
  const B = core().BufferCalc;
  const info = B.lookupDensityInfo('HCl', 36);
  assert.equal(info.ok, true);
  assert.equal(info.exact, true);
  assert.equal(info.density, 1.179);
  assert.match(info.source, /20 °C/);
});

test('密度: 未收录时使用最近档但明确标记近似', function() {
  const B = core().BufferCalc;
  const info = B.lookupDensityInfo('HCl', 37);
  assert.equal(info.ok, true);
  assert.equal(info.exact, false);
  assert.equal(info.usedPercent, 36);
  assert.match(info.note, /近似/);
  assert.match(info.note, /37%/);
});

test('密度: 距最近档超过 5 个百分点时报错而不是静默近似', function() {
  const B = core().BufferCalc;
  const info = B.lookupDensityInfo('HCl', 50);
  assert.equal(info.ok, false);
  assert.match(info.error, /超出近似范围/);
  assert.equal(B.lookupDensityInfo('NaOH', 60).ok, false);
  assert.equal(B.lookupDensityInfo('Unknown', 10).ok, false);
  assert.equal(B.lookupDensityInfo('HCl', 0).ok, false);
  assert.equal(B.lookupDensityInfo('HCl', 101).ok, false);
});

test('密度: 百分比→摩尔浓度换算及手动密度', function() {
  const B = core().BufferCalc;
  const r = B.getRegulatorMolarity('HCl', 36);
  assert.equal(r.error, undefined);
  close(r.molarity, 0.36 * 1.179 * 1000 / 36.46, 1e-9);
  assert.equal(r.approximate, false);

  const approx = B.getRegulatorMolarity('HCl', 37);
  assert.equal(approx.approximate, true);
  assert.equal(approx.exact, false);

  const manual = B.getRegulatorMolarity('HCl', 37, 1.2);
  assert.equal(manual.approximate, true);
  assert.equal(manual.source, '手动输入');
  close(manual.molarity, 0.37 * 1.2 * 1000 / 36.46, 1e-9);

  assert.match(B.getRegulatorMolarity('HCl', 37, 5).error, /0.5–2.5/);
  assert.match(B.getRegulatorMolarity('HCl', 50).error, /超出近似范围/);
});

// ---------------------------------------------------------------- 溶液配制

test('配制: mol/L、%(w/v)、mmol/L 三种输入', function() {
  const P = core().PrepareCalc;
  const a = P.prepareSolution({ molarMass: 58.44, concValue: 1, concUnit: 'mol/L', volValue: 100, volUnit: 'mL' });
  close(a.massGram, 5.844, 1e-9);
  assert.match(a.instructions, /定容至 100 mL/);

  const b = P.prepareSolution({ molarMass: 58.44, concValue: 10, concUnit: '%(w/v)', volValue: 1, volUnit: 'L' });
  close(b.massGram, 100, 1e-9);

  const c = P.prepareSolution({ molarMass: 58.44, concValue: 1, concUnit: 'mmol/L', volValue: 500, volUnit: 'mL' });
  close(c.massGram, 0.02922, 1e-9);
  assert.equal(c.massUnit, 'mg');
});

test('配制: 拒绝负值、零值和非法输入', function() {
  const P = core().PrepareCalc;
  const run = function(over) {
    return P.prepareSolution(Object.assign({
      molarMass: 58.44, concValue: 1, concUnit: 'mol/L', volValue: 100, volUnit: 'mL'
    }, over)).error;
  };
  assert.match(run({ molarMass: -1 }), /摩尔质量/);
  assert.match(run({ molarMass: 0 }), /摩尔质量/);
  assert.match(run({ concValue: -1 }), /浓度/);
  assert.match(run({ concValue: 0 }), /浓度/);
  assert.match(run({ volValue: -1 }), /体积/);
  assert.match(run({ volValue: 0 }), /体积/);
  assert.match(run({ concUnit: 'mg/dL' }), /不支持的浓度单位/);
  assert.match(run({ volUnit: 'gallon' }), /不支持的体积单位/);
  assert.match(run({ concValue: 'abc' }), /浓度/);
});

test('配制: 小于 1 μg 时明确报错', function() {
  const P = core().PrepareCalc;
  const r = P.prepareSolution({ molarMass: 1, concValue: 1e-9, concUnit: 'umol/L', volValue: 1, volUnit: 'uL' });
  assert.match(r.error, /1 μg/);
  const ok = P.prepareSolution({ molarMass: 1, concValue: 1, concUnit: 'mol/L', volValue: 1, volUnit: 'uL' });
  close(ok.massGram, 1e-6, 1e-12);
  assert.equal(ok.massUnit, 'μg');
  assert.equal(ok.massDisplay, '1');
});

// ---------------------------------------------------------------- 本地存储

test('Storage: 默认设置与非法设置归一化', function() {
  const S = core().Storage;
  assert.equal(S.getSettings().decimalPlaces, 3);

  const env = load({
    all: false,
    seed: {
      app_settings: JSON.stringify({
        decimalPlaces: 99,
        defaultMassUnit: 'lb',
        defaultVolUnit: 'L',
        defaultConcUnit: 'evil',
        historyEnabled: 'yes',
        theme: '<script>'
      })
    }
  });
  const s = env.sandbox.Storage.getSettings();
  assert.equal(s.decimalPlaces, 3);
  assert.equal(s.defaultMassUnit, 'g');
  assert.equal(s.defaultVolUnit, 'L');
  assert.equal(s.defaultConcUnit, '%(w/v)');
  assert.equal(s.historyEnabled, true);
  assert.equal(s.theme, 'morandi');
});

test('Storage: 历史记录上限、去重字段与超长字符串截断', function() {
  const S = core().Storage;
  const long = 'x'.repeat(500);
  for (let i = 0; i < 15; i++) {
    assert.equal(S.addHistory('hist_mole', { type: 'mole', note: long, value: i }), true);
  }
  const hist = S.getHistory('hist_mole');
  assert.equal(hist.length, 10);
  assert.equal(hist[0].value, 14);
  assert.equal(hist[0].note.length, 200);
  assert.equal(typeof hist[0].timestamp, 'number');
});

test('Storage: 损坏/非数组的历史数据回退为空', function() {
  const env = load({ all: false, seed: { hist_mole: '{not json' } });
  assert.equal(env.sandbox.Storage.getHistory('hist_mole').length, 0);
  const env2 = load({ all: false, seed: { hist_mix: JSON.stringify({ a: 1 }) } });
  assert.equal(env2.sandbox.Storage.getHistory('hist_mix').length, 0);
});

test('Storage: 自定义试剂添加、重复、非法值、删除', function() {
  const S = core().Storage;
  const added = S.addCustomReagent({ name: 'X', molarMass: 100 });
  assert.equal(added.ok, true);
  const dup = S.addCustomReagent({ name: 'X', molarMass: 101 });
  assert.equal(dup.ok, false);
  assert.equal(dup.error, '已存在同名试剂');
  assert.equal(S.addCustomReagent({ name: '', molarMass: 100 }).ok, false);
  assert.equal(S.addCustomReagent({ name: 'Y', molarMass: -5 }).ok, false);
  assert.equal(S.addCustomReagent({ name: 'Z', molarMass: '1e999' }).ok, false);

  const list = S.getCustomReagents();
  assert.equal(list.length, 1);
  assert.equal(S.removeCustomReagent('X'), true);
  assert.equal(S.getCustomReagents().length, 0);
});

test('Storage: 存储不可用时退化为会话内存且不抛出', function() {
  const env = load({ all: false, storage: 'unavailable' });
  const S = env.sandbox.Storage;
  assert.equal(S.isAvailable(), false);
  assert.equal(S.getHistory('hist_mole').length, 0);
  assert.equal(S.addHistory('hist_mole', { a: 1 }), true);
  assert.equal(S.getHistory('hist_mole').length, 1, '本次会话内仍可读回');
  assert.equal(S.getLastWritePersisted(), false);
  assert.equal(S.saveSettings({ decimalPlaces: 2 }), true);
  assert.equal(S.getSettings().decimalPlaces, 2);
  assert.equal(S.getCustomReagents().length, 0);
  const added = S.addCustomReagent({ name: 'X', molarMass: 100 });
  assert.equal(added.ok, true);
  assert.equal(added.persisted, false);
  assert.equal(S.getCustomReagents().length, 1, '自定义试剂本次会话可用');
  assert.equal(S.clearAllHistory(), true);
  assert.equal(S.getHistory('hist_mole').length, 0);
});

test('Storage: 写入配额满时会话内可用、持久化标记为 false 并通知', function() {
  const env = load({
    all: false,
    storage: 'write',
    seed: { app_settings: JSON.stringify({ decimalPlaces: 2, defaultMassUnit: 'g', defaultVolUnit: 'mL', defaultConcUnit: '%', historyEnabled: true, theme: 'morandi' }) }
  });
  const S = env.sandbox.Storage;
  let messages = [];
  S.setErrorHandler(function(m) { messages.push(m); });
  assert.equal(S.getSettings().decimalPlaces, 2);
  assert.equal(S.addHistory('hist_mole', { a: 1 }), true);
  assert.equal(S.getHistory('hist_mole').length, 1);
  assert.equal(S.getLastWritePersisted(), false);
  assert.ok(messages.length >= 1);
  assert.match(messages[0], /保存失败|本次打开/);
});

test('Storage: 自定义缓冲对新增、重复、非法值与持久化', function() {
  const S = core().Storage;
  const added = S.addCustomBuffer({ name: '我的缓冲对', pKa: 7.4, range: '6.8 - 8.0' });
  assert.equal(added.ok, true);
  const dup = S.addCustomBuffer({ name: '我的缓冲对', pKa: 7.5 });
  assert.equal(dup.ok, false);
  assert.match(dup.error, /同名/);
  assert.equal(S.addCustomBuffer({ name: '', pKa: 7 }).ok, false);
  assert.equal(S.addCustomBuffer({ name: 'X', pKa: 20 }).ok, false);
  const list = S.getCustomBuffers();
  assert.equal(list.length, 1);
  assert.equal(list[0].pKa, 7.4);
  assert.equal(S.removeCustomBuffer('我的缓冲对'), true);
  assert.equal(S.getCustomBuffers().length, 0);
});

test('Storage: 导出/导入往返，拒绝错误文件', function() {
  const env = load({ all: false });
  const S = env.sandbox.Storage;
  S.addCustomReagent({ name: '自定义', molarMass: 123.4 });
  S.addCustomBuffer({ name: '自定义缓冲', pKa: 7.3, range: '6.8 - 8.0' });
  S.addHistory('hist_mix', { c1: 10, unit1: '%', c2: 0, unit2: '%', c3: 5, unit3: '%', v3: 10, volUnit: 'mL' });

  const backup = S.exportData();
  assert.equal(backup.app, 'SoluCalc');
  assert.equal(backup.version, 1);
  assert.equal(backup.customReagents.length, 1);
  assert.equal(backup.customBuffers.length, 1);
  assert.equal(backup.history.hist_mix.length, 1);

  const env2 = load({ all: false });
  const res = env2.sandbox.Storage.importData(JSON.parse(JSON.stringify(backup)));
  assert.equal(res.ok, true);
  assert.equal(res.counts.customReagents, 1);
  assert.equal(res.counts.customBuffers, 1);
  assert.equal(env2.sandbox.Storage.getCustomReagents()[0].name, '自定义');
  assert.equal(env2.sandbox.Storage.getCustomBuffers()[0].name, '自定义缓冲');
  assert.equal(env2.sandbox.Storage.getHistory('hist_mix').length, 1);

  assert.equal(S.importData({ app: 'Other', version: 1 }).ok, false);
  assert.equal(S.importData({ app: 'SoluCalc', version: 2 }).ok, false);
  assert.equal(S.parseImportText('{bad').ok, false);
  assert.equal(S.parseImportText('[]').ok, false);
  assert.match(S.parseImportText('x'.repeat(1024 * 1024 + 1)).error, /过大/);
});

test('Storage: 导入文件不能通过 __proto__ 污染原型', function() {
  const env = load({ all: false });
  const hostile = JSON.parse('{"app":"SoluCalc","version":1,"history":{"hist_mole":[{"__proto__":{"polluted":true},"type":"mole"}]}}');
  const res = env.sandbox.Storage.importData(hostile);
  assert.equal(res.ok, true);
  assert.equal({}.polluted, undefined, '宿主 Object.prototype 不应被污染');
  assert.equal(env.sandbox.Storage.getHistory('hist_mole')[0].polluted, undefined);
});

test('Storage: 导入文件中的恶意字段只保留为普通数据', function() {
  const env = load({ all: false });
  const payload = '<img src=x onerror=alert(1)>';
  const res = env.sandbox.Storage.importData({
    app: 'SoluCalc',
    version: 1,
    settings: { theme: 'evil', decimalPlaces: 3 },
    customReagents: [{ name: payload, molarMass: 100 }, { name: 'bad', molarMass: 'x' }],
    history: { hist_mole: [{ type: 'prep', compound: payload, molarMass: 100 }] }
  });
  assert.equal(res.ok, true);
  assert.equal(env.sandbox.Storage.getCustomReagents().length, 1);
  assert.equal(env.sandbox.Storage.getCustomReagents()[0].name, payload);
  assert.equal(env.sandbox.Storage.getSettings().theme, 'morandi');
  assert.equal(env.sandbox.Storage.getHistory('hist_mole')[0].compound, payload);
});

// ---------------------------------------------------------------- Dom 工具

test('Dom: textContent 构建与 HTML 转义', function() {
  const env = load({ all: false });
  const payload = '<img src=x onerror="alert(1)">';
  const node = env.sandbox.Dom.el('div', 'x', payload);
  assert.equal(node.textContent, payload);
  assert.equal(node.tagName, 'DIV');
  assert.equal(node.className, 'x');
  assert.equal(node._innerHTMLSets.length, 0);

  const escaped = env.sandbox.Dom.escapeHtml('<a href="x">&\'');
  assert.equal(escaped, '&lt;a href=&quot;x&quot;&gt;&amp;&#39;');

  const parent = env.sandbox.Dom.el('div');
  parent.appendChild(node);
  env.sandbox.Dom.clear(parent);
  assert.equal(parent.children.length, 0);
  assert.equal(parent.textContent, '');
});
