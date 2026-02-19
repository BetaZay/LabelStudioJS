# JavaScript Client Library Guide

This guide shows how to build a small JS library that:

1. Connects to the DymoBridge service
2. Discovers printers and labels
3. Auto-selects a printer
4. Builds labels from dynamic JSON templates
5. Sends single and bulk JSON print jobs

Use this with the JSON print endpoint (`POST /print/json`).

## Quick API Surface

Base URL (default):

`http://localhost:3966`

Endpoints used by a JS client:

- `GET /health`
- `GET /printers`
- `GET /labels`
- `POST /print/json`

## Recommended Library Design

Suggested class API:

- `init()`:
  - checks health
  - fetches printers + labels
  - optionally auto-selects preferred printer
- `setPrinter(name)`
- `setLabel(labelId)`
- `printDesign(design, options?)`
- `printBulk(designs, options?)`
- `renderTemplate(template, data)` for dynamic JSON fields

## Reference Implementation (ES Module)

```js
// docs/examples/js-client.mjs has the same implementation in file form
export class DymoBridgeClient {
  constructor({
    baseUrl = 'http://localhost:3966',
    defaultCopies = 1,
    preferredPrinters = [],
    fetchImpl = fetch
  } = {}) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.defaultCopies = defaultCopies;
    this.preferredPrinters = preferredPrinters;
    this.fetch = fetchImpl;

    this.printers = [];
    this.labels = {};
    this.selectedPrinter = null;
    this.selectedLabel = null;
  }

  async init({ autoSelectPrinter = true } = {}) {
    await this.health();
    const [printers, labels] = await Promise.all([this.getPrinters(), this.getLabels()]);
    this.printers = printers;
    this.labels = labels;

    if (autoSelectPrinter && !this.selectedPrinter) {
      this.selectedPrinter = this.autoSelectPrinter(this.printers);
    }
    return {
      printers: this.printers,
      labels: this.labels,
      selectedPrinter: this.selectedPrinter
    };
  }

  async health() {
    const res = await this.fetch(`${this.baseUrl}/health`);
    if (!res.ok) {
      throw new Error(`Health check failed (${res.status})`);
    }
    return res.text();
  }

  async getPrinters() {
    const res = await this.fetch(`${this.baseUrl}/printers`);
    if (!res.ok) {
      throw new Error(`Failed to fetch printers (${res.status})`);
    }
    return res.json();
  }

  async getLabels() {
    const res = await this.fetch(`${this.baseUrl}/labels`);
    if (!res.ok) {
      throw new Error(`Failed to fetch labels (${res.status})`);
    }
    return res.json();
  }

  autoSelectPrinter(printers) {
    if (!Array.isArray(printers) || printers.length === 0) {
      return null;
    }

    // 1) explicit preferred printer names/patterns
    for (const pref of this.preferredPrinters) {
      const prefLower = String(pref).toLowerCase();
      const exact = printers.find(p => p.toLowerCase() === prefLower);
      if (exact) return exact;
      const contains = printers.find(p => p.toLowerCase().includes(prefLower));
      if (contains) return contains;
    }

    // 2) dymo priority
    const dymo = printers.find(p => p.toLowerCase().includes('dymo'));
    if (dymo) return dymo;

    // 3) fallback first printer
    return printers[0];
  }

  setPrinter(printerName) {
    this.selectedPrinter = printerName;
  }

  setLabel(labelId) {
    this.selectedLabel = labelId;
  }

  buildPayload({ design, designs, printer, label, copies }) {
    const effectivePrinter = printer || this.selectedPrinter;
    const effectiveLabel = label || this.selectedLabel;
    const effectiveCopies = Math.max(1, Number(copies || this.defaultCopies || 1));

    if (!effectivePrinter) throw new Error('No printer selected');
    if (!effectiveLabel) throw new Error('No label selected');

    // Single design
    if (design) {
      return {
        version: 1,
        printer: effectivePrinter,
        label: effectiveLabel,
        labelType: effectiveLabel,
        copies: effectiveCopies,
        objects: design.objects || []
      };
    }

    // Bulk designs
    if (Array.isArray(designs) && designs.length > 0) {
      return {
        version: 1,
        printer: effectivePrinter,
        label: effectiveLabel,
        labelType: effectiveLabel,
        copies: effectiveCopies,
        labels: designs.map(d => ({ objects: d.objects || [] }))
      };
    }

    throw new Error('buildPayload requires design or designs');
  }

  async printJson(payload) {
    const res = await this.fetch(`${this.baseUrl}/print/json`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `Print failed (${res.status})`);
    }
    return data;
  }

  async printDesign(design, options = {}) {
    const payload = this.buildPayload({ design, ...options });
    return this.printJson(payload);
  }

  async printBulk(designs, options = {}) {
    const payload = this.buildPayload({ designs, ...options });
    return this.printJson(payload);
  }

  // Simple {{token}} replacement for template-driven labels
  renderTemplate(template, data = {}) {
    const clone = structuredClone(template);
    const replace = (value) => {
      if (typeof value === 'string') {
        return value.replace(/\{\{([a-zA-Z0-9_.-]+)\}\}/g, (_, key) => {
          const v = key.split('.').reduce((acc, k) => (acc == null ? acc : acc[k]), data);
          return v == null ? '' : String(v);
        });
      }
      return value;
    };

    const walk = (node) => {
      if (Array.isArray(node)) return node.map(walk);
      if (node && typeof node === 'object') {
        for (const k of Object.keys(node)) {
          node[k] = walk(node[k]);
        }
        return node;
      }
      return replace(node);
    };

    return walk(clone);
  }
}
```

