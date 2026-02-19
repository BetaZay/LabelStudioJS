# JSON Printing Guide

This guide focuses on `POST /print/json`.

## Endpoint

`POST http://localhost:3966/print/json`

Header:

`Content-Type: application/json`

## Supported Shapes

1. Single design
```json
{
  "printer": "DYMO LabelWriter 450",
  "label": "dymo.address.30252",
  "objects": [ ... ]
}
```

2. Single design nested in `design`
```json
{
  "printer": "DYMO LabelWriter 450",
  "label": "dymo.address.30252",
  "design": {
    "objects": [ ... ]
  }
}
```

3. Bulk with `labels` or `designs`
```json
{
  "printer": "DYMO LabelWriter 450",
  "label": "dymo.address.30252",
  "labels": [
    { "objects": [ ... ] },
    { "objects": [ ... ] }
  ]
}
```

Each item in `labels`/`designs` becomes one PDF page (one label per page).

## Barcode and QR

You can send barcodes either way:

1. Designer-export style object
- `type: "image"`
- `isBarcode: true`
- `barcodeData`
- `barcodeType`

2. Custom style object
- `type: "barcode"` or `type: "qrcode"`
- `barcodeData`
- `barcodeType`

Mapped barcode types:
- `code128`
- `ean13`
- `upca`
- `code39`
- `interleaved2of5`
- `qrcode`

## Bulk constraints

- One printer per request
- One label type per request

## Example cURL calls

Single:
```bash
curl -X POST http://localhost:3966/print/json \
  -H "Content-Type: application/json" \
  -d @docs/examples/single-text.json
```

Bulk counter (`1`, `2`, `3`, ...):
```bash
curl -X POST http://localhost:3966/print/json \
  -H "Content-Type: application/json" \
  -d @docs/examples/bulk-counter.json
```

Code128 barcode:
```bash
curl -X POST http://localhost:3966/print/json \
  -H "Content-Type: application/json" \
  -d @docs/examples/barcode-code128.json
```

QR code:
```bash
curl -X POST http://localhost:3966/print/json \
  -H "Content-Type: application/json" \
  -d @docs/examples/barcode-qrcode.json
```

