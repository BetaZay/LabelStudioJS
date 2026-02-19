import test from 'node:test';
import assert from 'node:assert/strict';

import LabelStudio, {
  DiscoveryError,
  Label,
  LabelStudioClient,
  ServiceUnavailableError
} from '../src/index.js';

test('Label builder creates supported object types', () => {
  const label = new Label();

  label
    .addText('Hello').size(24).at(10, 20).weight('bold').done()
    .addBarcode('ABC-123').dimensions(200, 80).at(15, 40).done()
    .addQrCode('https://example.com').size(120).at(250, 20).done()
    .addImage('data:image/png;base64,abc').dimensions(50, 50).at(390, 20).done();

  const json = label.toJSON();
  assert.equal(json.objects.length, 4);
  assert.equal(json.objects[0].type, 'textbox');
  assert.equal(json.objects[0].fontSize, 24);
  assert.equal(json.objects[0].scaleX, 1);
  assert.equal(json.objects[0].scaleY, 1);
  assert.equal(json.objects[1].type, 'barcode');
  assert.equal(json.objects[2].type, 'qrcode');
  assert.equal(json.objects[3].type, 'image');
});

test('Text helpers support align and autoFit box metadata', () => {
  const label = new Label();
  label
    .addText('Property of SecureErase, LLC', { width: 540, height: 70 })
    .align('center')
    .autoFit(true, { width: 540, height: 70 })
    .done();

  const textObject = label.toJSON().objects[0];
  assert.equal(textObject.type, 'textbox');
  assert.equal(textObject.textAlign, 'center');
  assert.equal(textObject.autoFit, true);
  assert.equal(textObject.autoFitBoxWidth, 540);
  assert.equal(textObject.autoFitBoxHeight, 70);
});

test('autoFit sets width/height when box dimensions are provided', () => {
  const label = new Label();
  label.addText('Auto fit text').autoFit(true, { width: 420, height: 60 }).done();

  const textObject = label.toJSON().objects[0];
  assert.equal(textObject.width, 420);
  assert.equal(textObject.height, 60);
  assert.equal(textObject.autoFitBoxWidth, 420);
  assert.equal(textObject.autoFitBoxHeight, 60);
});

test('Text dimensions update box fit fields and keep scale at 1', () => {
  const label = new Label();
  label.addText('Sized Text', { scaleX: 2, scaleY: 2 }).dimensions(400, 60).done();

  const textObject = label.toJSON().objects[0];
  assert.equal(textObject.width, 400);
  assert.equal(textObject.height, 60);
  assert.equal(textObject.autoFitBoxWidth, 400);
  assert.equal(textObject.autoFitBoxHeight, 60);
  assert.equal(textObject.scaleX, 1);
  assert.equal(textObject.scaleY, 1);
});

test('Client payload supports single and bulk labels', () => {
  const client = new LabelStudioClient({ fetchImpl: async () => ({ ok: true, text: async () => 'ok' }) });
  client.printers = ['DYMO LabelWriter 450'];
  client.setPrinter('DYMO LabelWriter 450');
  client.setLabel('dymo.address.30252');

  const single = client.buildPayload({
    design: new Label().addText('One').done()
  });

  assert.equal(single.printer, 'DYMO LabelWriter 450');
  assert.equal(single.label, 'dymo.address.30252');
  assert.equal(single.objects.length, 1);

  const bulk = client.buildPayload({
    designs: [new Label().addText('A').done(), new Label().addText('B').done()]
  });

  assert.equal(Array.isArray(bulk.labels), true);
  assert.equal(bulk.labels.length, 2);
  assert.equal(bulk.labels[0].objects[0].text, 'A');
});

