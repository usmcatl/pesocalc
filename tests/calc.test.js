const fs = require('fs');
const html = fs.readFileSync(process.argv[2], 'utf8');
const src = html.split('/*CALC-START*/')[1].split('/*CALC-END*/')[0];
const Calc = new Function(src + '; return Calc;')();
let fail = 0, n = 0;
function eq(got, want, name) { n++; const ok = (typeof want === 'number' && got !== null) ? Math.abs(got - want) < 1e-9 : got === want; if (!ok) { fail++; console.log('FAIL', name, 'got', got, 'want', want); } }
function type(keys) { return keys.reduce((e, k) => Calc.append(e, k), ''); }
// from the app's own description and Calc.kt comments
eq(Calc.evaluate('2×45+3×30'), 180, 'precedence');
eq(Calc.evaluate('200+15%'), 230, 'plus percent');
eq(Calc.evaluate('200−10%'), 180, 'minus percent');
eq(Calc.evaluate('200×15%'), 30, 'times percent');
eq(Calc.evaluate('250+180'), 430, 'sum');
eq(Calc.evaluate('250+180') * 1.15, 494.5, 'sum with 15% tip');
eq(Calc.evaluate('2×45+30+15%'), 138, 'header example');
eq(Calc.evaluate(''), null, 'empty');
eq(Calc.evaluate('12+'), 12, 'half typed op');
eq(Calc.evaluate('12.'), 12, 'half typed dot');
eq(Calc.evaluate('+'), null, 'only op');
eq(Calc.evaluate('15%'), 0.15, 'lone percent');
eq(Calc.evaluate('50%×200'), 100, 'percent first factor');
eq(Calc.evaluate('100÷4'), 25, 'divide');
eq(Calc.evaluate('1÷0'), null, 'divide by zero is not a number');
eq(Calc.evaluate('−5+10'), 5, 'leading minus');
eq(Calc.evaluate('100+10%+10%'), 121, 'compound percent');
eq(Calc.evaluate('0.1+0.2'), 0.3, 'decimals');
// typing rules
eq(type(['0', '5']), '5', 'no leading zero');
eq(type(['00']), '0', '00 alone');
eq(type(['1', '00']), '100', '00 after digit');
eq(type(['.']), '0.', 'dot first');
eq(type(['1', '.', '.', '5']), '1.5', 'one dot');
eq(type(['+']), '', 'op on empty');
eq(type(['5', '+', '×']), '5×', 'op replaces op');
eq(type(['5', '.', '+']), '5+', 'dot trimmed before op');
eq(type(['5', '%', '5']), '5%', 'no digit after percent');
eq(type(['5', '+', '%']), '5+', 'percent needs number');
eq(type(['5', '.', '%']), '5%', 'dot trimmed before percent');
eq(type('1234567890123'.split('')), '123456789012', 'max 12 digits');
eq(type(['2', '×', '4', '5', '+', '3', '×', '3', '0']), '2×45+3×30', 'typed sum');
eq(Calc.backspace('12+'), '12', 'backspace');
// results written back
eq(Calc.toExpression(430), '430', 'int');
eq(Calc.toExpression(0.30000000000000004), '0.3', 'float noise');
eq(Calc.toExpression(-5.5), '−5.5', 'negative');
eq(Calc.toExpression(1 / 3), '0.3333', 'four places');
eq(Calc.toExpression(-0.00001), '0', 'tiny negative');
eq(Calc.toExpression(1e24), '999999999999999983222784', 'huge, exact like the app');
eq(Calc.toExpression(1.23456), '1.2346', 'rounds to four places');
eq(Calc.pretty('2×45+30'), '2 × 45 + 30', 'pretty');
eq(Calc.pretty('−5+1'), '−5 + 1', 'pretty leading minus');
eq(Calc.isSum('430'), false, 'plain number');
eq(Calc.isSum('430+'), false, 'half typed');
eq(Calc.isSum('430+1'), true, 'sum');
eq(Calc.isSum('−5'), false, 'negative number');
eq(Calc.isSum('15%'), true, 'percent');
console.log(n - fail, 'of', n, 'passed');
process.exit(fail ? 1 : 0);