## Auto-Select Printer Strategy

Use this order:

1. User explicit preference
2. Configured preferred printer list/patterns
3. First printer containing `"dymo"`
4. First printer in list

Persist final selection locally so users do not reselect every run.

## Dynamic Template Flow

1. Load a JSON template (export from designer or static file)
2. Replace tokens (`{{job.id}}`, `{{asset.tag}}`, `{{barcode}}`, etc.)
3. Print via `printDesign` or batch via `printBulk`

Example template text object:

```json
{
  "type": "textbox",
  "text": "Ticket {{ticket.id}}",
  "left": 80,
  "top": 60,
  "width": 420,
  "height": 70,
  "fontSize": 40,
  "fontFamily": "Arial",
  "textAlign": "left",
  "autoFit": false
}
```

Example dynamic barcode object:

```json
{
  "type": "image",
  "isBarcode": true,
  "barcodeType": "qrcode",
  "barcodeData": "{{asset.qr}}",
  "displayValue": false,
  "left": 720,
  "top": 30,
  "width": 126,
  "height": 126,
  "scaleX": 2.18,
  "scaleY": 2.18
}
```

Note: barcode `src` is intentionally omitted so backend rendering uses current `barcodeData`.

## Example Usage

```js
import { DymoBridgeClient } from './js-client.mjs';
import template from './template-dynamic.json' assert { type: 'json' };

const client = new DymoBridgeClient({
  baseUrl: 'http://localhost:3966',
  preferredPrinters: ['DYMO LabelWriter 450', 'DYMO']
});

const init = await client.init();
if (!client.selectedPrinter) {
  throw new Error('No printers found');
}

client.setLabel('dymo.address.30252');

const design = client.renderTemplate(template, {
  ticket: { id: 'SE20260218-IC-A01842' },
  asset: { qr: 'https://example.local/jobs/SE20260218-IC-A01842' }
});

await client.printDesign(design, { copies: 2 });
```

## Bulk Example

```js
const designs = [];
for (let i = 1; i <= 20; i++) {
  designs.push(
    client.renderTemplate(template, {
      ticket: { id: `SE-BATCH-${String(i).padStart(4, '0')}` },
      asset: { qr: `https://example.local/jobs/${i}` }
    })
  );
}

await client.printBulk(designs, { copies: 1 });
```

Each design is printed as one page/label in a single print job.

## Connection and Error Handling

Minimum recommended handling:

- startup:
  - call `init()`
  - fail fast if `/health` unreachable
- per print:
  - catch request errors (network or non-200)
  - surface server `error` text directly to user logs/UI
- retries:
  - retry `GET /health` and `GET /printers` with backoff
  - do **not** blindly retry `POST /print/json` unless idempotency is guaranteed in your app logic

## Production Recommendations

- set a request timeout (e.g., 10-20s)
- log payload metadata (printer, label, copies, page count) but avoid logging full base64 image fields
- persist last-known-good printer name
- provide a "Test Print" using a simple known template
- validate required object fields before print:
  - text objects: `text`
  - barcode objects: `barcodeType`, `barcodeData`

## Troubleshooting

- `Printer not found`: refresh printer list and reselect
- Content shifted/clipped: confirm label ID and margins for that stock
- Barcode shape differs from designer: ensure template excludes barcode `src` so backend regenerates from fields
- Service reachable but no print: test with `GET /printers` then a 1-object `printDesign` payload

## Related Files

- `docs/JSON_PRINTING.md`
- `docs/examples/js-client.mjs`
- `docs/examples/template-dynamic.json`