test('Template rendering replaces nested tokens', () => {
  const client = new LabelStudioClient({ fetchImpl: async () => ({ ok: true, text: async () => 'ok' }) });

  const rendered = client.renderTemplate(
    {
      objects: [
        { type: 'i-text', text: 'Ticket {{ticket.id}}' },
        { type: 'qrcode', barcodeData: '{{asset.url}}' }
      ]
    },
    {
      ticket: { id: 'ABC-100' },
      asset: { url: 'https://example.com/a' }
    }
  );

  assert.equal(rendered.objects[0].text, 'Ticket ABC-100');
  assert.equal(rendered.objects[1].barcodeData, 'https://example.com/a');
});

test('setPrinter falls back to first discovered printer', () => {
  const client = new LabelStudioClient({ fetchImpl: async () => ({ ok: true, text: async () => 'ok' }) });
  client.printers = ['DYMO A', 'DYMO B'];

  client.setPrinter('Unknown Printer');
  assert.equal(client.selectedPrinter, 'DYMO A');

  client.setPrinter();
  assert.equal(client.selectedPrinter, 'DYMO A');
});

test('init throws ServiceUnavailableError when backend is offline', async () => {
  const client = new LabelStudioClient({
    fetchImpl: async () => {
      throw new TypeError('fetch failed');
    }
  });

  await assert.rejects(
    async () => client.init(),
    (error) => error instanceof ServiceUnavailableError && error.code === 'SERVICE_UNAVAILABLE'
  );
});

test('init throws DiscoveryError when no printers are found', async () => {
  let calls = 0;
  const client = new LabelStudioClient({
    fetchImpl: async (url) => {
      calls += 1;
      if (url.endsWith('/health')) return { ok: true, text: async () => 'ok' };
      if (url.endsWith('/printers')) return { ok: true, json: async () => [] };
      if (url.endsWith('/labels')) return { ok: true, json: async () => ({ 'dymo.address.30252': {} }) };
      throw new Error('unexpected url');
    }
  });

  await assert.rejects(
    async () => client.init(),
    (error) => error instanceof DiscoveryError && error.code === 'NO_PRINTERS'
  );
  assert.ok(calls >= 3);
});

test('request invokes fetch with global context', async () => {
  let calledThis = null;
  function fakeFetch() {
    calledThis = this;
    return Promise.resolve({ ok: true, text: async () => 'ok' });
  }

  const client = new LabelStudioClient({ fetchImpl: fakeFetch });
  await client.health();

  assert.equal(calledThis, globalThis);
});

test('Singleton facade exposes Label and Lable aliases', () => {
  const labelA = new LabelStudio.Label();
  const labelB = new LabelStudio.Lable();

  assert.ok(labelA instanceof Label);
  assert.ok(labelB instanceof Label);
});

test('JSON to JS converter generates builder code', () => {
  const code = LabelStudio.convertJsonToJs(
    {
      printer: 'DYMO LabelWriter 450',
      label: 'dymo.address.30252',
      copies: 2,
      objects: [
        { type: 'textbox', text: 'Order #1', left: 10, top: 20, fontSize: 30 },
        { type: 'barcode', barcodeType: 'code128', barcodeData: 'ABC-123', width: 200, height: 80 },
        { type: 'qrcode', barcodeType: 'qrcode', barcodeData: 'https://example.com' }
      ]
    },
    { includePrintCall: true }
  );

  assert.match(code, /new LabelStudio\.Label\(\);/);
  assert.match(code, /\.addText\("Order #1"/);
  assert.match(code, /\.addBarcode\("ABC-123"/);
  assert.match(code, /\.addQrCode\("https:\/\/example\.com"/);
  assert.match(code, /LabelStudio\.setPrinter\("DYMO LabelWriter 450"\);/);
  assert.match(code, /await LabelStudio\.print\(label, \{ copies: 2 \}\);/);
});

test('JSON to JS converter maps i-text and text through addText', () => {
  const code = LabelStudio.convertJsonToJs({
    objects: [
      { type: 'i-text', text: 'Legacy i-text', left: 10, top: 10 },
      { type: 'text', text: 'Legacy text', left: 20, top: 20 }
    ]
  });

  assert.match(code, /\.addText\("Legacy i-text"/);
  assert.match(code, /\.addText\("Legacy text"/);
});
