import test from 'node:test';
import assert from 'node:assert/strict';
import { isValidVpa, build, renderQrSvg, drawQrPosterToCanvas, drawPaymentPosterToCanvas } from '../lib/upi.js';

test('upi.isValidVpa: validates something@handle loosely', () => {
  assert.equal(isValidVpa('rahul@okaxis'), true);
  assert.equal(isValidVpa('priya.sharma_99@ybl'), true);
  assert.equal(isValidVpa('9876543210@paytm'), true);
  assert.equal(isValidVpa(''), false);
  assert.equal(isValidVpa('rahul'), false);
  assert.equal(isValidVpa('@okaxis'), false);
  assert.equal(isValidVpa('rahul@'), false);
  assert.equal(isValidVpa('rahul @okaxis'), false);
});

test('upi.build: builds URL-encoded upi://pay string and throws on missing/invalid VPA', () => {
  const uri = build({
    vpa: 'rahul@okaxis',
    payeeName: 'Rahul & Friends',
    amountPaise: 50100,
    collectionName: 'Diwali Pooja 2026'
  });

  assert.equal(
    uri,
    'upi://pay?pa=rahul@okaxis&pn=Rahul%20%26%20Friends&am=501&cu=INR&tn=Diwali%20Pooja%202026'
  );

  // Fractional paise
  const uriDec = build({
    vpa: 'temple@sbi',
    payeeName: 'मंदिर समिति',
    amountPaise: 10050,
    collectionName: 'प्रसाद & चंदा'
  });
  assert.ok(uriDec.includes('pa=temple@sbi'));
  assert.ok(uriDec.includes('am=100.50'));
  assert.ok(uriDec.includes('cu=INR'));
  assert.ok(uriDec.includes(encodeURIComponent('मंदिर समिति')));
  assert.ok(uriDec.includes(encodeURIComponent('प्रसाद & चंदा')));

  // Missing or invalid VPA throws
  assert.throws(() => build({ vpa: '', payeeName: 'Rahul', amountPaise: 50000 }), /UPI VPA/);
  assert.throws(() => build({ vpa: 'invalid-vpa', payeeName: 'Rahul', amountPaise: 50000 }), /UPI VPA/);
});

test('upi.renderQrSvg: renders a valid SVG QR code from UPI URI', () => {
  const uri = build({
    vpa: 'rahul@okaxis',
    payeeName: 'Rahul',
    amountPaise: 50100,
    collectionName: 'Diwali'
  });
  const svg = renderQrSvg(uri);
  assert.ok(svg.startsWith('<svg'));
  assert.ok(svg.includes('</svg>'));
});

test('upi.build: includeAmount=false omits am=; a blank payee name still sends pn (required by UPI)', () => {
  const noAmt = build({
    vpa: 'rahul@okaxis',
    payeeName: '',
    amountPaise: 50100,
    includeAmount: false,
    collectionName: 'Diwali Pooja'
  });
  assert.equal(noAmt, 'upi://pay?pa=rahul@okaxis&pn=Organizer&cu=INR&tn=Diwali%20Pooja');
  assert.ok(!noAmt.includes('am='));
});

test('upi.build: a zero amount is never sent as am=0', () => {
  const zero = build({ vpa: 'rahul@okaxis', payeeName: 'Rahul', amountPaise: 0, collectionName: 'Pooja' });
  assert.equal(zero, 'upi://pay?pa=rahul@okaxis&pn=Rahul&cu=INR&tn=Pooja');
});

test('upi.drawQrPosterToCanvas: draws title, vpa, amount, deadline, and QR modules on stub canvas', () => {
  const texts = [];
  let rects = 0;
  const base = {
    fillText: (s) => texts.push(s),
    fillRect: () => { rects += 1; }
  };
  const ctx = new Proxy(base, { get: (o, k) => (k in o ? o[k] : () => {}), set: () => true });
  const canvas = { getContext: () => ctx };
  const uri = build({ vpa: 'rahul@okaxis', includeAmount: false, collectionName: 'Diwali' });
  drawQrPosterToCanvas(canvas, {
    title: 'Diwali Pooja',
    payeeName: 'Rahul Sharma',
    vpa: 'rahul@okaxis',
    amountStr: '₹501',
    deadline: '25 Oct',
    upiUri: uri
  });
  assert.equal(canvas.width, 1080);
  assert.equal(canvas.height, 1350);
  assert.ok(texts.includes('Diwali Pooja'));
  assert.ok(texts.includes('rahul@okaxis'));
  assert.ok(texts.includes('Rahul Sharma'));
  assert.ok(texts.includes('📅 25 Oct'));
  assert.ok(rects > 100, 'expected QR dark modules drawn via fillRect');
});

test('upi R2.3: drawPaymentPosterToCanvas draws text-only payment poster for non-INR with zero QR modules and zero UPI', () => {
  const texts = [];
  let rects = 0;
  const base = {
    fillText: (s) => texts.push(String(s)),
    fillRect: () => { rects += 1; },
    measureText: (s) => ({ width: String(s).length * 20 })
  };
  const ctx = new Proxy(base, { get: (o, k) => (k in o ? o[k] : () => {}), set: () => true });
  const canvas = { getContext: () => ctx };
  drawPaymentPosterToCanvas(canvas, {
    title: 'Banff Trip',
    payeeName: 'Rahul',
    paymentDetails: 'Interac e-Transfer: rahul@example.com',
    amountStr: 'CA$50',
    headingLabel: 'How to pay',
    noteLabel: 'Send payment using the details above'
  });
  assert.equal(canvas.width, 1080);
  assert.equal(canvas.height, 1350);
  assert.ok(texts.includes('Banff Trip'));
  assert.ok(texts.includes('CA$50'));
  assert.ok(texts.some((s) => s.includes('rahul@example.com')));
  assert.ok(!texts.some((s) => s.toUpperCase().includes('UPI')), 'non-INR poster must not mention UPI');
  assert.ok(rects <= 10, `expected zero QR modules on text-only poster, got ${rects} fillRect calls`);
});
